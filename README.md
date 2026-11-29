# Tools of Liberty

A comedic roguelike run-and-gun set in the American Revolution. You play a colonial tradesperson (a blacksmith, a merchant, a farmer…) and fight Redcoats with the tools of your trade. Inspired by Metal Slug and Sunset Riders.

Current state: a playable prototype (v0.7) with placeholder art. It has the Harbor Docks level built from shuffled hand-made sections, the Stamp Man boss, two trades, items, laws, the Peddler, and same-screen co-op. It plays on PC (keyboard or gamepad) and phones (touch).

## Build and play

```
npm install
python3 build.py
```

Open `dist/tools-of-liberty.html` in a browser. It's a single self-contained page (Phaser 3.80.1, the game code and the Nunito font all inlined).

## Test

```
pip install playwright && python3 -m playwright install chromium
python3 tests/smoke.py
```

The smoke test checks jump heights, that every platform in both level variants and the boss arena is reachable, plays both variants to the exit, beats the boss with a bot, and checks the key enemy behaviors. `python3 tests/screens.py` saves phone-size screenshots of every section. Set `CHROME=/path/to/chrome` to use an installed browser.

## Layout

| Path | What it is |
| --- | --- |
| `src/game.js` | All game code (Phaser scenes, player, enemies, level template, UI) |
| `src/shell.html` | Page shell, touch controls, font face; `build.py` fills in the placeholders |
| `build.py` | Builds `dist/tools-of-liberty.html` |
| `tests/smoke.py` | Headless browser smoke tests |
| `docs/game-design-decisions.md` | Copy of the design doc (the live version is in the Claude Project) |

## Design docs

- Design decisions: `docs/game-design-decisions.md`
- Art Bible: https://claude.ai/artifact/Qa2wpAmNvbn6ktL1XQBgZ7
- Asset Inventory: https://claude.ai/artifact/6cPr7h1PkjzSCD9X7W21BX
- Level design research: https://claude.ai/artifact/Co7ydbYP8F8VnqznhC9gNp
