# Working on Tools of Liberty

- All game code is in `src/game.js` (Phaser 3.80.1, Arcade physics). `src/shell.html` holds the page shell and touch controls.
- Build: `npm install` once, then `python3 build.py` → `dist/tools-of-liberty.html` (one self-contained page).
- Test after every change: `python3 tests/smoke.py` (set `QUICK=1` to skip the two full-level playthroughs). Fix any FAIL before committing.
- Logic runs on a 384×216 grid rendered at 3×. Planned change: 480×270 with 32px characters (see the design doc).
- Levels are built from the `DOCKS_TEMPLATE` beats in `game.js`; each beat has hand-made variants. `window.FORCE_VARIANT = 0|1` pins variants for testing.
- The live design doc is `claude/game-design-decisions.md` in the Claude Project; `docs/game-design-decisions.md` is a copy. When a decision changes, update the Project doc and copy it here.
- Keep dialogue in the lists near the top of `game.js` (voice rule: Redcoats, Tories and townsfolk talk like the internet; laws, the Town Crier and real historical figures stay formal 18th-century).
- Commit to `main` with a short summary of what changed and why; add a build-history line to the design doc for anything players will notice.
