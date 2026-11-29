'use strict';
// ===== Tools of Liberty: input, drawing and screens =====
// The rules of the game live in sim.js (loaded first). This file reads the players' controls,
// draws the simulation with Phaser, and runs the menus. Online co-op will plug in here: a remote
// player is just another input source, and a partner's screen will draw snapshots from the host.
// The logic runs on a 384x216 grid; it's rendered at 3x so text and sprites stay crisp when scaled up.
const Z = 3, FONT = '"Nunito","Trebuchet MS",Arial,sans-serif';
function fitCam(sc) { sc.cameras.main.setZoom(Z).setOrigin(0, 0); }
const IS_TOUCH = window.matchMedia && matchMedia('(pointer: coarse)').matches;

// ---------- Input: every source feeds the same actions ----------
// Gestures map to actions here. Add new gestures (e.g. circle) by adding a recognizer + a line below.
const GESTURES = { swipeDown: 'ability', swipeUp: 'jump' };
const TOUCH = { left: false, right: false, down: false, jump: false, attack: false, secondary: false, special: false, pulses: { ability: 0, jump: 0 } };

function setupTouch() {
  const stick = document.getElementById('stick'), knob = document.getElementById('knob');
  let sid = null, sx = 0, sy = 0;
  const move = e => {
    const r = stick.getBoundingClientRect().width / 2;
    let dx = (e.clientX - sx) / r, dy = (e.clientY - sy) / r; const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    knob.style.transform = `translate(${dx * r * 0.6}px,${dy * r * 0.6}px)`;
    TOUCH.left = dx < -0.3; TOUCH.right = dx > 0.3; TOUCH.down = dy > 0.65;
  };
  stick.addEventListener('pointerdown', e => {
    e.preventDefault(); sid = e.pointerId; stick.setPointerCapture(sid);
    const r = stick.getBoundingClientRect(); sx = r.left + r.width / 2; sy = r.top + r.height / 2; move(e);
  });
  stick.addEventListener('pointermove', e => { if (e.pointerId === sid) move(e); });
  const end = e => { if (e.pointerId !== sid) return; sid = null; TOUCH.left = TOUCH.right = TOUCH.down = false; knob.style.transform = ''; };
  stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);

  const gest = document.getElementById('gest'); let g = null;
  gest.addEventListener('pointerdown', e => { e.preventDefault(); g = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
  gest.addEventListener('pointerup', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y, dt = performance.now() - g.t; g = null;
    if (dt > 500) return;
    let name = null;
    if (Math.abs(dy) > 35 && Math.abs(dy) > Math.abs(dx) * 1.3) name = dy > 0 ? 'swipeDown' : 'swipeUp';
    const action = name && GESTURES[name];
    if (action) TOUCH.pulses[action] = (TOUCH.pulses[action] || 0) + 1;
  });

  const act = document.getElementById('actbtn');
  if (act) act.addEventListener('pointerdown', e => { e.preventDefault(); TOUCH.pulses.interact = (TOUCH.pulses.interact || 0) + 1; });
  document.querySelectorAll('#btns button').forEach(b => {
    const a = b.dataset.a;
    const on = e => { e.preventDefault(); TOUCH[a] = true; TOUCH.pulses[a] = (TOUCH.pulses[a] || 0) + 1; b.classList.add('on'); };
    const off = () => { TOUCH[a] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => b.addEventListener(ev, off));
  });
}
function showTouch(on) {
  const el = document.getElementById('touch'); if (el) el.style.display = on && IS_TOUCH ? 'block' : 'none';
  if (!on) showActButton(false);
}
function showActButton(on, label) {
  const b = document.getElementById('actbtn'); if (!b) return;
  b.style.display = on && IS_TOUCH ? 'block' : 'none'; if (label) b.textContent = label;
}

// ---------- Local input: keyboard, gamepad and touch for one player ----------
// sample() runs every rendered frame and remembers presses; take() runs once per simulation tick and
// hands over that tick's input bitmask. A remote player (online co-op) will be another object with take().
class LocalInput {
  constructor(sc, idx, n) {
    this.sc = sc; this.idx = idx; this.n = n; this.prev = {}; this.held = {}; this.latch = {};
    const K = Phaser.Input.Keyboard.KeyCodes, kb = sc.input.keyboard;
    let map = {};
    if (n === 1) map = { left: [K.A, K.LEFT], right: [K.D, K.RIGHT], up: [K.W, K.UP, K.SPACE], down: [K.S, K.DOWN], attack: [K.J, K.Z], sec: [K.K, K.X], spec: [K.L, K.C], act: [K.E, K.ENTER] };
    else if (idx === 0) map = { left: [K.A], right: [K.D], up: [K.W, K.SPACE], down: [K.S], attack: [K.J], sec: [K.K], spec: [K.L], act: [K.E] };
    else if (idx === 1) map = { left: [K.LEFT], right: [K.RIGHT], up: [K.UP], down: [K.DOWN], attack: [K.COMMA, K.NUMPAD_ONE], sec: [K.PERIOD, K.NUMPAD_TWO], spec: [K.FORWARD_SLASH, K.NUMPAD_THREE], act: [K.ENTER] };
    // players 3 and 4 use gamepads only
    this.keys = {}; for (const a of ['left', 'right', 'up', 'down', 'attack', 'sec', 'spec', 'act']) this.keys[a] = (map[a] || []).map(c => kb.addKey(c));
    // Latch presses as the key goes down, so a tap that starts and ends within one frame still counts.
    // (Phaser's JustDown forgets a press once the key-up arrives in the same frame.)
    const bits = { up: 'jumpP', attack: 'attackP', sec: 'secP', spec: 'specP', down: 'abilityP', act: 'actP' };
    for (const a in bits) this.keys[a].forEach(k => k.on('down', () => { this.latch[bits[a]] = true; if (a === 'attack') this.latch.attackTap = true; }));
  }
  // Solo: pad 1. Two players: P1 gets pad 2, P2 gets pad 1 (as before). Four: P2-P4 get pads 1-3, P1 pad 4.
  pad() {
    const gp = this.sc.input.gamepad; if (!gp) return null;
    const pads = (gp.gamepads || []).filter(Boolean);
    return pads[(this.idx + this.n - 1) % this.n] || null;
  }
  sample() {
    const h = {}; for (const a in this.keys) h[a] = this.keys[a].some(k => k.isDown);
    const p = this.pad();
    if (p) {
      const sx = p.leftStick ? p.leftStick.x : 0, sy = p.leftStick ? p.leftStick.y : 0;
      h.left = h.left || p.left || sx < -0.4; h.right = h.right || p.right || sx > 0.4;
      h.down = h.down || p.down || sy > 0.65; h.up = h.up || p.A;
      h.attack = h.attack || p.X; h.sec = h.sec || p.B; h.spec = h.spec || p.Y;
      h.act = h.act || p.up || (p.buttons && p.buttons[8] && p.buttons[8].pressed);
    }
    const touch = IS_TOUCH && this.idx === 0;
    if (touch) {
      h.left = h.left || TOUCH.left; h.right = h.right || TOUCH.right; h.down = h.down || TOUCH.down;
      h.up = h.up || TOUCH.jump; h.attack = h.attack || TOUCH.attack; h.sec = h.sec || TOUCH.secondary; h.spec = h.spec || TOUCH.special;
    }
    const pr = this.prev, L = this.latch, JD = Phaser.Input.Keyboard.JustDown;
    // JustDown catches quick taps that start and end between two frames.
    const tapped = a => this.keys[a].map(k => JD(k)).some(Boolean);
    const press = (bit, a) => { if (tapped(a) || (h[a] && !pr[a])) L[bit] = true; };
    press('jumpP', 'up'); press('attackP', 'attack'); press('secP', 'sec'); press('specP', 'spec'); press('abilityP', 'down'); press('actP', 'act');
    if (touch) {
      const P = TOUCH.pulses, take = n => { const v = P[n]; P[n] = 0; return v > 0; };
      if (take('ability')) L.abilityP = true;
      if (take('jump')) L.jumpP = true;
      if (take('attack')) { L.attackP = true; L.attackTap = true; }
      if (take('secondary')) L.secP = true;
      if (take('special')) L.specP = true;
      if (take('interact')) L.actP = true;
    }
    this.prev = this.held = h;
  }
  take() {
    const h = this.held, L = this.latch;
    const m = encodeInput({ left: h.left, right: h.right, down: h.down, attack: h.attack || L.attackTap,
      jumpP: L.jumpP, attackP: L.attackP, secP: L.secP, specP: L.specP, abilityP: L.abilityP, actP: L.actP });
    this.latch = {}; return m;
  }
  reset() { this.sample(); this.latch = {}; } // swallow presses (e.g. the one that closed the shop)
}

// ---------- Saved in the browser ----------
const ALM = new Set();
try { JSON.parse(localStorage.getItem('tol_almanac') || '[]').forEach(k => ALM.add(k)); } catch (e) {}
function discover(k) { if (ALM.has(k)) return false; ALM.add(k); try { localStorage.setItem('tol_almanac', JSON.stringify([...ALM])); } catch (e) {} return true; }
function treasury(add) {
  try { let t = +localStorage.getItem('tol_treasury') || 0; if (add) { t += add; localStorage.setItem('tol_treasury', t); } return t; } catch (e) { return 0; }
}
// The current run. A fresh run gets a fresh seed (the one place real randomness enters); pass a seed to replay one.
let RUN = null;
function newRun(trades, seed) {
  RUN = createRun(trades, seed !== undefined ? seed : (Math.random() * 4294967296) >>> 0, [...ALM]);
  return RUN;
}

