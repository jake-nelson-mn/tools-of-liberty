"""Headless smoke tests for the built game (dist/tools-of-liberty.html).

    pip install playwright && python3 -m playwright install chromium   (or set CHROME=/path/to/chrome)
    python3 build.py && python3 tests/smoke.py          (QUICK=1 skips the full level and boss playthroughs)

Checks:
- jump heights match the art spec (single ~3 tiles, double ~5 tiles)
- every surface, mystery crate, bonus snack and guard post in both level variants (and the boss arena)
  can be reached from the start with the real jump physics, and the exit can be reached
- both level variants can be played start to exit; no enemy fires from off screen
- spawns never land on top of a player
- the Regular's bayonet jab and the Light Bob's rush land; tea-chest ropes can be cut
- the boss reaches all three phases and can be beaten
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'tools-of-liberty.html')
CHROME = os.environ.get('CHROME')
G = "game.scene.getScene('Game')"
fails = []

def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({detail})' if detail else ''))
    if not ok: fails.append(name)

async def start(pg, trade, stage='docks', variant=0):
    await pg.evaluate(f"window.FORCE_VARIANT={variant};newRun(['{trade}']);game.scene.getScenes(true)[0].scene.start('Game',{{stage:'{stage}'}})")
    await pg.wait_for_timeout(800)

async def clear(pg):
    await pg.evaluate(f"(()=>{{const g={G};g.trickleT=999;g.postIdx=999;g.enemies.forEach(e=>{{e.dead=true;e.gone=true;e.cleanup(0)}});}})()")

# Reachability: build a graph of standable surfaces (dock, block tops, ledges) and connect two surfaces when the
# Blacksmith (the slower, lower-jumping starter) can get from one to the other with the game's own physics
# (semi-implicit Euler at 60fps, double jump pressed at the apex; bouncy awnings launch you first).
REACH_JS = """(() => {
  const g = %s, t = TRADES.blacksmith, dt = 1 / 60, half = PLAYER_BODY.bw / 2 - 1;
  // furthest horizontal distance at which the jump arc is still at or above height dh (or -1)
  const reach = (dh, v1) => {
    let x = 0, y = 0, v = v1, second = false, best = -1, peak = 0;
    for (let i = 0; i < 400; i++) {
      v -= GRAV * dt; y += v * dt; x += t.speed * dt;
      if (!second && v <= 0) { v = t.jump2; second = true; }
      peak = Math.max(peak, y);
      if (y >= dh + 1) best = x;
      if (y < dh - 400) break;
    }
    return peak >= dh + 1 ? best : -1;
  };
  const S = [];
  const blocks = g.blocks.map(b => b.body), ledges = g.ledges.map(l => l.body);
  // the dock, split by any block that stands on it
  let cuts = blocks.filter(b => b.bottom >= GY - 1).map(b => [b.left, b.right]).sort((a, b) => a[0] - b[0]), x = 0;
  for (const [l, r] of cuts) { if (l > x) S.push({ y: GY, l: x, r: l, kind: 'dock' }); x = Math.max(x, r); }
  if (x < g.levelW) S.push({ y: GY, l: x, r: g.levelW, kind: 'dock' });
  blocks.forEach(b => S.push({ y: b.top, l: b.left, r: b.right, kind: 'block' }));
  ledges.forEach((b, i) => S.push({ y: b.top, l: b.left, r: b.right, kind: g.ledges[i].bounce ? 'awning' : 'ledge' }));
  const gap = (a, b) => Math.max(0, Math.max(a.l, b.l) - Math.min(a.r, b.r) - 2 * half);
  const can = (a, b) => {
    if (a === b) return false;
    const dh = a.y - b.y, d = gap(a, b);
    if (dh < 0 && d === 0) return true; // drop down
    const r = reach(dh, a.kind === 'awning' ? BOUNCE_V : t.jump);
    return r >= 0 && d <= r;
  };
  const start = S.find(s => s.kind === 'dock' && s.l <= 100 && s.r >= 100);
  const seen = new Set([start]), q = [start];
  while (q.length) { const a = q.shift(); for (const b of S) if (!seen.has(b) && can(a, b)) { seen.add(b); q.push(b); } }
  const on = (x, y) => S.find(s => Math.abs(s.y - y) < 2 && x >= s.l - half && x <= s.r + half);
  const bad = [];
  S.forEach(s => { if (!seen.has(s)) bad.push(`${s.kind} y=${GY - s.y} x=${Math.round(s.l)}..${Math.round(s.r)} unreachable`); });
  (g.posts || []).forEach(p => p.g.forEach(([type, dx, act, y]) => { const s = on(p.x + dx, y); if (!s) bad.push(`${type} at x=${p.x} has nothing to stand on`); else if (!seen.has(s)) bad.push(`${type} at x=${p.x} unreachable`); }));
  g.mcrates.getChildren().forEach(c => { const s = on(c.x, c.y + 16); if (!s || !seen.has(s)) bad.push(`crate at x=${c.x} unreachable`); });
  (g.bonusSnacks || []).forEach(([x, y]) => { const s = S.filter(s => s.y >= y && x >= s.l - half && x <= s.r + half).sort((a, b) => a.y - b.y)[0]; if (!s || !seen.has(s)) bad.push(`snack at x=${x} unreachable`); });
  if (g.stage === 'docks' && !seen.has(on(g.levelW - 60, GY))) bad.push('exit unreachable');
  return { n: S.length, bad };
})()""" % G

async def reachability(pg, label):
    r = await pg.evaluate(REACH_JS)
    check(f'every surface and route reachable: {label}', not r['bad'], f"{r['n']} surfaces; " + '; '.join(r['bad'][:6]))

async def playthrough(pg, variant):
    await start(pg, 'blacksmith', variant=variant)
    # every enemy shot must start inside (or right at the edge of) the view
    await pg.evaluate(f"""(()=>{{const g={G};window.offShots=[];const f=g.eshoot.bind(g);
      g.eshoot=(k,x,y,...a)=>{{if(!g.inView(x,y,-40))window.offShots.push(k+'@'+Math.round(x)+','+Math.round(y)+' cam '+Math.round(g.cameras.main.scrollX)+','+Math.round(g.cameras.main.scrollY));return f(k,x,y,...a)}};}})()""")
    await pg.evaluate(f"window.inv=setInterval(()=>{{const g={G};if(g&&g.players)g.players.forEach(p=>{{p.invuln=9;p.cfg.hp=p.cfg.maxHp}})}},200)")
    await pg.keyboard.down('d'); await pg.keyboard.down('j')
    reached = False
    for i in range(170):
        await pg.wait_for_timeout(700)
        if i % 2 == 0:
            await pg.keyboard.press('w'); await pg.wait_for_timeout(230); await pg.keyboard.press('w')
        if not await pg.evaluate("game.scene.isActive('Game')"):
            reached = True; break
    offs = await pg.evaluate("window.offShots || []")
    await pg.keyboard.up('d'); await pg.keyboard.up('j')
    await pg.evaluate("clearInterval(window.inv)")
    check(f'level variant {variant} playable to the exit', reached and 'Upgrade' in await pg.evaluate("game.scene.getScenes(true).map(s=>s.scene.key)"))
    check(f'level variant {variant}: no enemy fired from off screen', not offs, '; '.join(offs[:4]))

async def boss_fight(pg):
    # A simple bot: invulnerable Merchant, keeps facing the Stamp Man, fires constantly and jumps to shoot over the desk.
    await start(pg, 'merchant', stage='boss')
    await pg.evaluate(f"""(()=>{{const g={G};window.phases=new Set();window.bot=setInterval(()=>{{const g={G};if(!g||!g.players||!g.players[0])return;
      const p=g.players[0];p.invuln=9;p.cfg.hp=p.cfg.maxHp;if(g.boss&&!g.boss.dead){{if(g.boss.phase)window.phases.add(g.boss.phase);p.face=g.boss.spr.x<p.x?-1:1;}}}},100);}})()""")
    await pg.keyboard.down('j')
    won = False
    for i in range(240):
        await pg.wait_for_timeout(500)
        if i % 2 == 0:
            await pg.keyboard.press('w'); await pg.wait_for_timeout(230); await pg.keyboard.press('w')
        if await pg.evaluate("game.scene.isActive('End')"):
            won = await pg.evaluate("game.scene.getScene('End').win"); break
    await pg.keyboard.up('j')
    phases = await pg.evaluate("[...window.phases].sort()")
    await pg.evaluate("clearInterval(window.bot)")
    check('boss reaches all three phases', phases == [1, 2, 3], str(phases))
    check('boss can be beaten', won)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 960, 'height': 540}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(PAGE); await pg.wait_for_timeout(2500)

        # Jump heights (art spec: single ~3 tiles = 48px, double ~5 tiles = 80px)
        await start(pg, 'blacksmith'); await clear(pg)
        await pg.evaluate(f"(()=>{{const g={G};window.minB=999;g.events.on('postupdate',()=>{{window.minB=Math.min(window.minB,g.players[0].spr.body.bottom)}})}})()")
        await pg.keyboard.press('w'); await pg.wait_for_timeout(900)
        single = await pg.evaluate("GY-window.minB")
        await pg.evaluate("window.minB=999")
        await pg.keyboard.press('w'); await pg.wait_for_timeout(235); await pg.keyboard.press('w'); await pg.wait_for_timeout(1100)
        double = await pg.evaluate("GY-window.minB")
        check('single jump clears ~3 tiles', 46 <= single <= 54, f'{single:.1f}px')
        check('double jump clears ~5 tiles', 76 <= double <= 88, f'{double:.1f}px')

        for v in (0, 1):
            await start(pg, 'blacksmith', variant=v)
            await reachability(pg, f'docks variant {v}')
        await start(pg, 'blacksmith', stage='boss')
        await reachability(pg, 'boss arena')

        if not os.environ.get("QUICK"):
            for v in (0, 1): await playthrough(pg, v)
            await boss_fight(pg)

        await start(pg, 'merchant', stage='boss')
        await pg.wait_for_timeout(3000)
        check('boss stage loads', await pg.evaluate(f"!!{G}.boss"))

        # Spawns never land on top of a player (on-screen drops, rescues and the boss's Tax Collectors all use safeX)
        await start(pg, 'merchant'); await clear(pg)
        d = await pg.evaluate(f"""(()=>{{const g={G},p=g.players[0];let worst=1e9;
          for(const f of [0.1,0.3,0.42,0.5,0.7,0.9]){{p.spr.x=g.cameras.main.scrollX+f*W;const e=g.spawn('regular',f);worst=Math.min(worst,Math.abs(e.spr.x-p.x));e.dead=true;e.gone=true;e.cleanup(0);}}
          return worst}})()""")
        check('spawns never land on top of a player', d >= 64, f'closest {d:.0f}px')

        # Regular jab
        await start(pg, 'merchant'); await clear(pg)
        # (he holds his fire while we set up, so the only thing that can hurt you is the jab)
        await pg.evaluate(f"(()=>{{const g={G};g.players[0].spr.setPosition(200,200);window.E=g.spawn('regular',0.8,150);window.E.cool=99;}})()")
        await pg.wait_for_timeout(1200)
        await pg.evaluate(f"(()=>{{const g={G};const e=window.E;g.eShots.clear(true,true);e.state='reload';e.t=0.05;g.players[0].invuln=0;g.players[0].spr.setPosition(e.spr.x-56,e.spr.y)}})()")
        hp0 = await pg.evaluate("RUN.players[0].hp"); seen = []
        for _ in range(10):
            await pg.wait_for_timeout(120); seen.append(await pg.evaluate(f"[window.E.state, RUN.players[0].hp, Math.round(window.E.spr.x - {G}.players[0].spr.x)]"))
        check('Regular bayonet jab lands', await pg.evaluate("RUN.players[0].hp") < hp0, str(seen[:6]))

        # Light Bob sneak + rush
        await start(pg, 'merchant'); await clear(pg)
        await pg.evaluate(f"(()=>{{const g={G};g.players[0].spr.setPosition(400,200);g.players[0].invuln=0;window.E=g.spawn('lightbob',-0.05,150)}})()")
        states = set(); hp0 = await pg.evaluate("RUN.players[0].hp")
        for _ in range(30):
            await pg.wait_for_timeout(150); states.add(await pg.evaluate("window.E.state"))
        check('Light Bob sneaks, then rushes', {'sneak', 'ready', 'rush'} <= states, ','.join(sorted(states)))
        check('Light Bob rush lands', await pg.evaluate("RUN.players[0].hp") < hp0)

        # Tea chests
        await start(pg, 'merchant')
        x0 = await pg.evaluate(f"{G}.plan.find(s=>s.beat==='twist').x0")
        await pg.evaluate(f"(()=>{{const g={G};g.cameras.main.scrollX={x0}-40;g.players[0].spr.setPosition({x0}+80,200);g.players[0].invuln=99;}})()")
        await pg.wait_for_timeout(1500)
        for i in range(3):
            # bring each crane on screen, then shoot its rope
            await pg.evaluate(f"(()=>{{const g={G},h=g.hangers[{i}];if(!h)return;g.cameras.main.scrollX=Math.max(g.cameras.main.scrollX,h.x-200);g.shoot(g.players[0],'coin',h.x-60,h.bottom-12,600,0,{{life:1}})}})()")
            await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(800)
        check('tea-chest ropes can be cut', await pg.evaluate(f"{G}.hangers.every(h=>h.cut)"))

        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
