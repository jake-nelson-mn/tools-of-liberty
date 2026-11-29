"""Headless smoke tests for the built game (dist/tools-of-liberty.html).

    pip install playwright && python3 -m playwright install chromium   (or set CHROME=/path/to/chrome)
    python3 build.py && python3 tests/smoke.py

Checks: both level variants can be played start to exit, the boss stage loads,
the Regular's bayonet jab and the Light Bob's rush land, tea-chest ropes can be cut,
and the simulation's hitboxes match the art.
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'tools-of-liberty.html')
CHROME = os.environ.get('CHROME')
G = "game.scene.getScene('Game')"
S = G + ".sim"  # the simulation: all game state lives here
fails = []

def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({detail})' if detail else ''))
    if not ok: fails.append(name)

async def start(pg, trade, stage='docks', variant=0):
    await pg.evaluate(f"window.FORCE_VARIANT={variant};newRun(['{trade}']);game.scene.getScenes(true)[0].scene.start('Game',{{stage:'{stage}'}})")
    await pg.wait_for_timeout(800)

async def clear(pg):
    await pg.evaluate(f"(()=>{{const g={S};g.trickleT=999;g.postIdx=999;g.enemies.forEach(e=>{{e.dead=true;e.gone=true;e.cleanup(0)}});}})()")

async def playthrough(pg, variant):
    await start(pg, 'blacksmith', variant=variant)
    await pg.evaluate(f"window.inv=setInterval(()=>{{const g={G}.sim;if(g&&g.players)g.players.forEach(p=>{{p.invuln=9;p.cfg.hp=p.cfg.maxHp}})}},200)")
    await pg.keyboard.down('d'); await pg.keyboard.down('j')
    reached = False
    for i in range(160):
        await pg.wait_for_timeout(700)
        if i % 2 == 0:
            await pg.keyboard.press('w'); await pg.wait_for_timeout(180); await pg.keyboard.press('w')
        if not await pg.evaluate("game.scene.isActive('Game')"):
            reached = True; break
    await pg.keyboard.up('d'); await pg.keyboard.up('j')
    await pg.evaluate("clearInterval(window.inv)")
    check(f'level variant {variant} playable to the exit', reached and 'Upgrade' in await pg.evaluate("game.scene.getScenes(true).map(s=>s.scene.key)"))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 960, 'height': 540}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(PAGE); await pg.wait_for_timeout(2500)

        if not os.environ.get("QUICK"):
            for v in (0, 1): await playthrough(pg, v)

        await start(pg, 'merchant', stage='boss')
        await pg.wait_for_timeout(2000)
        check('boss stage loads', await pg.evaluate(f"!!{S}.boss"))

        # Regular jab
        await start(pg, 'merchant'); await clear(pg)
        await pg.evaluate(f"(()=>{{const g={S};Object.assign(g.players[0],{{x:100,y:170}});window.E=g.spawn('regular',0.5,150);}})()")
        await pg.wait_for_timeout(1200)
        await pg.evaluate(f"(()=>{{const g={S};const e=window.E;e.state='reload';e.t=0.05;g.players[0].invuln=0;Object.assign(g.players[0],{{x:e.x-30,y:e.y}})}})()")
        hp0 = await pg.evaluate("RUN.players[0].hp"); seen = []
        for _ in range(10):
            await pg.wait_for_timeout(120); seen.append(await pg.evaluate(f"[window.E.state, RUN.players[0].hp, Math.round(window.E.x - {S}.players[0].x)]"))
        check('Regular bayonet jab lands', await pg.evaluate("RUN.players[0].hp") < hp0, str(seen[:6]))

        # Light Bob sneak + rush
        await start(pg, 'merchant'); await clear(pg)
        await pg.evaluate(f"(()=>{{const g={S};Object.assign(g.players[0],{{x:300,y:170,invuln:0}});window.E=g.spawn('lightbob',-0.05,150)}})()")
        states = set(); hp0 = await pg.evaluate("RUN.players[0].hp")
        for _ in range(30):
            await pg.wait_for_timeout(150); states.add(await pg.evaluate("window.E.state"))
        check('Light Bob sneaks, then rushes', {'sneak', 'ready', 'rush'} <= states, ','.join(sorted(states)))
        check('Light Bob rush lands', await pg.evaluate("RUN.players[0].hp") < hp0)

        # Tea chests
        await start(pg, 'merchant')
        x0 = await pg.evaluate(f"{S}.plan.find(s=>s.beat==='twist').x0")
        await pg.evaluate(f"(()=>{{const g={S};g.camX={x0}-20;Object.assign(g.players[0],{{x:{x0}+40,y:150,invuln:99}});}})()")
        await pg.wait_for_timeout(1500)
        await pg.evaluate(f"(()=>{{const g={S};g.hangers.forEach(h=>g.shoot(g.players[0],'coin',h.x-30,h.bottom-6,300,0,{{life:1}}))}})()")
        await pg.wait_for_timeout(1500)
        check('tea-chest ropes can be cut', await pg.evaluate(f"{S}.hangers.every(h=>h.cut)"))

        check('sim hitboxes match the art', not await pg.evaluate("window.FRAME_MISMATCH.length"), await pg.evaluate("window.FRAME_MISMATCH.join(',')"))

        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