// ---------- Pixel art ----------
const PAL = { k: 0x2b1d14, s: 0xe8b088, h: 0x5a3a22, a: 0x6b4a2e, w: 0xe8dcc0, d: 0x666a70, l: 0xa8aab0, G: 0x3d6b3a, r: 0xc0392b, W: 0xf4efe2, b: 0x1f1a17, y: 0xe0b030, n: 0x2e3b5c, B: 0x7a5230, o: 0xffb347, p: 0x6a4a7a, e: 0xd9c7a0 };
const ART = {
  blacksmith: ['....hhhh....', '...hhhhhh...', '...ssssss...', '...sbssbs...', '...ssssss...', '....hhhh....', '..wwaaaaww..', '.swwaaaawws.', '.swwaaaawws.', '.s.waaaaw.s.', '...aaaaaa...', '...aaaaaa...', '...BBBBBB...', '...nn..nn...', '...nn..nn...', '..kkk..kkk..'],
  merchant: ['..bbbbbbbb..', '.bbbbbbbbbb.', '...ssssss...', '...sbssbs...', '...ssssss...', '....WWWW....', '..GGWWWWGG..', '.GGGWyyWGGG.', '.sGGGyyGGGs.', '..GGGGGGGG..', '..GGGyyGGG..', '..GGGGGGGG..', '...nn..nn...', '...WW..WW...', '...WW..WW...', '..bbb..bbb..'],
  regular: ['..bbbbbbbb......', '.bbbbbbbbbb.....', '...ssssss.......', '...sbssbs.......', '...ssssss.......', '..rrWrrWrr......', '.rrrrWWrrrrBBddd', '.srrrWWrrrs.....', '..rrWrrWrr......', '..rrrrrrrr......', '...WWWWWW.......', '...WW..WW.......', '...WW..WW.......', '...bb..bb.......', '..bbb..bbb......'],
  grenadier: ['....bbbb....', '...bbyybb...', '...bbbbbb...', '...bbyybb...', '...bbbbbb...', '...ssssss...', '...sbssbs...', '...ssssss...', '..rrWrrWrr..', '.rrrrWWrrrr.', '.srrrWWrrrs.', '..rrrrrrrr..', '...WWWWWW...', '...WW..WW...', '...WW..WW...', '...bb..bb...', '..bbb..bbb..'],
  tory: ['...WWWWWW...', '..WWWWWWWW..', '..WssssssW..', '..WsbssbsW..', '...ssssss...', '....ssss....', '..ppWWWWpp..', '.pppWWWWppp.', '.sppppppps..', '..pppppppp..', '..pppppppp..', '...nn..nn...', '...ee..ee...', '...ee..ee...', '..bbb..bbb..'],
  hammer: ['dddddd', 'dlllld', 'dddddd', '..BB..', '..BB..', '..BB..', '..BB..', '..BB..', '..BB..'],
  hat: ['..bbbbbb..', 'bbbbbbbbbb', '.b......b.'],
  tallhat: ['.bbbb.', 'bbyybb', 'bbbbbb', 'bbyybb', 'bbbbbb'],
  lantern: ['..bb..', '.bbbb.', '.bkkb.', '.bkkb.', '.bkkb.', '.bbbb.', '..bb..'],
  lanternlit: ['..bb..', '.bbbb.', '.boob.', '.byyb.', '.boob.', '.bbbb.', '..bb..'],
  lanternx: ['..bb..', '.b..b.', '.bk.b.', '..kkb.', '.bk...', '.bb.b.'],
  shoe: ['dd...dd', 'll...ll', 'dd...dd', 'll...ll', 'dd...dd', '.ddddd.', '..ddd..'],
  anvil: ['dddddddddddddddd', 'llllllllllllllll', '.dddddddddddddd.', '....dddddddd....', '.....dddddd.....', '.....dddddd.....', '...dddddddddd...', '..dddddddddddd..'],
  stamp: ['....BBBB....', '....BBBB....', '....BBBB....', '....BBBB....', '...yyyyyy...', '.rrrrrrrrrr.', 'rrrrrrrrrrrr', 'rrrrrrrrrrrr'],
  lightbob: ['...bbbbb......', '..bbbbbbb.....', '..byyyyyb.....', '...ssssss.....', '...sbssbs.....', '...ssssss.....', '..rrWrrWr.....', '.rrrrWWrrrBBdl', '.srrrWWrrs....', '..rrrrrrr.....', '...WWWWW......', '...WW.WW......', '..WW...WW.....', '..bb...bb.....'],
  cap: ['.bbbb.', 'bbbbbb', 'byyyyb'],
  taxman: ['..bbbbbbbb..', '.bbbbbbbbbb.', '...ssssss...', '...sbssbs...', '...ssssss...', '..ddWWWWdd..', '.dddWWWWddd.', '.sddWWWWdds.', '..ddWWWWdd..', '..ddddddWW..', '..ddddddWW..', '...nn..nn...', '...bb..bb...', '..bbb..bbb..'],
  militia: ['..bbbbbbbb..', '.bbbbbbbbbb.', '...ssssss...', '...sbssbs...', '...ssssss...', '..nnWWWWnn..', '.nnnWWWWnnn.', '.snnnnnnnns.', '..nnnyynnn..', '..nnnnnnnn..', '...ee..ee...', '...ee..ee...', '...ee..ee...', '..bbb..bbb..'],
  peddler: ['.BBBBBBBBBB.', '..BBBBBBBB..', '...ssssss...', '...sbssbs...', '...shhhhs...', '....hhhh....', '..BByyyyBB..', '.BBBByyBBBB.', '.sBBBBBBBBs.', '..BBBBBBBB..', '..BBBBBBBB..', '...nn..nn...', '...nn..nn...', '..bbb..bbb..'],
  i_f_cake: ['........', '........', '..yyyy..', '.yoyyoy.', '.yyyyyy.', '..oooo..', '........', '........'],
  i_f_turkey: ['....BBB.', '...BBBBB', '..BBoBBB', '..BBBBB.', '.WBBBB..', 'WW......', 'W.......', '........'],
  i_f_coffee: ['..w.w...', '...w....', '.WWWWW..', '.WbbbWWW', '.WbbbW.W', '.WWWWWWW', '..WWW...', '........'],
  i_f_tea: ['...nn...', '.WWWWWW.', 'WWWWWWWWW', 'WnWWnWW.W', 'WWWWWWW.', '.WWWWWW.', '..nnnn..', '........'],
  i_rivets: ['........', '.oo..oo.', '.oy..oy.', '........', '..oo..oo', '..oy..oy', '........', '........'],
  i_apron: ['..aaaa..', '..a..a..', '.aaaaaa.', '.aayyaa.', '.aaaaaa.', '.aaaaaa.', '..aaaa..', '........'],
  i_coals: ['........', '...o....', '..oyo...', '.oryro..', '.rrrrro.', 'kkkkkkkk', '........', '........'],
  i_dice: ['WWWWWWW.', 'WbWWWbW.', 'WWWWWWW.', 'WWWbWWW.', 'WWWWWWW.', 'WbWWWbW.', 'WWWWWWW.', '........'],
  i_tea: ['........', '.WWWWW..', '.WhhhWWW', '.WhhhW.W', '.WWWWWWW', '..WWW...', '.WWWWW..', '........'],
  i_ledger: ['.GGGGGG.', '.GyGGGG.', '.GGGGGG.', '.GGWWGG.', '.GGGGGG.', '.GGGGGG.', '.wwwwww.', '........'],
  i_wig: ['..WWWW..', '.WWWWWW.', 'WWssssWW', 'WWsbbsWW', 'WWssssWW', 'WW.ss.WW', 'W......W', '........'],
  i_watch: ['...yy...', '..yyyy..', '.yWWWWy.', '.yWbWWy.', '.yWbbWy.', '.yWWWWy.', '..yyyy..', '........'],
  boss: ['......WWWWWWWW......', '.....WWWWWWWWWW.....', '....WWWssssssWWW....', '....WWsbssssbsWW....', '....WWssssssssWW....', '.....W.ssrrss.W.....', '.......ssssss.......', '.....bbbWWWWbbb.....', '...bbbbbWWWWbbbbb...', '..bbbbbbbyybbbbbbb..', '..bbbbbbbbbbbbbbbb..', '..ssbbbbbyybbbbbss..', '..ss.bbbbbbbbbb.ss..', '.....bbbbbbbbbb.....', '.....bbbbyybbbbb....', '.....bbbbbbbbbb.....', '.....nnnnnnnnnn.....', '.....nnnn..nnnn.....', '.....WWWW..WWWW.....', '.....WWWW..WWWW.....', '.....WWWW..WWWW.....', '....bbbbb..bbbbb....'],
};
function makeTex(sc, key, rows, s = 1) {
  const w = Math.max(...rows.map(r => r.length)), h = rows.length;
  const g = sc.make.graphics({ x: 0, y: 0 }, false);
  rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) { const c = PAL[r[x]]; if (c === undefined) continue; g.fillStyle(c); g.fillRect(x * s, y * s, s, s); } });
  g.generateTexture(key, w * s, h * s); g.destroy();
}
function gtex(sc, key, w, h, fn) { const g = sc.make.graphics({ x: 0, y: 0 }, false); fn(g); g.generateTexture(key, w, h); g.destroy(); }
function txt(sc, x, y, s, size = 10, color = '#f4efe2', extra = {}) {
  // Small sizes get a bigger bump: they need to stay legible on a phone.
  const px = size <= 8 ? size + 2 : size + 1;
  return sc.add.text(x, y, s, Object.assign({ fontFamily: FONT, fontStyle: 'bold', fontSize: px + 'px', color, stroke: '#2b1d14', strokeThickness: 3, resolution: 3, align: 'center' }, extra));
}
function crier(sc, msg, dur = 2200) {
  const c = sc.add.container(W / 2, -30).setScrollFactor(0).setDepth(300);
  const t = sc.add.text(0, 0, 'HEAR YE! ' + msg, { fontFamily: FONT, fontStyle: 'bold', fontSize: '12px', color: '#2b1d14', resolution: 3, align: 'center', wordWrap: { width: 340 } }).setOrigin(0.5);
  const bg = sc.add.rectangle(0, 0, t.width + 24, t.height + 10, 0xe8dcc0).setStrokeStyle(2, 0x7a5230);
  const rl = sc.add.rectangle(-bg.width / 2, 0, 6, bg.height + 6, 0xb08a5a), rr = sc.add.rectangle(bg.width / 2, 0, 6, bg.height + 6, 0xb08a5a);
  c.add([bg, rl, rr, t]);
  sc.tweens.add({ targets: c, y: 40, duration: 320, ease: 'Back.Out', yoyo: true, hold: dur });
  sc.time.delayedCall(dur + 900, () => c.destroy());
}

