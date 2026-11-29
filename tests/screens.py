"""Phone-size screenshots of every Harbor Docks section (both variants) and the boss arena.

    python3 build.py && python3 tests/screens.py [out_dir]      (default: tests/out/screens)

Uses a landscape phone viewport with touch emulation, so the touch controls show.
Each shot pauses the game after the guards of that stretch have spawned and settled.
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'tools-of-liberty.html')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tests', 'out', 'screens')
CHROME = os.environ.get('CHROME')
G = "game.scene.getScene('Game')"

async def start(pg, trade, stage='docks', variant=0):
    await pg.evaluate(f"window.FORCE_VARIANT={variant};newRun(['{trade}']);game.scene.getScenes(true)[0].scene.start('Game',{{stage:'{stage}'}})")
    await pg.wait_for_timeout(900)

async def shot(pg, name):
    await pg.evaluate(f"{G}.scene.pause()")
    await pg.wait_for_timeout(120)
    await pg.screenshot(path=os.path.join(OUT, name + '.png'))
    await pg.evaluate(f"{G}.scene.resume()")

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = await b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        await pg.goto(PAGE); await pg.wait_for_timeout(2500)
        for v in (0, 1):
            await start(pg, 'blacksmith', variant=v)
            plan = await pg.evaluate(f"{G}.plan.map(s=>({{beat:s.beat,name:s.name,x0:s.x0,x1:s.x1}}))")
            for si, sec in enumerate(plan):
                x, k = sec['x0'], 0
                while x < sec['x1'] - 40:
                    # walk the camera there, drop the player in, let the guards of this stretch spawn and land
                    await pg.evaluate(f"""(()=>{{const g={G},cam=g.cameras.main;cam.scrollX=Math.min({x},g.levelW-W);
                      const p=g.players[0];p.invuln=99;p.cfg.hp=p.cfg.maxHp;p.spr.setPosition(cam.scrollX+W*0.42,(typeof GY!=='undefined'?GY:188)-60);p.spr.body.setVelocity(0,0);
                      g.trickleT=99;}})()""")
                    await pg.wait_for_timeout(900)
                    await shot(pg, f"v{v}_{si}_{sec['beat']}_{k}")
                    x += await pg.evaluate("W"); k += 1
        await start(pg, 'merchant', stage='boss')
        await pg.evaluate(f"{G}.players[0].invuln=999")
        await pg.wait_for_timeout(4200)
        await shot(pg, 'boss_1_paperwork')
        for ph, frac in ((2, 0.6), (3, 0.3)):
            await pg.evaluate(f"(()=>{{const b={G}.boss;b.hp=b.maxHp*{frac};}})()")
            await pg.wait_for_timeout(2600)
            await shot(pg, f'boss_{ph}')
        await b.close()
    print('screenshots in', OUT)

asyncio.run(main())
