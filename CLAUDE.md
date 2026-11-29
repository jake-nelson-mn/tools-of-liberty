# Working on Tools of Liberty

- Game rules and state are in `src/sim.js`: data, dialogue, levels, players, enemies, physics. It has no Phaser and no DOM, steps at a fixed 60 Hz, is driven only by per-player input bitmasks, and has `snapshot()`/`restore()`. Input, drawing and screens are in `src/game.js` (Phaser 3.80.1). `src/shell.html` holds the page shell and touch controls.
- Simulation rules (they keep online co-op possible, see `docs/netcode-plan.md`): no `Math.random`, Phaser, DOM or real time in `sim.js`. Use `sim.r()`/`between()`/`pick()` for randomness and `sim.after()` for delays, keep state as plain data (entities refer to each other by `id`), and never change sim state from `game.js` (it only reads the state and calls `sim.step()`).
- Build: `npm install` once, then `python3 build.py` → `dist/tools-of-liberty.html` (one self-contained page).
- Test after every change: `python3 tests/smoke.py` (set `QUICK=1` to skip the two full-level playthroughs). It also runs `node tests/determinism.js` (headless replays, about 2 s). Fix any FAIL before committing.
- Logic runs on a 384×216 grid rendered at 3×. Planned change: 480×270 with 32px characters (see the design doc).
- Levels are built from the `DOCKS_TEMPLATE` beats in `sim.js`; each beat has hand-made variants. `window.FORCE_VARIANT = 0|1` pins variants for testing (`forceVariant` when building a `Sim` directly).
- The live design doc is `claude/game-design-decisions.md` in the Claude Project; `docs/game-design-decisions.md` is a copy. When a decision changes, update the Project doc and copy it here.
- Keep dialogue in the lists near the top of `sim.js` (voice rule: Redcoats, Tories and townsfolk talk like the internet; laws, the Town Crier and real historical figures stay formal 18th-century).
- Commit to `main` with a short summary of what changed and why; add a build-history line to the design doc for anything players will notice.