// ---------- Boot ----------
class Boot extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    for (const [k, rows] of Object.entries(ART)) makeTex(this, k, rows, k === 'boss' || k === 'stamp' ? 2 : 1);
    gtex(this, 'coin', 5, 5, g => { g.fillStyle(0xe0b030); g.fillCircle(2.5, 2.5, 2.5); g.fillStyle(0xfff0a0); g.fillRect(1, 1, 1, 2); });
    gtex(this, 'rivet', 4, 3, g => { g.fillStyle(0xff8c3a); g.fillRect(0, 0, 4, 3); g.fillStyle(0xffe08a); g.fillRect(1, 1, 2, 1); });
    gtex(this, 'cane', 3, 12, g => { g.fillStyle(0xe0b030); g.fillRect(0, 0, 3, 2); g.fillStyle(0x3b2a1a); g.fillRect(1, 2, 1, 10); });
    gtex(this, 'ball', 16, 9, g => {
      g.fillStyle(0xff3b1f, 0.25); g.fillEllipse(8, 4.5, 16, 9);
      g.fillStyle(0xff6a2a, 0.55); g.fillTriangle(0, 4.5, 11, 1.5, 11, 7.5);
      g.fillStyle(0xff3b1f, 0.9); g.fillCircle(11.5, 4.5, 3.5);
      g.fillStyle(0xffe08a); g.fillCircle(11.5, 4.5, 2.2);
      g.fillStyle(0xffffff); g.fillCircle(12, 4, 1);
    });
    gtex(this, 'mball', 4, 4, g => { g.fillStyle(0xbfe3ff); g.fillCircle(2, 2, 2); });
    gtex(this, 'purse', 8, 8, g => { g.fillStyle(0x9b6b43); g.fillCircle(4, 5, 3.5); g.fillStyle(0xe0b030); g.fillRect(2, 0, 4, 2); });
    gtex(this, 'bag', 11, 12, g => { g.fillStyle(0x9b6b43); g.fillEllipse(5.5, 7.5, 11, 9); g.fillStyle(0xe0b030); g.fillRect(3, 1, 5, 3); g.fillRect(4, 6, 3, 3); });
    gtex(this, 'bomb', 14, 15, g => {
      g.fillStyle(0xff3b1f, 0.3); g.fillCircle(7, 8, 7);
      g.fillStyle(0x1f1a17); g.fillCircle(7, 8.5, 4.5); g.fillStyle(0x666a70); g.fillRect(5, 6, 2, 2);
      g.fillStyle(0x7a5230); g.fillRect(7, 2, 1, 3);
      g.fillStyle(0xffe08a); g.fillCircle(8, 1.5, 1.5); g.fillStyle(0xffffff); g.fillRect(8, 1, 1, 1);
    });
    gtex(this, 'paper', 16, 13, g => {
      g.fillStyle(0xff3b1f, 0.35); g.fillRoundedRect(0, 0, 16, 13, 3);
      g.fillStyle(0xf4efe2); g.fillRect(2, 2, 12, 9); g.fillStyle(0xc0392b); g.fillRect(8, 4, 5, 5); g.fillStyle(0x999999); g.fillRect(3, 4, 4, 1); g.fillRect(3, 6, 4, 1); g.fillRect(3, 8, 4, 1);
    });
    gtex(this, 'wave', 16, 9, g => { g.fillStyle(0xf4efe2, 0.95); g.fillEllipse(8, 7, 16, 10); g.fillStyle(0xd9c7a0); g.fillEllipse(8, 8, 10, 5); });
    gtex(this, 'boom', 24, 24, g => { g.fillStyle(0xff8c3a); g.fillCircle(12, 12, 12); g.fillStyle(0xffe08a); g.fillCircle(12, 12, 6); });
    gtex(this, 'dust', 8, 8, g => { g.fillStyle(0xd9c7a0); g.fillCircle(4, 4, 4); });
    gtex(this, 'plank', 16, 16, g => { g.fillStyle(0x8a5a34); g.fillRect(0, 0, 16, 16); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x5e3b20); g.fillRect(0, 7, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(4, 0, 1, 7); g.fillRect(12, 8, 1, 7); });
    gtex(this, 'crate', 16, 16, g => { g.fillStyle(0xa0703c); g.fillRect(0, 0, 16, 16); g.lineStyle(1, 0x5e3b20); g.strokeRect(0.5, 0.5, 15, 15); g.lineBetween(1, 1, 15, 15); g.lineBetween(15, 1, 1, 15); });
    gtex(this, 'teacrate', 16, 16, g => { g.fillStyle(0xa0703c); g.fillRect(0, 0, 16, 16); g.fillStyle(0x3d6b3a); g.fillRect(0, 6, 16, 4); g.lineStyle(1, 0x5e3b20); g.strokeRect(0.5, 0.5, 15, 15); });
    gtex(this, 'water', 32, 26, g => { g.fillStyle(0x3f6f8f); g.fillRect(0, 0, 32, 26); g.fillStyle(0x6f9fbf); g.fillRect(2, 4, 6, 1); g.fillRect(18, 10, 7, 1); g.fillRect(8, 17, 5, 1); g.fillRect(24, 21, 6, 1); });
    gtex(this, 'ship', 72, 62, g => {
      g.fillStyle(0x3b2a1a); g.fillRect(22, 4, 2, 44); g.fillRect(46, 10, 2, 38);
      g.fillStyle(0xe8dcc0); g.fillRect(12, 10, 22, 14); g.fillRect(12, 28, 22, 12); g.fillRect(38, 16, 18, 12); g.fillRect(38, 31, 18, 10);
      g.fillStyle(0xc0392b); g.fillRect(24, 4, 6, 4);
      g.fillStyle(0x5e3b20); g.fillTriangle(0, 46, 72, 46, 62, 62); g.fillTriangle(0, 46, 62, 62, 8, 62);
      g.fillStyle(0x7a5230); g.fillRect(6, 50, 60, 2);
    });
    gtex(this, 'beam', 16, 6, g => { g.fillStyle(0x7a5230); g.fillRect(0, 0, 16, 6); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x4a3018); g.fillRect(0, 5, 16, 1); g.fillRect(7, 2, 1, 3); });
    gtex(this, 'awning', 16, 6, g => { g.fillStyle(0xc0392b); g.fillRect(0, 0, 16, 6); g.fillStyle(0xf4efe2); g.fillRect(0, 0, 4, 6); g.fillRect(8, 0, 4, 6); g.fillStyle(0x2b1d14, 0.3); g.fillRect(0, 5, 16, 1); });
    gtex(this, 'cannon', 22, 14, g => {
      g.fillStyle(0x3b3f45); g.fillRect(0, 3, 17, 6); g.fillRect(15, 2, 4, 8); g.fillStyle(0x6a6f78); g.fillRect(1, 4, 14, 1);
      g.fillStyle(0x7a5230); g.fillRect(6, 8, 12, 3); g.fillStyle(0x2b1d14); g.fillCircle(8, 11, 3); g.fillCircle(16, 11, 3); g.fillStyle(0xa8743f); g.fillCircle(8, 11, 1); g.fillCircle(16, 11, 1);
    });
    gtex(this, 'cball', 14, 14, g => { g.fillStyle(0xff3b1f, 0.3); g.fillCircle(7, 7, 7); g.fillStyle(0x1f1a17); g.fillCircle(7, 7, 4.5); g.fillStyle(0xff8c3a); g.fillCircle(5.5, 5.5, 1.5); });
    gtex(this, 'pigeon', 7, 5, g => { g.fillStyle(0x8a8f98); g.fillEllipse(3.5, 3, 6, 4); g.fillStyle(0x6a6f78); g.fillCircle(6, 1.5, 1.5); g.fillStyle(0xe0b030); g.fillRect(7, 1, 1, 1); });
    gtex(this, 'cards', 8, 4, g => { g.fillStyle(0xf4efe2); g.fillRect(0, 0, 3, 4); g.fillRect(5, 0, 3, 4); g.fillStyle(0xc0392b); g.fillRect(1, 1, 1, 2); g.fillRect(6, 1, 1, 2); });
    gtex(this, 'pamph', 6, 7, g => { g.fillStyle(0xe8dcc0); g.fillRect(0, 0, 6, 7); g.fillStyle(0x7a5230); g.fillRect(1, 1, 4, 1); g.fillRect(1, 3, 4, 1); g.fillRect(1, 5, 3, 1); });
    gtex(this, 'crateledge', 16, 6, g => { g.fillStyle(0x8a5a34); g.fillRect(0, 0, 16, 6); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x5e3b20); g.fillRect(0, 5, 16, 1); g.fillRect(7, 2, 1, 3); });
    // Items: gold light beam + sparkles (rare loot). Snacks: sit on a plain plate, no glow.
    gtex(this, 'lootbeam', 14, 64, g => { for (let y = 0; y < 64; y++) { const k = y / 64; g.fillStyle(0xffd24a, 0.75 * k); g.fillRect(1, y, 12, 1); g.fillStyle(0xffffff, 0.85 * k); g.fillRect(5, y, 4, 1); } });
    gtex(this, 'sparkle', 5, 5, g => { g.fillStyle(0xfff4c8); g.fillRect(2, 0, 1, 5); g.fillRect(0, 2, 5, 1); });
    gtex(this, 'plate', 14, 4, g => { g.fillStyle(0x8a8f99); g.fillEllipse(7, 2.5, 14, 3.5); g.fillStyle(0xf4efe2); g.fillEllipse(7, 1.8, 12, 2.6); });
    gtex(this, 'glow', 16, 16, g => { g.fillStyle(0xffe08a, 0.25); g.fillCircle(8, 8, 8); g.fillStyle(0xffe08a, 0.35); g.fillCircle(8, 8, 5); });
    gtex(this, 'mcrate', 16, 16, g => { g.fillStyle(0x8a5a2b); g.fillRect(0, 0, 16, 16); g.lineStyle(1, 0x3b2a1a); g.strokeRect(0.5, 0.5, 15, 15); g.fillStyle(0xffd27f); g.fillRect(5, 3, 6, 2); g.fillRect(10, 5, 2, 3); g.fillRect(7, 8, 3, 2); g.fillRect(7, 12, 3, 2); });
    gtex(this, 'cart', 46, 36, g => {
      g.fillStyle(0xc0392b); g.fillRect(2, 0, 42, 4); g.fillStyle(0xf4efe2); for (let x = 2; x < 44; x += 8) g.fillRect(x, 0, 4, 4);
      g.fillStyle(0x5e3b20); g.fillRect(4, 4, 2, 14); g.fillRect(40, 4, 2, 14);
      g.fillStyle(0x8a5a34); g.fillRect(0, 18, 46, 10); g.fillStyle(0xa8743f); g.fillRect(0, 18, 46, 2);
      g.fillStyle(0xe0b030); g.fillRect(8, 14, 5, 4); g.fillStyle(0x3d6b3a); g.fillRect(18, 13, 6, 5); g.fillStyle(0xf4efe2); g.fillRect(29, 14, 5, 4);
      g.fillStyle(0x2b1d14); g.fillCircle(10, 30, 6); g.fillCircle(36, 30, 6); g.fillStyle(0x7a5230); g.fillCircle(10, 30, 3); g.fillCircle(36, 30, 3);
    });
    gtex(this, 'stand', 8, 10, g => { g.fillStyle(0x5e3b20); g.fillRect(3, 0, 2, 10); g.fillRect(0, 8, 8, 2); });
    gtex(this, 'post', 4, 34, g => { g.fillStyle(0x5e3b20); g.fillRect(1, 0, 2, 34); g.fillRect(0, 0, 4, 2); });
    // The simulation sizes hitboxes from FRAMES; make sure they still match the art.
    window.FRAME_MISMATCH = Object.entries(FRAMES).filter(([k, [w, h]]) => { const f = this.textures.getFrame(k); return !f || f.width !== w || f.height !== h; }).map(([k]) => k);
    if (window.FRAME_MISMATCH.length) console.warn('sim.js FRAMES out of date for:', window.FRAME_MISMATCH.join(', '));
    this.scene.start('Menu');
  }
}

