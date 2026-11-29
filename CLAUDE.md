# Working on Tools of Liberty

- All game code is in `src/game.js` (Phaser 3.80.1, Arcade physics). `src/shell.html` holds the page shell and touch controls.
- Build: `npm install` once, then `python3 build.py` → `dist/tools-of-liberty.html` (one self-contained page).
- Test after every change: `python3 tests/smoke.py` (set `QUICK=1` to skip the two full-level playthroughs). Fix any FAIL before committing.
- Logic runs on a 480×270 grid rendered at 3× (1440×810): 32px characters, 16px tiles (`T`), ground at `GY = 240`. Lay levels out in tiles: 2T = one jump, 4T = double jump, 8T = rigging/rooftops (reach via ledges or bouncy awnings). The smoke test checks every surface is reachable.
- `python3 tests/screens.py` takes phone-size screenshots of every section and the boss.
- Levels are built from the `DOCKS_TEMPLATE` beats in `game.js`; each beat has hand-made variants. `window.FORCE_VARIANT = 0|1` pins variants for testing.
- The live design doc is `claude/game-design-decisions.md` in the Claude Project; `docs/game-design-decisions.md` is a copy. When a decision changes, update the Project doc and copy it here.
- Keep dialogue in the lists near the top of `game.js` (voice rule: Redcoats, Tories and townsfolk talk like the internet; laws, the Town Crier and real historical figures stay formal 18th-century).
- Commit to `main` with a short summary of what changed and why; add a build-history line to the design doc for anything players will notice.
