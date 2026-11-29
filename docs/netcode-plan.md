# Online co-op: netcode plan

Status: **groundwork done (v0.6.3), no networking yet.** This covers how online co-op will work and what's left to build. The design decisions it follows are in `game-design-decisions.md` → "Online co-op".

## The design: host-authoritative

- **The host's game is the real game.** One player (the host) runs the full simulation. Partners never change the game state; they send their button presses and draw what the host tells them.
- **Partners send inputs.** Each tick (60 per second), a partner's game sends its input for that tick: one small number with a bit per button (`INPUT_BITS` in `src/sim.js`). On the host, a remote player is just another input source next to the keyboard and gamepads.
- **The host sends snapshots.** About 20–30 times a second the host sends the game state, tagged with its tick number and, for each partner, the last input tick it has applied. It also sends the one-off events since the last snapshot (puffs, floating text, speech bubbles, item banners), because those aren't part of the state.
- **Partners draw slightly in the past.** A partner keeps the last few snapshots and draws about 100 ms behind, smoothly interpolating between two of them. Enemies, shots and the other players look smooth even when packets arrive unevenly.
- **Partners predict their own movement.** Waiting for the host to echo your own jumps would feel laggy, so a partner runs its own player locally, straight away, against the level geometry (the same `Player.update` and physics code as the host). When a snapshot arrives, the partner takes the host's version of its player at the acknowledged tick and replays the inputs the host hasn't seen yet. Usually nothing visibly changes; after a hit or a shove the player is quietly corrected.
  - Predicted: running, jumping, double jumps, dashes, dropping through platforms.
  - Not predicted: damage, enemies, pickups, money. Attacks are decided by the host; the partner can show a muzzle puff right away as a cosmetic touch.
- **Transport:** WebRTC data channels, peer to peer, with a small matchmaking/relay server that turns an invite code into a connection (and relays through TURN when two networks can't connect directly). Inputs and snapshots go on an unreliable, unordered channel; each input packet repeats the last few ticks so a lost packet costs nothing. Commands (below) go on a reliable channel.

Lockstep (every machine running the full simulation from inputs alone) was ruled out: browsers, Steam and phones don't promise bit-identical `Math.sin`/`Math.sqrt`, so the machines would drift apart. With host authority, small floating-point differences only affect the partner's own predicted movement, and the next snapshot corrects them.

## What's in place now

| Piece | Where |
| --- | --- |
| Game state and rules separated from drawing. The simulation has no Phaser or DOM and runs in Node. | `src/sim.js` (`Sim`, `Player`, `Enemy`) |
| Drawing only reads the state, interpolating between the last two ticks; effects come from `sim.events` | `src/game.js` (`Game` scene) |
| Fixed 60 Hz step: `sim.step(inputs)`, with `inputs[i]` = player i's bitmask | `Sim.step` |
| All randomness from one seeded generator (level variants, drops, enemy choices, crate loot, law offers) | `sim.r()`, `run.rng` |
| Players driven only by input streams; local keyboard, gamepad and touch feed `LocalInput` | `LocalInput.take()` |
| 1–4 players in the data, HUD, input and spawning (menus offer 1–2) | `MAX_PLAYERS` |
| Full-state snapshot/restore as plain JSON (~13 KB, ~3 KB gzipped) and a quick `hash()` for spotting desyncs | `sim.snapshot()`, `sim.restore()`, `Sim.fromSnapshot()` |
| Timers stored as data (not closures), so a snapshot taken at any tick resumes exactly | `sim.after()` |
| Every level records its start snapshot and per-tick inputs | `game.scene.getScene('Game').recording` |
| Tests: same seed + same inputs give the same state; snapshot → restore → continue gives the same state; a real keyboard session replays exactly | `tests/determinism.js`, `tests/smoke.py` |

## What's left to build

1. **Signalling and matchmaking server:** invite codes, WebRTC offer/answer exchange, and a TURN relay. Check that the Steam (Electron or similar) and phone (Capacitor or similar) wrappers support WebRTC.
2. **Message protocol:** a version handshake (both sides must run the same build), input packets with redundancy, snapshot packets, an event list, and commands. Start with JSON, and switch to a compact binary form if needed.
3. **Smaller snapshots:** send the level (`plan`, `decor`, `posts`, `solids`, `ledges`) once at level start and leave it out of every later snapshot. Then send changes against the last snapshot the partner confirmed, and round positions.
4. **`RemoteInput` source on the host:** a small jitter buffer per partner. If a tick's input hasn't arrived, repeat the last held buttons and drop any press.
5. **Partner view:** let the `Game` scene draw from a snapshot buffer instead of a local `Sim`. `draw()` already only reads state, so the partner can draw a `Sim` restored from snapshots, interpolating between snapshots instead of between ticks.
6. **Prediction and correction for the partner's own player:** split the player's movement out so it can run against a level-only world, keep the last ~1 s of inputs, and replay them on each snapshot. Smooth out small corrections instead of snapping.
7. **Events over the network:** tag events with their tick, play them when that tick is drawn, and skip the ones the partner already showed itself (its own jump puff).
8. **Commands for things that aren't button presses:** shop purchases and closing the shop (now `sim.shopBuy`/`sim.closeShop`, called directly), the law choice between levels (applied straight to `RUN` in the `Upgrade` scene), trade selection, ready-up. They should go through the host as `{tick, player, command}` messages, so the host stays in charge and replays stay exact. Decide who can open the shop and whether it pauses everyone (today it pauses the level).
9. **Scene flow:** the host decides when to move on (`sim.finished`), and partners follow: Upgrade, boss, End. Between levels the host sends the run (`RUN`) with the next level's seed.
10. **Lobby and connection UI:** create/join with a code, pick trades, show ping, and handle a partner disconnecting (their player drops out; the host keeps playing). Host migration is out of scope: if the host leaves, the session ends.
11. **Mixed local + online:** two players on the host's keyboard plus a remote partner. The data already allows it; it needs input-to-player mapping in the lobby.
12. **4-player mode tuning:** enemy counts, boss health, camera and a HUD that fits four. See the design doc.
13. **Network test rig:** a host and a partner running headless in Node over a fake link with set latency and packet loss, checking that the partner's corrected state matches the host's.

## Rules to keep the simulation network-ready

- `src/sim.js` must not use Phaser, the DOM, `Math.random`, `Date` or real time. Use `sim.r()` / `sim.between()` / `sim.pick()` for randomness, and `sim.after(seconds, task)` for anything delayed.
- Game state is plain data on the `Sim` (no functions, no references between objects; entities refer to each other by `id`), so `snapshot()` stays a plain copy.
- `src/game.js` never changes the simulation's state: it reads it and calls `sim.step()`. Anything else (shop, laws) is a command and goes in the list above.
- `python3 tests/smoke.py` (which runs `node tests/determinism.js`) must keep passing; it catches anything that breaks replays.