// ---------- Menu ----------
class Menu extends Phaser.Scene {
  constructor() { super('Menu'); }
  create() {
    fitCam(this); this.started = false;
    showTouch(false);
    this.np = 1; this.sel = ['blacksmith', 'merchant'];
    const g = this.add.graphics(); g.fillGradientStyle(0x8fb8d8, 0x8fb8d8, 0xf0d9a8, 0xf0d9a8, 1); g.fillRect(0, 0, W, H);
    this.add.tileSprite(0, H - 24, W, 24, 'plank').setOrigin(0);
    txt(this, W / 2, 22, 'TOOLS OF LIBERTY', 26, '#c0392b').setOrigin(0.5);
    txt(this, W / 2, 42, 'A Revolutionary Roguelike  ·  v0.6.3: ready for online co-op (under the hood)', 8).setOrigin(0.5);
    const btn = (y, fn) => txt(this, W / 2, y, '', 11, '#ffd27f').setOrigin(0.5).setInteractive({ useHandCursor: true }).on('pointerdown', fn);
    this.bPlayers = btn(60, () => { this.np = this.np === 1 ? 2 : 1; this.refresh(); });
    this.bP1 = btn(78, () => this.cycle(0));
    this.dP1 = txt(this, W / 2, 91, '', 7).setOrigin(0.5);
    this.bP2 = btn(106, () => this.cycle(1));
    this.dP2 = txt(this, W / 2, 119, '', 7).setOrigin(0.5);
    this.bStart = txt(this, W / 2, 142, '[ MARCH! ]', 14, '#f4efe2').setOrigin(0.5).setInteractive({ useHandCursor: true }).on('pointerdown', () => this.start());
    this.tweens.add({ targets: this.bStart, scale: 1.08, yoyo: true, repeat: -1, duration: 500 });
    this.help = txt(this, W / 2, 172, '', 7, '#f4efe2', { wordWrap: { width: 376 } }).setOrigin(0.5);
    txt(this, W / 2, H - 8, `Treasury: $${treasury()} Continental (worth almost nothing)   ·   Almanac: ${ALM.size}/${ITEM_KEYS.length} items found`, 7, '#ffd27f').setOrigin(0.5);
    const kb = this.input.keyboard;
    kb.on('keydown-ENTER', () => this.start()); kb.on('keydown-SPACE', () => this.start());
    kb.on('keydown-ONE', () => this.cycle(0)); kb.on('keydown-TWO', () => this.cycle(1));
    kb.on('keydown-C', () => { this.np = this.np === 1 ? 2 : 1; this.refresh(); });
    this.padPrev = true;
    this.refresh();
  }
  cycle(i) { if (i === 1 && this.np === 1) return; const k = TRADE_KEYS; this.sel[i] = k[(k.indexOf(this.sel[i]) + 1) % k.length]; this.refresh(); }
  refresh() {
    if (IS_TOUCH) this.np = 1;
    this.bPlayers.setText(IS_TOUCH ? 'Solo (co-op is PC for now)' : `< ${this.np === 1 ? 'SOLO' : 'CO-OP (2 players)'} >`);
    this.bP1.setText(`P1: < ${TRADES[this.sel[0]].name} >`); this.dP1.setText(TRADES[this.sel[0]].blurb);
    this.bP2.setVisible(this.np === 2); this.dP2.setVisible(this.np === 2);
    this.bP2.setText(`P2: < ${TRADES[this.sel[1]].name} >`); this.dP2.setText(TRADES[this.sel[1]].blurb);
    this.help.setText(IS_TOUCH
      ? 'Joystick to move · Swipe down: trade move · Swipe up: jump\nButtons: attack, throw, special, jump. Play with your phone sideways.'
      : this.np === 1
        ? 'Move A/D · Jump W · Attack J · Throw K · Special L · Trade move S · Shop E\nArrow keys and gamepads work too. Click a trade name to change it.'
        : 'P1: WASD + J K L, E to shop   ·   P2: arrows + , . /  Enter to shop\nOr plug in a gamepad for P2. Stand by a downed partner to revive them.');
  }
  start() { if (this.started) return; this.started = true; newRun(this.sel.slice(0, this.np)); this.scene.start('Game', { stage: 'docks' }); }
  update() {
    const gp = this.input.gamepad; const p = gp && (gp.gamepads || []).find(Boolean);
    const a = !!(p && p.A); if (a && !this.padPrev) this.start(); this.padPrev = a;
  }
}

// ---------- Game: steps the simulation at a fixed 60 Hz and draws it ----------
// Nothing here changes the game state: it reads `this.sim`, interpolates positions between the last
// two ticks, and turns sim.events into effects (puffs, floating text, shake, speech bubbles).
const TAG_COLORS = ['#ffd27f', '#7fb7ff', '#ff9f8f', '#9fe09f'];
class Game extends Phaser.Scene {
  constructor() { super('Game'); }
  init(d) { this.stage = d.stage || 'docks'; }
  create() {
    showTouch(true);
    const sim = this.sim = startLevel(RUN, this.stage, { forceVariant: window.FORCE_VARIANT });
    // Every tick's inputs are recorded, so a level can be replayed exactly (see tests/smoke.py).
    this.recording = { start: sim.snapshot(), inputs: [] };
    this.acc = 0; this.leaving = false;
    this.views = new Map(); this.bubbles = []; this.flashes = new Map();
    fitCam(this); this.cameras.main.scrollX = 0;
    this.drawBackground();
    this.add.tileSprite(0, GY, sim.levelW, H - GY, 'plank').setOrigin(0).setDepth(2);
    this.drawDecor();
    if (sim.cart) {
      const cx = sim.cart.x;
      this.add.image(cx + 12, GY, 'peddler').setOrigin(0.5, 1).setDepth(2.5);
      this.add.image(cx, GY, 'cart').setOrigin(0.5, 1).setDepth(3);
      this.cartPrompt = txt(this, cx, GY - 46, '', 8, '#ffd27f').setOrigin(0.5).setDepth(30).setVisible(false);
      this.tweens.add({ targets: this.cartPrompt, y: GY - 50, yoyo: true, repeat: -1, duration: 400 });
    }
    this.fx = this.add.graphics().setDepth(20);
    this.inputs = sim.players.map((p, i) => new LocalInput(this, i, sim.players.length));
    this.makeHud();
    this.events.on('resume', () => { showTouch(true); this.sim.closeShop(); this.inputs.forEach(s => s.reset()); this.acc = 0; });
    this.events.once('shutdown', () => showTouch(false));
    this.handleEvents(sim.drainEvents());
    this.draw(1);
  }
  update(time, delta) {
    const sim = this.sim;
    this.inputs.forEach(s => s.sample());
    this.acc = Math.min(this.acc + delta / 1000, 0.25);
    for (let n = 0; this.acc >= DT && n < 8; n++) {
      if (sim.finished || sim.shopOpen >= 0) { this.acc = 0; break; }
      const frame = this.inputs.map(s => s.take());
      this.recording.inputs.push(frame);
      sim.step(frame); this.acc -= DT;
      this.handleEvents(sim.drainEvents());
    }
    if (sim.finished && !this.leaving) { this.leaving = true; RUN = sim.run; this.scene.start(sim.finished.scene, sim.finished.data); return; }
    this.draw(Math.min(1, this.acc / DT));
  }

  // ---- one-off effects from the simulation ----
  handleEvents(evs) {
    const cam = this.cameras.main;
    for (const e of evs) switch (e.t) {
      case 'float': this.float(e.x, e.y, e.s, e.color); break;
      case 'say': this.say(e, e.msg, e.dur); break;
      case 'puff': this.puff(e.x, e.y); break;
      case 'boom': { const c = this.add.image(e.x, e.y, 'boom').setDepth(15).setScale(e.r / 12); this.tweens.add({ targets: c, scale: e.r / 8, alpha: 0, duration: 300, onComplete: () => c.destroy() }); break; }
      case 'spark': { const c = this.add.image(e.x, e.y, 'rivet').setDepth(15).setTint(0xffe08a); this.tweens.add({ targets: c, alpha: 0, scale: 0.3, duration: 120, onComplete: () => c.destroy() }); break; }
      case 'ember': { const c = this.add.image(e.x + Phaser.Math.Between(-4, 4), e.y, 'rivet').setDepth(15); this.tweens.add({ targets: c, y: e.y - 10, alpha: 0, duration: 400, onComplete: () => c.destroy() }); break; }
      case 'dust': [-1, 1].forEach(d => { const du = this.add.image(e.x, GY - 4, 'dust').setDepth(12); this.tweens.add({ targets: du, x: e.x + d * 46, scale: 2.2, alpha: 0, duration: 300, onComplete: () => du.destroy() }); }); break;
      case 'teaSpill': { const c = this.add.image(e.x, e.y, 'dust').setDepth(15).setTint(0x9b6b43).setScale(2); this.tweens.add({ targets: c, scale: 4, alpha: 0, duration: 350, onComplete: () => c.destroy() }); break; }
      case 'shake': cam.shake(e.ms, e.k); break;
      case 'flash': this.flashes.set(e.id, { until: this.time.now + e.dur * 1000, color: e.color, fill: true }); break;
      case 'tint': this.flashes.set(e.id, { until: this.time.now + e.dur * 1000, color: e.color, fill: false }); break;
      case 'crier': crier(this, e.msg, e.dur * 1000); break;
      case 'fadeOut': cam.fadeOut(e.ms, 31, 26, 23); break;
      case 'item': discover(e.key); this.refreshIcons(e.idx); this.itemBanner(e.key, e.isNew); break;
      case 'openShop': showActButton(false); this.scene.launch('Shop', { who: e.who }); this.scene.pause(); break;
      case 'recoil': { const v = this.views.get(e.id); if (v) { v.rx = -e.face * 3; this.tweens.add({ targets: v, rx: 0, duration: 300 }); } break; }
      case 'alert': this.alerted(e); break;
      case 'deskFlip': {
        const d = this.deskLook; if (!d) break;
        this.tweens.add({ targets: d, x: '-=60', y: '-=40', angle: -200, alpha: 0, duration: 700, ease: 'Quad.Out' });
        for (let i = 0; i < 6; i++) { const p = this.add.image(e.x, e.y - 10, 'paper').setDepth(14); this.tweens.add({ targets: p, x: e.x + Phaser.Math.Between(-90, 60), y: GY - 4, angle: Phaser.Math.Between(-400, 400), alpha: 0, duration: 1100, onComplete: () => p.destroy() }); }
        this.deskLook = null; break;
      }
    }
  }
  alerted(e) {
    const bang = txt(this, e.x, e.y - 12, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150);
    this.tweens.add({ targets: bang, y: bang.y - 8, alpha: 0, duration: 700, delay: 250, onComplete: () => bang.destroy() });
    const v = this.views.get(e.id); if (!v || !v.prop) return;
    const pr = v.prop; v.prop = null;
    if (e.activity === 'pigeon') this.tweens.add({ targets: pr, x: pr.x + 60, y: pr.y - 80, alpha: 0, duration: 700, onComplete: () => pr.destroy() });
    else this.tweens.add({ targets: pr, y: GY - 2, angle: 200, alpha: 0, duration: 500, delay: 100, onComplete: () => pr.destroy() });
  }
  float(x, y, s, color) { const t = txt(this, x, y, s, 8, color).setOrigin(0.5).setDepth(160); this.tweens.add({ targets: t, y: y - 18, alpha: 0, duration: 800, onComplete: () => t.destroy() }); }
  puff(x, y) { const c = this.add.image(x, y, 'dust').setDepth(15).setAlpha(0.9); this.tweens.add({ targets: c, scale: 2, alpha: 0, y: y - 6, duration: 350, onComplete: () => c.destroy() }); }
  say(e, msg, dur) {
    const t = this.add.text(e.x, e.y - 12, msg, { fontFamily: FONT, fontStyle: 'bold', fontSize: '10px', color: '#2b1d14', backgroundColor: '#f4efe2', padding: { x: 2, y: 1 }, resolution: 3 }).setOrigin(0.5, 1).setDepth(150);
    this.bubbles.push({ t, id: e.id, life: dur });
  }
  itemBanner(key, isNew) {
    if (this.banner) this.banner.destroy();
    const it = ITEMS[key], c = this.banner = this.add.container(W / 2, 62).setScrollFactor(0).setDepth(295);
    const bg = this.add.rectangle(0, 0, 250, isNew ? 40 : 32, 0xe8dcc0).setStrokeStyle(2, 0x7a5230);
    const icon = this.add.image(-112, 0, 'i_' + key).setScale(2);
    const t1 = txt(this, -100, isNew ? -13 : -9, it.name, 10, '#2b1d14', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0, 0.5);
    const t2 = txt(this, -100, isNew ? 1 : 6, it.desc, 7, '#5a3a22', { stroke: '#e8dcc0', strokeThickness: 0, wordWrap: { width: 220 }, align: 'left' }).setOrigin(0, 0.5);
    c.add([bg, icon, t1, t2]);
    if (isNew) c.add(txt(this, -100, 14, 'NEW! Added to the Almanac', 7, '#c0392b', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0, 0.5));
    c.setAlpha(0); this.tweens.add({ targets: c, alpha: 1, duration: 150 });
    this.time.delayedCall(2800, () => { if (c.active) this.tweens.add({ targets: c, alpha: 0, duration: 300, onComplete: () => c.destroy() }); });
  }

