"""Builds dist/tools-of-liberty.html: one self-contained page with Phaser, the simulation (src/sim.js),
the game code (src/game.js) and the UI font inlined.
Run `npm install` once, then `python3 build.py`."""
import base64, os
root = os.path.dirname(os.path.abspath(__file__))
p = lambda *a: os.path.join(root, *a)
phaser = open(p('node_modules', 'phaser', 'dist', 'phaser.min.js')).read().replace('</script', '<\\/script')
sim = open(p('src', 'sim.js')).read()
game = open(p('src', 'game.js')).read()
font = base64.b64encode(open(p('node_modules', '@fontsource', 'nunito', 'files', 'nunito-latin-800-normal.woff2'), 'rb').read()).decode()
html = open(p('src', 'shell.html')).read().replace('/*PHASER*/', phaser).replace('/*SIM*/', sim).replace('/*GAME*/', game).replace('/*FONT700*/', font)
os.makedirs(p('dist'), exist_ok=True)
open(p('dist', 'tools-of-liberty.html'), 'w').write(html)
print('built dist/tools-of-liberty.html', len(html) // 1024, 'KB')
