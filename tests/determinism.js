// Determinism tests for the simulation, run headless in Node (no Phaser, no browser):
//   node tests/determinism.js
// 1. The same seed + the same recorded inputs give an identical final state, twice in a row.
// 2. A different seed gives a different run (so the seed really drives the randomness).
// 3. snapshot() part-way, restore() into a fresh Sim, carry on: same final state as never stopping.
// 4. 1-4 players all run.
// tests/smoke.py runs this too, and also replays a real keyboard play session recorded in the browser.
'use strict';
const S = require('../src/sim.js');
const { createRun, startLevel, Sim, encodeInput } = S;
let fails = 0;
const check = (name, ok, detail = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? `  (${detail})` : '')); if (!ok) fails++; };

// A scripted "player": pushes right and attacks, with jumps, throws, specials and trade moves mixed in.
// Its choices come from its own little generator, so the recording is the same every time.
function recordInputs(nPlayers, ticks, seed) {
  let r = seed >>> 0; const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  const out = [];
  for (let t = 0; t < ticks; t++) {
    const frame = [];
    for (let p = 0; p < nPlayers; p++) {
      const back = (t + p * 97) % 900 > 820; // now and then, back off a little
      frame.push(encodeInput({ right: !back, left: back, attack: rnd() < 0.85, down: rnd() < 0.03,
        jumpP: rnd() < 0.05, secP: rnd() < 0.01, specP: rnd() < 0.005, abilityP: rnd() < 0.01, actP: rnd() < 0.005 }));
    }
    out.push(frame);
  }
  return out;
}
const trades = n => ['blacksmith', 'merchant', 'blacksmith', 'merchant'].slice(0, n);
function play(seed, stage, inputs, n = 1, opts = {}) {
  const sim = startLevel(createRun(trades(n), seed), stage, opts);
  for (const f of inputs) sim.step(f);
  return sim;
}

const TICKS = 60 * 75; // 75 seconds of play
for (const stage of ['docks', 'boss']) {
  for (const n of [1, 2]) {
    const inputs = recordInputs(n, TICKS, 99 + n);
    const a = play(1234, stage, inputs, n), b = play(1234, stage, inputs, n);
    const sa = JSON.stringify(a.snapshot()), sb = JSON.stringify(b.snapshot());
    check(`${stage}, ${n}P: same seed + same inputs = same final state`, sa === sb, `tick ${a.tick}, hash ${a.hash()}, ${a.enemies.length} enemies, $${a.run.dollars.toFixed(2)}, camX ${a.camX.toFixed(0)}`);
    const c = play(4321, stage, inputs, n);
    check(`${stage}, ${n}P: a different seed gives a different run`, JSON.stringify(c.snapshot()) !== sa);
    // snapshot half-way, rebuild from the snapshot, finish the run
    const half = startLevel(createRun(trades(n), 1234), stage);
    inputs.slice(0, TICKS / 2).forEach(f => half.step(f));
    const snap = JSON.parse(JSON.stringify(half.snapshot())); // as if it had gone over the network
    const resumed = Sim.fromSnapshot(snap);
    inputs.slice(TICKS / 2).forEach(f => resumed.step(f));
    check(`${stage}, ${n}P: snapshot + restore mid-level carries on identically`, JSON.stringify(resumed.snapshot()) === sa);
  }
}
for (const v of [0, 1]) {
  const inputs = recordInputs(1, 60 * 40, 7);
  const a = play(55, 'docks', inputs, 1, { forceVariant: v }), b = play(55, 'docks', inputs, 1, { forceVariant: v });
  check(`docks variant ${v}: deterministic`, a.hash() === b.hash() && JSON.stringify(a.snapshot()) === JSON.stringify(b.snapshot()), a.plan.map(s => s.vi).join(''));
}
for (const n of [3, 4]) {
  const sim = play(8, 'docks', recordInputs(n, 60 * 20, 3), n);
  check(`${n} players run`, sim.players.length === n && sim.tick === 60 * 20, `hpScale ${sim.hpScale}`);
}
process.exit(fails ? 1 : 0);