  // ---- static scenery ----
  drawBackground() {
    const isBoss = this.sim.stage === 'boss';
    const g = this.add.graphics().setScrollFactor(0).setDepth(-10);
    g.fillGradientStyle(0x8fb8d8, 0x8fb8d8, 0xf0d9a8, 0xf0d9a8, 1); g.fillRect(0, 0, W, H);
    const cl = this.add.graphics().setScrollFactor(0.15).setDepth(-9); cl.fillStyle(0xffffff, 0.7);
    for (let i = 0; i < 10; i++) { const x = i * 170 + 40, y = 30 + (i * 37) % 60; cl.fillEllipse(x, y, 60, 14); cl.fillEllipse(x + 18, y - 6, 34, 14); }
    if (!isBoss) {
      for (let i = 0; i < 9; i++) this.add.image(90 + i * 230, GY - 6, 'ship').setOrigin(0.5, 1).setScrollFactor(0.35).setDepth(-8);
      this.water = this.add.tileSprite(0, GY - 24, W, 26, 'water').setOrigin(0).setScrollFactor(0).setDepth(-7);
    } else {
      const b = this.add.graphics().setDepth(-6);
      const cols = [0x9a4b3a, 0x8a5a44, 0xa0603a, 0x7f4a3a];
      for (let i = 0; i < 4; i++) {
        const x = i * 96 + 4, h = 96 + (i % 2) * 20, y = GY - h;
        b.fillStyle(cols[i]); b.fillRect(x, y, 88, h);
        b.fillStyle(0x3b2a1a); b.fillTriangle(x - 4, y, x + 92, y, x + 44, y - 22);
        b.fillStyle(0xe8dcc0); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) b.fillRect(x + 10 + c * 26, y + 12 + r * 28, 12, 15);
      }
      b.fillStyle(0xf4efe2); b.fillRect(W / 2 - 46, GY - 150, 92, 16);
      txt(this, W / 2, GY - 142, 'CUSTOM HOUSE', 8, '#2b1d14', { stroke: '#f4efe2', strokeThickness: 0 }).setOrigin(0.5).setDepth(-5);
    }
  }
  drawDecor() {
    for (const d of this.sim.decor) {
      if (d.k === 'block') {
        const { x, top, w, h, look } = d, g = this.add.graphics().setDepth(3);
        if (look === 'crates') { for (let cx = x; cx < x + w; cx += 16) for (let cy = top; cy < top + h; cy += 16) this.add.image(cx + 8, cy + 8, (cx / 16 + cy / 16) % 4 ? 'crate' : 'teacrate').setDepth(3); }
        else if (look === 'hull') {
          g.fillStyle(0x5e3b20); g.fillRect(x, top, w, h); g.fillStyle(0x7a5230); for (let yy = top + 4; yy < top + h; yy += 7) g.fillRect(x, yy, w, 1);
          g.fillStyle(0xa8743f); g.fillRect(x, top, w, 3); g.fillStyle(0x2b1d14); for (let px = x + 40; px < x + w - 20; px += 90) g.fillCircle(px, top + 15, 3);
        } else if (look === 'brick') {
          g.fillStyle(0x9a4b3a); g.fillRect(x, top, w, h); g.fillStyle(0x7f3a2c); for (let yy = top + 5; yy < top + h; yy += 6) g.fillRect(x, yy, w, 1);
          g.fillStyle(0x3b2a1a); g.fillRect(x - 2, top, w + 4, 4); g.fillStyle(0x2b1d14); for (let wx = x + 12; wx < x + w - 14; wx += 34) g.fillRect(wx, top + 16, 12, 14);
          g.fillStyle(0xffd27f, 0.5); for (let wx = x + 12; wx < x + w - 14; wx += 34) g.fillRect(wx + 2, top + 18, 8, 10);
        }
      } else if (d.k === 'ledge') this.add.tileSprite(d.x, d.top, d.w, 6, d.look).setOrigin(0).setDepth(3);
      else if (d.k === 'stall') {
        const { x, w } = d, g = this.add.graphics().setDepth(2.5), t = GY - 26;
        g.fillStyle(0x3b2a1a); g.fillRect(x + 2, t + 4, 3, GY - t - 4); g.fillRect(x + w - 5, t + 4, 3, GY - t - 4);
        g.fillStyle(0x8a5a34); g.fillRect(x + 4, GY - 12, w - 8, 12); g.fillStyle(0xa8743f); g.fillRect(x + 4, GY - 12, w - 8, 2);
        g.fillStyle(0xb8c4cc); g.fillRect(x + 10, GY - 15, 8, 3); g.fillRect(x + 22, GY - 15, 9, 3); g.fillStyle(0x8fb8d8); g.fillRect(x + 34, GY - 15, 6, 3);
      } else if (d.k === 'posts') { const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a); g.fillRect(d.x + 4, d.top + 6, 3, d.bottom - d.top - 6); g.fillRect(d.x + d.w - 7, d.top + 6, 3, d.bottom - d.top - 6); }
      else if (d.k === 'crane') {
        const { x, top } = d, g = this.add.graphics().setDepth(1.5);
        g.fillStyle(0x5e3b20); g.fillRect(x + 22, top - 4, 4, GY - top + 4); g.fillRect(x - 8, top - 4, 34, 4);
        g.lineStyle(1, 0x5e3b20); g.lineBetween(x + 24, top + 14, x + 8, top);
      } else if (d.k === 'masts') {
        const m = this.add.graphics().setDepth(-1), { x0, deck, nest } = d;
        [x0 + 240, x0 + 540].forEach(mx => {
          m.fillStyle(0x3b2a1a); m.fillRect(mx - 2, 24, 4, deck - 24);
          m.fillStyle(0xe8dcc0, 0.85); m.fillRect(mx - 34, 34, 68, 24); m.fillRect(mx - 30, 64, 60, 18);
          m.fillStyle(0x2e3b5c); m.fillRect(mx + 2, 18, 10, 6);
        });
        m.fillStyle(0x5e3b20); m.fillRect(x0 + 525, nest, 40, 12);
      } else if (d.k === 'balconyPosts') {
        const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a); [[10, GY - 40], [86, GY - 40], [W - 88, GY - 40], [W - 12, GY - 40]].forEach(([x, y]) => g.fillRect(x, y, 3, 40));
      } else if (d.k === 'desk') {
        const look = this.deskLook = this.add.container(d.x, d.y).setDepth(9);
        const dg = this.add.graphics(); dg.fillStyle(0x5e3b20); dg.fillRect(-31, -9, 62, 18); dg.fillStyle(0x8a5a34); dg.fillRect(-33, -11, 66, 4); dg.fillStyle(0xf4efe2); dg.fillRect(-20, -15, 12, 4); dg.fillRect(8, -16, 10, 5); dg.fillStyle(0xc0392b); dg.fillRect(12, -15, 3, 3);
        look.add(dg);
      } else if (d.k === 'sign') {
        const L = d.x, sign = this.add.graphics().setDepth(1); sign.fillStyle(0x5e3b20); sign.fillRect(L - 50, GY - 34, 3, 34);
        sign.fillStyle(0xe8dcc0); sign.fillTriangle(L - 66, GY - 40, L - 18, GY - 40, L - 10, GY - 33); sign.fillRect(L - 66, GY - 40, 48, 14);
        txt(this, L - 42, GY - 33, 'TOWN SQ.', 7, '#2b1d14', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0.5).setDepth(1);
      }
    }
  }

  // ---- drawing the moving things ----
  // Each sim entity (by id) gets a view: created when it appears, destroyed when it's gone.
  view(id, make) { let v = this.views.get(id); if (!v) { v = make(); v.rx = 0; this.views.set(id, v); } this.seen.add(id); return v; }
  tintOf(id, base) {
    const f = this.flashes.get(id);
    if (f && f.until > this.time.now) return f;
    if (f) this.flashes.delete(id);
    return base ? { color: base, fill: false } : null;
  }
  applyTint(img, t) { if (!t) img.clearTint(); else if (t.fill) img.setTintFill(t.color); else img.setTint(t.color); }
  draw(a) {
    const sim = this.sim, cam = this.cameras.main, L = (o, k = 'x') => o['p' + k] + (o[k] - o['p' + k]) * a;
    const vt = sim.time - DT + a * DT, now = this.time.now; // vt: the simulation clock at the moment being drawn
    cam.scrollX = sim.pcamX + (sim.camX - sim.pcamX) * a;
    if (this.water) this.water.tilePositionX = cam.scrollX * 0.6 + now * 0.01;
    this.seen = new Set();
    const g = this.fx; g.clear();
    const multi = sim.players.length > 1;
    for (const p of sim.players) {
      const v = this.view(p.id, () => ({
        img: this.add.image(p.x, p.y, p.trade).setDepth(10),
        tool: this.add.image(p.x, p.y, p.trade === 'blacksmith' ? 'hammer' : 'cane').setOrigin(0.5, 1).setDepth(11),
        tag: multi ? txt(this, p.x, 0, 'P' + (p.idx + 1), 7, TAG_COLORS[p.idx]).setOrigin(0.5, 1).setDepth(12) : null,
      }));
      const x = L(p), y = L(p, 'y'), img = v.img;
      img.setPosition(x, y).setFlipX(p.face < 0).setAngle(p.downed ? -90 * p.face : 0);
      img.setAlpha(p.invuln > 0 && !p.downed && Math.floor(p.invuln * 20) % 2 ? 0.4 : 1);
      this.applyTint(img, this.tintOf(p.id));
      if (v.tag) v.tag.setPosition(x, y - 10);
      const ang = p.swingT > 0 ? -70 + 190 * (1 - p.swingT / 0.16) : (p.trade === 'blacksmith' ? 30 : 15);
      v.tool.setPosition(x + p.face * 5, y + 3).setAngle(ang * p.face).setVisible(!p.downed).setAlpha(img.alpha);
    }
    for (const e of sim.enemies) this.drawEnemy(e, L, vt);
    for (const s of sim.pShots) {
      const v = this.view(s.id, () => ({ img: this.add.image(s.x, s.y, s.kind).setDepth(9) }));
      v.img.setPosition(L(s), L(s, 'y')); if (s.spin) v.img.setAngle((vt - s.born) * 720);
    }
    for (const s of sim.eShots) {
      const v = this.view(s.id, () => {
        const img = this.add.image(s.x, s.y, s.kind).setDepth(9);
        if (s.kind === 'ball') img.setRotation(Math.atan2(s.vy, s.vx)); else if (s.vx < 0) img.setFlipX(true);
        return { img };
      });
      const img = v.img; img.setPosition(L(s), L(s, 'y'));
      if (s.spin) img.setAngle((vt - s.born) * 720);
      if (s.kind !== 'wave') img.setScale(1 + 0.12 * Math.sin(now / 60));
      if (s.kind === 'bomb') {
        // Danger marker on the ground: where it will land, then the blast radius while the fuse burns.
        const lx = s.landX !== undefined ? s.landX : s.x, ly = s.landY !== undefined ? s.landY : GY - 1;
        if (s.landed) {
          img.setAlpha(Math.floor(s.fuse * (s.fuse < 0.4 ? 24 : 10)) % 2 ? 0.5 : 1);
          g.fillStyle(0xc0392b, 0.25); g.fillEllipse(lx, ly, BOMB_R * 2, 8); g.lineStyle(2, 0xc0392b, 0.6 + 0.4 * (1 - s.fuse)); g.strokeEllipse(lx, ly, BOMB_R * 2, 8);
        } else { g.fillStyle(0xc0392b, 0.18); g.fillEllipse(lx, ly, BOMB_R * 2, 8); g.fillStyle(0x2b1d14, 0.4); g.fillEllipse(lx, ly, 14, 4); g.lineStyle(2, 0xc0392b, 0.8); g.strokeEllipse(lx, ly, BOMB_R * 2, 8); }
      }
    }
    for (const pk of sim.pickups) this.drawPickup(pk, L, now);
    for (const l of sim.lanterns) this.drawLantern(l, g, now);
    for (const c of sim.mcrates) this.drawCrate(c);
    for (const h of sim.hangers) this.drawHanger(h, g, vt);
    if (sim.militia) { const m = sim.militia, v = this.view(m.id, () => ({ img: this.add.image(m.x, m.y, 'militia').setDepth(9) })); v.img.setPosition(L(m), L(m, 'y')).setFlipX(m.face < 0); }
    for (const [id, v] of this.views) if (!this.seen.has(id) && !v.keep) { this.destroyView(v); this.views.delete(id); }
    if (sim.puddles) for (const p of sim.puddles) { g.fillStyle(0xc0392b, Math.min(0.55, p.t / 2)); g.fillEllipse(p.x, GY - 1, 52, 7); }
    // A red arrow at the left edge when a Light Bob is sneaking up from behind.
    if (!(Math.floor(now / 180) % 2)) for (const e of sim.enemies) {
      if (e.dead || e.type !== 'lightbob' || e.x > sim.camX + 4) continue;
      const x = cam.scrollX + 3, y = e.y;
      g.fillStyle(0xc0392b, 0.9); g.fillTriangle(x, y, x + 9, y - 6, x + 9, y + 6);
    }
    const boss = sim.boss;
    if (boss && boss.state === 'windup') { g.lineStyle(2, 0xc0392b, 0.8); g.strokeEllipse(boss.landX, GY - 1, 50, 8); }
    this.drawCart();
    this.updateBubbles();
    this.drawHud();
  }
  destroyView(v) { for (const k in v) if (v[k] && v[k].destroy) v[k].destroy(); }
  // Angle and tint come from what the enemy is doing (aiming, reloading, stunned...).
  enemyPose(e, vt) {
    let angle = 0, tint = 0;
    if (!e.aware && e.activity === 'nap') angle = -8;
    if (e.stun > 0) angle = Math.sin(e.stun * 30) * 8;
    else if (e.state === 'recover') angle = Math.sin(e.t * 10) * 4;
    else if (e.state === 'reload') angle = Math.sin(e.t * 14) * 4;
    else if (e.state === 'flee' && e.type === 'tory') angle = Math.sin(vt * 1000 / 60) * 10;
    else if (e.type === 'boss') angle = e.state === 'stuck' ? Math.sin(e.t * 25) * 3 : e.state === 'dazed' ? Math.sin(e.t * 12) * 6 : e.state === 'lean' ? -14 : 0;
    if (e.state === 'cm_ready') tint = 0xfff0b0;
    else if ((e.type === 'lightbob' && e.state === 'ready') || (e.type === 'regular' && e.state === 'aim')) tint = 0xffdddd;
    else if (e.type === 'grenadier' && e.state === 'windup') tint = 0xffe0a0;
    else if (e.type === 'boss') tint = { windup: 0xff9999, chargeup: 0xffbbbb, p1throw: 0xffe0a0 }[e.state] || 0;
    return { angle, tint };
  }
  drawEnemy(e, L, vt) {
    const v = this.view(e.id, () => {
      const o = { img: this.add.image(e.x, e.y, e.type).setDepth(8) };
      if (e.type === 'boss') o.stamp = this.add.image(e.x, e.y, 'stamp').setDepth(9);
      if (e.hasProp && !e.aware) { const a = ACTIVITIES[e.activity]; o.prop = this.add.image(e.x, e.y, a.prop).setDepth(9); }
      return o;
    });
    const img = v.img;
    if (e.killed && !v.dying) { v.dying = true; this.dyingAnim(e, v); }
    if (!v.dying) {
      const x = L(e) + v.rx, y = L(e, 'y'), pose = this.enemyPose(e, vt);
      img.setPosition(x, y).setFlipX(e.face < 0).setAngle(pose.angle);
      this.applyTint(img, this.tintOf(e.id, pose.tint));
      if (v.prop) {
        if (e.aware || e.dead) { v.prop.destroy(); v.prop = null; }
        else {
          const a = ACTIVITIES[e.activity];
          let bob = 0;
          if (e.activity === 'tea') bob = Math.max(0, Math.sin(e.idleT * 1.5)) * -4;
          if (e.activity === 'pigeon') bob = Math.abs(Math.sin(e.idleT * 6)) * -1;
          v.prop.setPosition(x + e.face * a.px, y + a.py + bob).setFlipX(e.face < 0);
        }
      }
      if (v.stamp) {
        const up = e.state === 'windup' || e.state === 'air', down = e.state === 'stuck' || (e.state === 'lean' && e.t < 1.0);
        v.stamp.setPosition(x + e.face * 22, down ? GY - 8 : y + (up ? -34 : 6)).setFlipX(e.face < 0).setAngle(up || down ? 0 : e.face * 10);
      }
      if (e.type === 'boss') {
        if (e.state === 'chargeup' && !v.bang) v.bang = txt(this, x, y - 30, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150);
        if (v.bang) { if (e.state === 'chargeup') v.bang.setPosition(x, y - 26); else { v.bang.destroy(); v.bang = null; } }
      }
    }
    // fading out before removal
    if (e.removeAt && e.type !== 'cannon') { const al = clamp((e.removeAt - vt) / 0.3, 0, 1); img.setAlpha(al); if (v.hat) v.hat.setAlpha(al); }
  }
  dyingAnim(e, v) {
    const img = v.img; img.clearTint();
    if (v.bang) { v.bang.destroy(); v.bang = null; }
    if (e.type === 'cannon') { img.setTint(0x333333); this.tweens.add({ targets: img, angle: 25, alpha: 0, duration: 600 }); return; }
    if (e.type === 'boss') {
      this.tweens.add({ targets: v.stamp, x: e.x + 60, y: GY - 8, angle: 400, duration: 700, ease: 'Quad.Out' });
      this.tweens.add({ targets: img, angle: -e.face * 90, y: GY - 14, duration: 500, ease: 'Bounce.Out' });
      return;
    }
    if (e.d.hat) {
      const h = v.hat = this.add.image(e.x, e.y - 8, e.d.hat).setDepth(9);
      this.tweens.add({ targets: h, x: h.x - e.face * 26, y: h.y - 28, angle: 360, duration: 380, ease: 'Quad.Out', onComplete: () => this.tweens.add({ targets: h, y: GY - 2, angle: 540, duration: 320, ease: 'Quad.In' }) });
    }
    this.tweens.add({ targets: img, angle: -e.face * 90, y: GY - 6, duration: 320, ease: 'Bounce.Out' });
  }
  drawPickup(pk, L, t) {
    const v = this.view(pk.id, () => {
      const o = { img: this.add.image(pk.x, pk.y, 'i_' + pk.key).setDepth(12) };
      if (pk.snack) o.plate = this.add.image(pk.x, pk.y, 'plate').setDepth(11);
      else {
        o.img.setScale(1.25);
        o.beam = this.add.image(pk.x, pk.y, 'lootbeam').setOrigin(0.5, 1).setDepth(10); o.glow = this.add.image(pk.x, pk.y, 'glow').setDepth(11).setScale(1.4);
        o.s1 = this.add.image(pk.x, pk.y, 'sparkle').setDepth(13); o.s2 = this.add.image(pk.x, pk.y, 'sparkle').setDepth(13);
      }
      return o;
    });
    const x = L(pk), y = L(pk, 'y'), bottom = y + pk.fh / 2;
    v.img.setPosition(x, y);
    if (pk.snack) v.plate.setPosition(x, bottom);
    else {
      const a = t / 260;
      v.beam.setPosition(x, bottom).setAlpha(0.7 + Math.sin(t / 200) * 0.3);
      v.glow.setPosition(x, y).setScale(1.4 + Math.sin(t / 150) * 0.2);
      v.s1.setPosition(x + Math.cos(a) * 9, y + Math.sin(a) * 6).setAlpha(0.5 + 0.5 * Math.sin(t / 90));
      v.s2.setPosition(x - Math.cos(a) * 9, y - Math.sin(a) * 6).setAlpha(0.5 + 0.5 * Math.cos(t / 90));
    }
    if (pk.life < 3) { const al = Math.floor(pk.life * 8) % 2 ? 0.3 : 1; for (const k in v) if (v[k] && v[k].setAlpha) v[k].setAlpha(al); }
  }
  drawLantern(l, g, now) {
    const v = this.view(l.id, () => ({ img: this.add.image(l.x, l.y, 'lantern').setDepth(6), stand: this.add.image(l.x, l.base, 'stand').setOrigin(0.5, 1).setDepth(5), keep: true }));
    this.applyTint(v.img, this.tintOf(l.id));
    if (l.broken) {
      if (!v.fell) { v.fell = true; v.img.setTexture('lanternx'); this.tweens.add({ targets: v.img, y: GY - 3, angle: 120, duration: 400, ease: 'Bounce.Out' }); }
      return;
    }
    const owner = this.sim.enemy(l.owner);
    if (this.sim.done || (owner && !owner.aware)) return;
    v.img.setTexture(l.charge > 0.12 && (l.charge > 0.6 || Math.random() < 0.7) ? 'lanternlit' : 'lantern');
    g.fillStyle(0x2b1d14); g.fillRect(l.x - 13, l.y - 14, 26, 4);
    g.fillStyle(l.charge > 0.75 && Math.floor(now / 120) % 2 ? 0xffffff : 0xffb347); g.fillRect(l.x - 12, l.y - 13, 24 * Math.min(1, l.charge), 2);
  }
  drawCrate(c) {
    const v = this.view(c.id, () => ({ img: this.add.image(c.x, c.y, c.key).setDepth(4), keep: true }));
    if (v.gone) return;
    if (c.broken) {
      v.gone = true; const img = v.img; img.clearTint();
      if (c.tea) this.tweens.add({ targets: img, x: c.x + 30, y: c.y - 30, angle: 300, alpha: 0, duration: 600, ease: 'Quad.Out', onComplete: () => img.destroy() });
      else this.tweens.add({ targets: img, alpha: 0, scaleY: 0.3, y: c.y + 6, duration: 250, onComplete: () => img.destroy() });
      return;
    }
    this.applyTint(v.img, this.tintOf(c.id));
  }
  drawHanger(h, g, vt) {
    const v = this.view(h.id, () => ({ rope: this.add.graphics().setDepth(4), crate: this.add.image(h.x, h.crateBottom - 8, 'teacrate').setDepth(4), keep: true }));
    if (!h.cut) {
      const off = Math.sin(vt / 0.6 + h.sway) * 1.5;
      v.rope.clear(); v.rope.lineStyle(2, 0xc9b38a); v.rope.lineBetween(h.x, h.top, h.x + off, h.bottom);
      v.crate.x = h.x + off;
      // drop-zone marker so the chance is readable
      g.fillStyle(0x2b1d14, 0.25); g.fillEllipse(h.x, GY - 1, 22, 4);
      return;
    }
    if (!v.snapped) { v.snapped = true; v.rope.clear(); v.rope.lineStyle(2, 0xc9b38a); v.rope.lineBetween(h.x, h.top, h.x, h.top + 8); }
    if (!h.landed) {
      const k = clamp(h.fallT / h.fallDur, 0, 1), q = k * k, y0 = h.crateBottom - 8;
      v.crate.setPosition(h.cutX + (h.x - h.cutX) * q, y0 + (GY - 8 - y0) * q).setAngle(20 * q);
    } else if (!v.faded) {
      v.faded = true; const c = v.crate; c.setPosition(h.x, GY - 8).setAngle(20);
      this.tweens.add({ targets: c, alpha: 0, scaleY: 0.3, y: GY - 2, duration: 300, onComplete: () => c.destroy() });
    }
  }
  drawCart() {
    const cart = this.sim.cart; if (!cart) return;
    const near = cart.near >= 0;
    this.cartPrompt.setVisible(near).setText(cart.hot ? 'Not while there\'s shooting!' : IS_TOUCH ? 'Tap SHOP' : this.sim.players.length > 1 ? 'E / Enter: Shop' : 'E: Shop');
    showActButton(near && !cart.hot, 'SHOP');
  }
  updateBubbles() {
    const dt = this.game.loop.delta / 1000, cx = this.cameras.main.scrollX;
    this.bubbles = this.bubbles.filter(b => {
      b.life -= dt;
      if (b.life <= 0) { b.t.destroy(); return false; }
      const v = this.views.get(b.id), o = v && v.img && v.img.active ? v.img : null;
      if (o) { const hw = b.t.width / 2 + 2; b.t.setPosition(clamp(o.x, cx + hw, cx + W - hw), o.y - o.height / 2 - 3); }
      return true;
    });
  }

  // ---- HUD: players 1 and 3 on the left, 2 and 4 on the right ----
  hudSlot(i) { return { right: i % 2 === 1, dy: Math.floor(i / 2) * 58 }; }
  makeHud() {
    const ps = this.sim.run.players;
    this.hud = this.add.graphics().setScrollFactor(0).setDepth(290);
    this.hudTxt = ps.map((p, i) => { const s = this.hudSlot(i); return txt(this, s.right ? W - 6 : 6, 4 + s.dy, '', 8).setOrigin(s.right ? 1 : 0, 0).setScrollFactor(0).setDepth(291); });
    this.itemIcons = ps.map(() => []);
    this.throwIcons = ps.map(c => Array.from({ length: TRADES[c.trade].throws }, () => this.add.image(0, 0, TRADES[c.trade].throwKey).setScrollFactor(0).setDepth(291)));
    ps.forEach((p, i) => this.refreshIcons(i));
    this.moneyTxt = txt(this, W / 2, 4, '', 8, '#ffd27f').setOrigin(0.5, 0).setScrollFactor(0).setDepth(291);
    if (this.sim.stage === 'boss') this.bossTxt = txt(this, W / 2, H - 16, 'THE STAMP MAN', 7).setOrigin(0.5, 1).setScrollFactor(0).setDepth(291).setVisible(false);
  }
  refreshIcons(i) {
    this.itemIcons[i].forEach(o => o.destroy()); this.itemIcons[i] = [];
    const items = this.sim.run.players[i].items.slice(-12), s = this.hudSlot(i);
    items.forEach((k, j) => this.itemIcons[i].push(this.add.image(s.right ? W - 10 - j * 10 : 10 + j * 10, 57 + s.dy, 'i_' + k).setScrollFactor(0).setDepth(291)));
  }
  drawHud() {
    const g = this.hud, sim = this.sim; g.clear();
    sim.players.forEach((p, i) => {
      const cfg = p.cfg, s = this.hudSlot(i), right = s.right, x0 = right ? W - 6 : 6, dy = s.dy;
      this.hudTxt[i].setText(`P${i + 1} ${p.t.name.toUpperCase()}${p.downed ? ' - DOWN!' : ''}`);
      for (let h = 0; h < cfg.maxHp; h++) { g.fillStyle(h < cfg.hp ? 0xc0392b : 0x3a2a20); g.fillRect(right ? x0 - 7 - h * 8 : x0 + h * 8, 19 + dy, 6, 6); }
      const bw = 64, bx = right ? x0 - bw : x0, full = cfg.special >= 100;
      g.fillStyle(0x2b1d14); g.fillRect(bx, 28 + dy, bw, 5);
      g.fillStyle(full && Math.floor(this.time.now / 150) % 2 ? 0xffffff : 0xe0b030); g.fillRect(bx, 28 + dy, bw * cfg.special / 100, 5);
      // throw charges: bright = ready, dim with a filling bar = recharging
      for (let k = 0; k < p.t.throws; k++) {
        const ix = right ? x0 - 6 - k * 15 : x0 + 6 + k * 15, ready = k < p.throws, ic = this.throwIcons[i][k];
        g.fillStyle(ready ? 0xf4e2b8 : 0x2b1d14, ready ? 1 : 0.6); g.fillRect(ix - 6, 34 + dy, 12, 12);
        g.lineStyle(1, ready ? 0xffd27f : 0x6a5a4a); g.strokeRect(ix - 6, 34 + dy, 12, 12);
        ic.setPosition(ix, 40 + dy).setScale(1.2).setAlpha(ready ? 1 : 0.2);
        if (!ready && k === p.throws) { g.fillStyle(0xffd27f); g.fillRect(ix - 6, 47 + dy, 12 * p.throwT / (p.t.throwCd * cfg.cd), 2); }
      }
    });
    this.moneyTxt.setText(`$${Math.floor(sim.run.dollars)} Continental`);
    const boss = sim.boss;
    if (boss && !boss.dead) {
      this.bossTxt.setVisible(true).setText(sim.bossPhase ? 'THE STAMP MAN: ' + ['', 'Paperwork', 'Collections', 'Final Notice'][sim.bossPhase] : 'THE STAMP MAN');
      g.fillStyle(0x2b1d14); g.fillRect(W / 2 - 101, H - 13, 202, 8);
      g.fillStyle(0xc0392b); g.fillRect(W / 2 - 100, H - 12, 200 * Math.max(0, boss.hp) / boss.maxHp, 6);
    } else if (this.bossTxt) this.bossTxt.setVisible(false);
    if (IS_TOUCH) {
      const p0 = sim.players[0];
      const b = document.querySelector('#btns [data-a=special]'); if (b) b.classList.toggle('ready', p0.cfg.special >= 100);
      const tb = document.querySelector('#btns [data-a=secondary]'), lbl = 'THROW ' + p0.throws;
      if (tb && tb.textContent !== lbl) tb.textContent = lbl;
    }
  }
}

// ---------- Laws (between levels) ----------
class Upgrade extends Phaser.Scene {
  constructor() { super('Upgrade'); }
  create() {
    fitCam(this); this.chosen = false;
    showTouch(false);
    this.add.rectangle(W / 2, H / 2, W, H, 0x2b1d14);
    crier(this, 'Which law shall we repeal?', 2000);
    const avail = LAWS.filter(l => !RUN.repealed.includes(l.id));
    this.opts = rngShuffle(RUN, avail.slice()).slice(0, 3); // the run's seeded generator
    this.sel = 0; this.cards = [];
    const n = this.opts.length;
    this.opts.forEach((u, i) => {
      const x = W / 2 + (i - (n - 1) / 2) * 124, y = 118;
      const r = this.add.rectangle(x, y, 116, 104, 0xe8dcc0).setStrokeStyle(3, 0x7a5230).setInteractive({ useHandCursor: true });
      r.on('pointerdown', () => this.choose(i)); r.on('pointerover', () => { this.sel = i; this.mark(); });
      const dark = { stroke: '#e8dcc0', strokeThickness: 0 };
      txt(this, x, y - 42, String(u.year), 7, '#7a5230', dark).setOrigin(0.5);
      txt(this, x, y - 26, u.name, 10, '#2b1d14', { ...dark, wordWrap: { width: 106 } }).setOrigin(0.5);
      txt(this, x, y + 12, u.desc, 7, '#5a3a22', { ...dark, wordWrap: { width: 104 } }).setOrigin(0.5);
      txt(this, x, y + 42, IS_TOUCH ? 'tap to repeal' : `[${i + 1}] repeal`, 7, '#7a5230', dark).setOrigin(0.5);
      this.cards.push(r);
    });
    txt(this, W / 2, H - 22, 'A repealed law is gone for good. The others stay in effect.', 7, '#f4efe2').setOrigin(0.5);
    txt(this, W / 2, H - 10, `$${Math.floor(RUN.dollars)} Continental this run`, 7, '#ffd27f').setOrigin(0.5);
    const kb = this.input.keyboard;
    ['ONE', 'TWO', 'THREE'].forEach((k, i) => kb.on('keydown-' + k, () => this.choose(i)));
    ['LEFT', 'A'].forEach(k => kb.on('keydown-' + k, () => { this.sel = (this.sel + n - 1) % n; this.mark(); }));
    ['RIGHT', 'D'].forEach(k => kb.on('keydown-' + k, () => { this.sel = (this.sel + 1) % n; this.mark(); }));
    ['ENTER', 'SPACE', 'J'].forEach(k => kb.on('keydown-' + k, () => this.choose(this.sel)));
    this.prev = { l: true, r: true, a: true };
    this.mark();
  }
  mark() { this.cards.forEach((c, i) => c.setStrokeStyle(3, i === this.sel ? 0xc0392b : 0x7a5230).setScale(i === this.sel ? 1.05 : 1)); }
  update() {
    const gp = this.input.gamepad, p = gp && (gp.gamepads || []).find(Boolean); if (!p) return;
    const n = this.opts.length, s = { l: p.left || p.leftStick.x < -0.5, r: p.right || p.leftStick.x > 0.5, a: p.A };
    if (s.l && !this.prev.l) { this.sel = (this.sel + n - 1) % n; this.mark(); }
    if (s.r && !this.prev.r) { this.sel = (this.sel + 1) % n; this.mark(); }
    if (s.a && !this.prev.a) this.choose(this.sel);
    this.prev = s;
  }
  choose(i) {
    if (this.chosen || !this.opts[i]) return; this.chosen = true;
    const u = this.opts[i]; u.fn(RUN); RUN.repealed.push(u.id); RUN.picked.push(u.name);
    RUN.players.forEach(p => { if (p.hp <= 0) p.hp = Math.ceil(p.maxHp / 2); p.hp = Math.min(p.maxHp, p.hp + 1); });
    const c = this.cards[i];
    const stamp = txt(this, c.x, c.y, 'REPEALED!', 16, '#c0392b', { stroke: '#e8dcc0', strokeThickness: 2 }).setOrigin(0.5).setAngle(-14).setScale(2).setAlpha(0);
    this.tweens.add({ targets: stamp, scale: 1, alpha: 1, duration: 180, ease: 'Back.Out' });
    this.cameras.main.shake(120, 0.006);
    this.time.delayedCall(900, () => this.scene.start('Game', { stage: 'boss' }));
  }
}

// ---------- Peddler's cart (a "stop": the action pauses for a quick choice) ----------
class Shop extends Phaser.Scene {
  constructor() { super('Shop'); }
  init(d) { this.who = d.who || 0; }
  create() {
    fitCam(this); this.closing = false;
    const G = this.G = this.scene.get('Game'), cart = G.sim.cart;
    this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6);
    this.add.rectangle(W / 2, H / 2 + 4, W - 24, H - 40, 0x2b1d14).setStrokeStyle(2, 0x7a5230);
    txt(this, W / 2, 34, "THE PEDDLER'S CART", 13, '#ffd27f').setOrigin(0.5);
    txt(this, W / 2, 50, '"' + PEDDLER_LINES[cart.line] + '"', 8, '#f4efe2').setOrigin(0.5);
    this.wallet = txt(this, W / 2, 64, '', 8, '#ffd27f').setOrigin(0.5);
    this.cards = []; this.sel = 0;
    cart.stock.forEach((st, i) => {
      const o = SHOP[st.i], x = W / 2 + (i - 1) * 118, y = 122;
      const r = this.add.rectangle(x, y, 110, 86, 0xe8dcc0).setStrokeStyle(3, 0x7a5230).setInteractive({ useHandCursor: true });
      r.on('pointerdown', () => this.buy(i)); r.on('pointerover', () => { this.sel = i; this.mark(); });
      const dark = { stroke: '#e8dcc0', strokeThickness: 0 };
      const name = txt(this, x, y - 28, o.name, 10, '#2b1d14', dark).setOrigin(0.5);
      const desc = txt(this, x, y + 2, o.desc, 7, '#5a3a22', { ...dark, wordWrap: { width: 98 } }).setOrigin(0.5);
      const price = txt(this, x, y + 30, `$${o.price}`, 9, '#7a5230', dark).setOrigin(0.5);
      this.cards.push({ r, name, desc, price });
    });
    const leave = txt(this, W / 2, H - 30, IS_TOUCH ? '[ tap here to leave ]' : '[ E / Esc: leave ]   [1-3: buy]', 8, '#f4efe2').setOrigin(0.5).setInteractive({ useHandCursor: true });
    leave.on('pointerdown', () => this.close());
    const kb = this.input.keyboard;
    ['ONE', 'TWO', 'THREE'].forEach((k, i) => kb.on('keydown-' + k, () => this.buy(i)));
    ['LEFT', 'A'].forEach(k => kb.on('keydown-' + k, () => { this.sel = (this.sel + 2) % 3; this.mark(); }));
    ['RIGHT', 'D'].forEach(k => kb.on('keydown-' + k, () => { this.sel = (this.sel + 1) % 3; this.mark(); }));
    ['J', 'SPACE'].forEach(k => kb.on('keydown-' + k, () => this.buy(this.sel)));
    ['E', 'ESC', 'ENTER'].forEach(k => kb.on('keydown-' + k, () => { if (this.time.now - this.opened > 250) this.close(); }));
    this.opened = this.time.now;
    this.prev = { l: true, r: true, a: true, b: true };
    this.refresh(); this.mark();
  }
  refresh() {
    this.wallet.setText(`Your wallet: $${Math.floor(RUN.dollars)} Continental`);
    this.G.sim.cart.stock.forEach((st, i) => {
      const o = SHOP[st.i], c = this.cards[i], poor = !st.sold && RUN.dollars < o.price;
      c.r.setFillStyle(st.sold ? 0x9a8a70 : 0xe8dcc0);
      c.price.setText(st.sold ? 'SOLD' : poor ? `$${o.price} (can't afford)` : `$${o.price}`).setColor(poor ? '#c0392b' : '#7a5230');
    });
  }
  mark() { this.cards.forEach((c, i) => c.r.setStrokeStyle(3, i === this.sel ? 0xc0392b : 0x7a5230)); }
  buy(i) {
    // Purchases go through the simulation (it owns the money, the stock and the random item).
    const res = this.G.sim.shopBuy(this.who, i);
    if (res.poor) { this.cameras.main.shake(80, 0.004); return; }
    if (!res.ok) return;
    if (res.key) { this.cards[i].name.setText(ITEMS[res.key].name); this.cards[i].desc.setText(ITEMS[res.key].desc); }
    this.G.handleEvents(this.G.sim.drainEvents());
    this.refresh();
  }
  update() {
    const gp = this.input.gamepad, p = gp && (gp.gamepads || []).find(Boolean); if (!p) return;
    const s = { l: p.left || p.leftStick.x < -0.5, r: p.right || p.leftStick.x > 0.5, a: p.A, b: p.B };
    if (s.l && !this.prev.l) { this.sel = (this.sel + 2) % 3; this.mark(); }
    if (s.r && !this.prev.r) { this.sel = (this.sel + 1) % 3; this.mark(); }
    if (s.a && !this.prev.a) this.buy(this.sel);
    if (s.b && !this.prev.b) this.close();
    this.prev = s;
  }
  close() { if (this.closing) return; this.closing = true; this.scene.resume('Game'); this.scene.stop(); }
}

// ---------- End ----------
class End extends Phaser.Scene {
  constructor() { super('End'); }
  init(d) { this.win = d.win; }
  create() {
    fitCam(this);
    showTouch(false);
    RUN.dollars = Math.floor(RUN.dollars); const total = treasury(RUN.dollars);
    const g = this.add.graphics(); g.fillGradientStyle(0x2b1d14, 0x2b1d14, this.win ? 0x3d6b3a : 0x5a1f1a, this.win ? 0x3d6b3a : 0x5a1f1a, 1); g.fillRect(0, 0, W, H);
    txt(this, W / 2, 46, this.win ? 'HUZZAH!' : 'ALAS!', 28, this.win ? '#ffd27f' : '#c0392b').setOrigin(0.5);
    txt(this, W / 2, 78, this.win ? 'Boston is free... ish.' : 'The Redcoats send their regards (politely).', 10).setOrigin(0.5);
    if (this.win) txt(this, W / 2, 100, 'Story Mode would march on to the Winter Camp.\nComing in a future build!', 8, '#f4efe2').setOrigin(0.5);
    txt(this, W / 2, 132, `Earned this run: $${RUN.dollars} Continental\nTreasury: $${total}`, 9, '#ffd27f').setOrigin(0.5);
    const items = RUN.players.flatMap(p => p.items).map(k => ITEMS[k].name);
    if (RUN.picked.length) txt(this, W / 2, 152, 'Laws repealed: ' + RUN.picked.join(', '), 7, '#f4efe2', { wordWrap: { width: 360 } }).setOrigin(0.5);
    if (items.length) txt(this, W / 2, 166, 'Items: ' + items.join(', '), 7, '#f4efe2', { wordWrap: { width: 360 } }).setOrigin(0.5);
    const again = txt(this, W / 2, 186, IS_TOUCH ? '[ tap to play again ]' : '[ press Enter or click to play again ]', 9, '#f4efe2').setOrigin(0.5);
    this.tweens.add({ targets: again, alpha: 0.4, yoyo: true, repeat: -1, duration: 600 });
    this.time.delayedCall(800, () => {
      this.input.once('pointerdown', () => this.scene.start('Menu'));
      this.input.keyboard.once('keydown-ENTER', () => this.scene.start('Menu'));
      this.input.keyboard.once('keydown-SPACE', () => this.scene.start('Menu'));
    });
  }
}

// ---------- Boot the game ----------
if (IS_TOUCH) { document.body.classList.add('touch'); setupTouch(); }
const startGame = () => { window.game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W * Z, height: H * Z, pixelArt: true, backgroundColor: '#1f1a17',
  input: { gamepad: true, activePointers: 4 },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [Boot, Menu, Game, Upgrade, Shop, End],
}); };
// Wait (briefly) for the pixel font so text renders in it from the first frame.
const fontReady = document.fonts && document.fonts.load ? Promise.all(['Aa1$', '-...·→←↓↑★⤒'].map(t => document.fonts.load('700 16px "Nunito"', t))).catch(() => {}) : Promise.resolve();
Promise.race([fontReady, new Promise(r => setTimeout(r, 2500))]).then(startGame);
