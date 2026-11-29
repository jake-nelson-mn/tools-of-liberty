'use strict';
// ===== Tools of Liberty: first playable build =====
// The game logic runs on a 480x270 grid (scales cleanly to 1080p and 4K); it's rendered at 3x so text and sprites stay crisp.
// Art spec: characters are 32px tall on a 16px tile grid (see the Art Bible).
const Z = 3, FONT = '"Nunito","Trebuchet MS",Arial,sans-serif';
function fitCam(sc) { sc.cameras.main.setZoom(Z).setOrigin(0, 0); }
const W = 480, H = 270, T = 16, GY = 240, GRAV = 1600;
// Jumps: a single jump clears ~3 tiles (48px), a double jump ~5 tiles (80px).
// Sizes are 2x the old 16px-character build; speeds and distances scale with them.
const CAM_TOP = -220; // how far above the screen the camera may climb (rigging, rooftops)
const BOUNCE_V = 600; // bouncy awnings: ~112px (7 tiles) of lift, plus your double jump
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

class Controls {
  constructor(sc, idx, n) {
    this.sc = sc; this.idx = idx; this.n = n; this.prev = {};
    const K = Phaser.Input.Keyboard.KeyCodes, kb = sc.input.keyboard;
    let map;
    if (n === 1) map = { left: [K.A, K.LEFT], right: [K.D, K.RIGHT], up: [K.W, K.UP, K.SPACE], down: [K.S, K.DOWN], attack: [K.J, K.Z], sec: [K.K, K.X], spec: [K.L, K.C], act: [K.E, K.ENTER] };
    else if (idx === 0) map = { left: [K.A], right: [K.D], up: [K.W, K.SPACE], down: [K.S], attack: [K.J], sec: [K.K], spec: [K.L], act: [K.E] };
    else map = { left: [K.LEFT], right: [K.RIGHT], up: [K.UP], down: [K.DOWN], attack: [K.COMMA, K.NUMPAD_ONE], sec: [K.PERIOD, K.NUMPAD_TWO], spec: [K.FORWARD_SLASH, K.NUMPAD_THREE], act: [K.ENTER] };
    this.keys = {}; for (const a in map) this.keys[a] = map[a].map(c => kb.addKey(c));
  }
  pad() {
    const gp = this.sc.input.gamepad; if (!gp) return null;
    const pads = (gp.gamepads || []).filter(Boolean);
    const want = this.n === 1 ? 0 : (this.idx === 1 ? 0 : 1);
    return pads[want] || null;
  }
  read() {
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
    const pr = this.prev, JD = Phaser.Input.Keyboard.JustDown;
    // JustDown catches quick taps that start and end between two frames.
    const tapped = a => this.keys[a].map(k => JD(k)).some(Boolean);
    const o = {
      left: h.left, right: h.right, down: h.down, attack: h.attack,
      jumpP: tapped('up') || (h.up && !pr.up), attackP: tapped('attack') || (h.attack && !pr.attack),
      secP: tapped('sec') || (h.sec && !pr.sec), specP: tapped('spec') || (h.spec && !pr.spec), abilityP: tapped('down') || (h.down && !pr.down),
      actP: tapped('act') || (h.act && !pr.act),
    };
    if (touch) {
      const P = TOUCH.pulses, take = n => { const v = P[n]; P[n] = 0; return v > 0; };
      if (take('ability')) o.abilityP = true;
      if (take('jump')) o.jumpP = true;
      if (take('attack')) { o.attackP = true; o.attack = true; }
      if (take('secondary')) o.secP = true;
      if (take('special')) o.specP = true;
      if (take('interact')) o.actP = true;
    }
    this.prev = h; return o;
  }
}

// ---------- Data ----------
const TRADES = {
  // unnoticed: true would make guards ignore this trade until it attacks (planned for a future Socialite trade).
  // throws / throwCd: weaker throws get more charges, stronger ones fewer (seconds to recharge one charge).
  blacksmith: { name: 'Blacksmith', role: 'Tank', hp: 7, speed: 160, jump: 406, jump2: 334, meter: 4, auto: true, melee: true, throws: 3, throwCd: 3, throwKey: 'shoe', blurb: 'Tank · hot rivets (short range), horseshoes, anvil drop', move: 'Iron Drop (down while jumping)' },
  merchant: { name: 'Merchant', role: 'Ranged', hp: 4, speed: 196, jump: 414, jump2: 340, meter: 3, auto: true, knock: true, throws: 2, throwCd: 4.5, throwKey: 'purse', blurb: 'Ranged · long-range coins, coin purse, money rain', move: 'Backstep dash (down)' },
};
const TRADE_KEYS = Object.keys(TRADES);
const BOMB_GRAV = 840, BOMB_R = 60;
// bw/bh: the physics body, centred at the bottom of the sprite frame (hitboxes are smaller than the art).
const PLAYER_BODY = { bw: 16, bh: 28 };
const EDEF = {
  regular: { hp: 3, bw: 16, bh: 28, speed: 84, cash: 1, chance: 0.07, hat: 'hat', reload: 2.6 },
  grenadier: { hp: 5, bw: 16, bh: 28, speed: 72, cash: 1, chance: 0.3, hat: 'tallhat' },
  tory: { hp: 1, bw: 16, bh: 28, speed: 110, cash: 2, chance: 1, tory: true },
  lightbob: { hp: 2, bw: 16, bh: 26, speed: 216, cash: 1, chance: 0.25, hat: 'cap' },
  taxman: { hp: 2, bw: 16, bh: 26, speed: 140, cash: 1, chance: 1, hat: 'hat' },
  cannon: { hp: 10, bw: 36, bh: 20, speed: 0, cash: 1, chance: 1, static: true },
  boss: { hp: 110, bw: 44, bh: 56, speed: 100, cash: 10, chance: 1 },
};
// What guards do before they notice you. face: which way they look (-1 = toward the player's side).
const ACTIVITIES = {
  tea: { face: -1, prop: 'i_tea', px: 12, py: -2 },
  polish: { face: -1, prop: null },
  cards: { face: 0, prop: 'cards', px: 22, py: 10 },
  pigeon: { face: 1, prop: 'pigeon', px: 24, py: 12 },
  sentry: { face: -1, prop: null },
  pamphlet: { face: 1, prop: 'pamph', px: 14, py: -6 },
  nap: { face: 1, prop: null, sleepy: true },
};
// VOICE RULE: Redcoats, Tories, townsfolk and bosses talk like the internet (Gen Z / internet slang).
// Laws, the Town Crier and real historical figures stay in formal 18th-century English - the contrast is the joke.
// Snack pickups (not items): food heals, coffee/tea fills the special meter.
const SNACKS = {
  f_cake: { name: 'Johnnycake', hp: 1, label: '+1 HP' },
  f_turkey: { name: 'Turkey Leg', hp: 2, label: '+2 HP' },
  f_coffee: { name: 'Patriot Coffee', special: 40, label: '+40% special' },
  f_tea: { name: 'Confiscated Tea', special: 25, label: '+25% special (yoinked)' },
};
const QUIP_BUDGET = 4; // total Redcoat quips per level (defeat + alarm + reload combined)
const ALARM_QUIPS = ['ayo?? rebels', 'chat is this real', 'nah he\'s armed', 'squad up lads', 'who invited bro'];
const RELOAD_QUIPS = ['brb reloading', 'ramrod where u at', 'powder\'s damp fr', 'one sec bestie', 'hold up hold up'];
const QUIPS = ['wtf', 'lmao ok', 'bruh', 'not like this', 'I\'m deceased', 'skill issue (mine)', 'ok that\'s fair', 'it\'s giving defeat', 'L', 'I was lagging', 'ratio\'d by a townie', 'no bc why'];
const TORY_FLEE = ['I\'m telling the King', 'ok rude', 'my lantern!!', 'this is so cringe'];
const UPGRADES = [
  { name: 'Sharper Tools', desc: '+30% damage. Ye olde whetstone.', fn: p => { p.dmg *= 1.3; } },
  { name: 'Quick Hands', desc: 'Attack 20% faster.', fn: p => { p.rate *= 0.8; } },
  { name: 'Hardened Apron', desc: '+2 max health.', fn: p => { p.maxHp += 2; p.hp += 2; } },
  { name: 'Bellows', desc: 'Special charges 50% faster.', fn: p => { p.meter *= 1.5; } },
  { name: 'Lucky Horseshoe', desc: 'Throws recharge 30% faster.', fn: p => { p.cd *= 0.7; } },
  { name: 'Hearty Stew', desc: 'Fully heal. Mostly turnips.', fn: p => { p.hp = p.maxHp; } },
  { name: 'Spring in Thy Step', desc: 'Run and jump faster.', fn: p => { p.speed *= 1.15; } },
];
// Items: stackable modifiers. A trade's signature items only drop while that trade is in the party,
// until discovered once; after that they're in everyone's pool (and in the Almanac).
const ITEMS = {
  rivets: { name: 'Spare Rivets', desc: '+1 projectile on your basic attack.', trade: 'blacksmith', fn: c => { c.extraShots++; } },
  apron: { name: 'Leather Apron', desc: '25% chance to shrug off a hit.', trade: 'blacksmith', fn: c => { c.block = Math.min(0.6, c.block + 0.25); } },
  coals: { name: 'Hot Coals', desc: 'Your hits set Redcoats on fire.', trade: 'blacksmith', fn: c => { c.burn++; } },
  dice: { name: 'Loaded Dice', desc: '12% chance to deal double damage.', trade: 'merchant', fn: c => { c.crit += 0.12; } },
  tea: { name: 'Cup of Tea', desc: 'Hits sometimes spill scalding tea on nearby foes.', trade: 'merchant', fn: c => { c.tea += 0.15; } },
  ledger: { name: 'Ledger of Debts', desc: 'Heal 1 for every 10 foes defeated. They owed you.', trade: 'merchant', fn: c => { c.ledger++; } },
  wig: { name: 'Powdered Wig', desc: '+1 max health. Confidence is armor.', trade: null, fn: c => { c.maxHp++; c.hp++; } },
  watch: { name: 'Pocket Watch', desc: 'Your special charges 25% faster.', trade: null, fn: c => { c.meter *= 1.25; } },
};
const ITEM_KEYS = Object.keys(ITEMS);
const ALM = new Set();
try { JSON.parse(localStorage.getItem('tol_almanac') || '[]').forEach(k => ALM.add(k)); } catch (e) {}
function discover(k) { if (ALM.has(k)) return false; ALM.add(k); try { localStorage.setItem('tol_almanac', JSON.stringify([...ALM])); } catch (e) {} return true; }
function itemPool() { return ITEM_KEYS.filter(k => !ITEMS[k].trade || ALM.has(k) || RUN.players.some(p => p.trade === ITEMS[k].trade)); }
// British laws to repeal between levels. Repealed laws are gone for the run; the others stay "in effect".
const LAWS = [
  { id: 'quartering', name: 'Quartering Act', year: 1765, desc: 'Evict the Redcoat on your couch. +1 max health for all.', fn: () => RUN.players.forEach(p => { p.maxHp++; p.hp++; }) },
  { id: 'currency', name: 'Currency Act', year: 1764, desc: 'Print your own money! +50% Continental Dollars.', fn: () => { RUN.dollarMul *= 1.5; } },
  { id: 'townshend', name: 'Townshend Acts', year: 1767, desc: 'Untaxed lead. Shots pierce one more foe.', fn: () => RUN.players.forEach(p => { p.pierce++; }) },
  { id: 'sugar', name: 'Sugar Act', year: 1764, desc: 'Sugar rush! Move and attack faster.', fn: () => RUN.players.forEach(p => { p.speed *= 1.12; p.rate *= 0.88; }) },
  { id: 'stamp', name: 'Stamp Act', year: 1765, desc: 'No paperwork. Throws recharge 35% faster.', fn: () => RUN.players.forEach(p => { p.cd *= 0.65; }) },
  { id: 'teaact', name: 'Tea Act', year: 1773, desc: 'Tea everywhere. Foes drop items 50% more often.', fn: () => { RUN.dropMul *= 1.5; } },
  { id: 'mga', name: 'Massachusetts Government Act', year: 1774, desc: 'Town meetings are back! A militiaman joins you.', fn: () => { RUN.companion = true; } },
];
const SHOP = [
  { name: 'Hot Meal', desc: 'Heal 2 for everyone still standing.', price: 2, fn: () => RUN.players.forEach(c => { if (c.hp > 0) c.hp = Math.min(c.maxHp, c.hp + 2); }) },
  { name: 'Pot of Coffee', desc: 'Fills your special meter. Patriotic AND caffeinated.', price: 2, fn: () => RUN.players.forEach(c => { c.special = 100; }) },
  { name: 'Mystery Parcel', desc: 'A random item. No refunds.', price: 5, item: true },
];
const PEDDLER_LINES = ['Continental Dollars? Ugh. Fine.', 'Finest wares this side of the harbor!', 'No Redcoats in the shop, please.', 'Everything must go! Mostly the tea.'];
let RUN = null;
function newRun(trades) {
  RUN = {
    dollars: 0, picked: [], repealed: [], dollarMul: 1, dropMul: 1, companion: false,
    players: trades.map(t => ({ trade: t, maxHp: TRADES[t].hp, hp: TRADES[t].hp, dmg: 1, rate: 1, cd: 1, meter: 1, speed: 1, special: 0,
      items: [], extraShots: 0, block: 0, burn: 0, crit: 0, tea: 0, ledger: 0, pierce: 0 })),
  };
}
function treasury(add) {
  try { let t = +localStorage.getItem('tol_treasury') || 0; if (add) { t += add; localStorage.setItem('tol_treasury', t); } return t; } catch (e) { return 0; }
}

// ---------- Pixel art ----------
const PAL = { k: 0x2b1d14, s: 0xe8b088, h: 0x5a3a22, a: 0x6b4a2e, w: 0xe8dcc0, d: 0x666a70, l: 0xa8aab0, G: 0x3d6b3a, r: 0xc0392b, W: 0xf4efe2, b: 0x1f1a17, y: 0xe0b030, n: 0x2e3b5c, B: 0x7a5230, o: 0xffb347, p: 0x6a4a7a, e: 0xd9c7a0 };
const ART = {
  blacksmith: ['....hhhh....', '...hhhhhh...', '...ssssss...', '...sbssbs...', '...ssssss...', '....hhhh....', '..wwaaaaww..', '.swwaaaawws.', '.swwaaaawws.', '.s.waaaaw.s.', '...aaaaaa...', '...aaaaaa...', '...BBBBBB...', '...nn..nn...', '...nn..nn...', '..kkk..kkk..'],
  merchant: ['..bbbbbbbb..', '.bbbbbbbbbb.', '...ssssss...', '...sbssbs...', '...ssssss...', '....WWWW....', '..GGWWWWGG..', '.GGGWyyWGGG.', '.sGGGyyGGGs.', '..GGGGGGGG..', '..GGGyyGGG..', '..GGGGGGGG..', '...nn..nn...', '...WW..WW...', '...WW..WW...', '..bbb..bbb..'],
  regular: ['..bbbbbbbb......', '.bbbbbbbbbb.....', '...ssssss.......', '...sbssbs.......', '...ssssss.......', '..rrWrrWrr......', '.rrrrWWrrrrBBddd', '.srrrWWrrrs.....', '..rrWrrWrr......', '..rrrrrrrr......', '...WWWWWW.......', '...WW..WW.......', '...WW..WW.......', '...bb..bb.......', '..bbb..bbb......'],
  grenadier: ['....bbbb....', '...bbbbbb...', '...bbyybb...', '...bbyybb...', '...bbbbbb...', '...bbyybb...', '...bbbbbb...', '..bbbbbbbb..', '...ssssss...', '...sbssbs...', '...ssssss...', '..rrWrrWrr..', '.rrrrWWrrrr.', '.srrrWWrrrs.', '..rrrrrrrr..', '..rryyyyrr..', '...WWWWWW...', '...WW..WW...', '...WW..WW...', '...bb..bb...', '..bbb..bbb..'],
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
// Placeholder art is drawn on small grids and upscaled with Scale2x/Scale3x (smooths diagonals, keeps the silhouette),
// then edge pixels are shaded darker so characters read against the background.
function pixGrid(rows) { const w = Math.max(...rows.map(r => r.length)); return rows.map(r => Array.from({ length: w }, (_, x) => (PAL[r[x]] === undefined ? null : PAL[r[x]]))); }
function scale2x(g) {
  const h = g.length, w = g[0].length, at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : g[y][x]);
  const o = Array.from({ length: h * 2 }, () => new Array(w * 2).fill(null));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = g[y][x], A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    o[y * 2][x * 2] = C === A && C !== D && A !== B ? A : P;
    o[y * 2][x * 2 + 1] = A === B && A !== C && B !== D ? B : P;
    o[y * 2 + 1][x * 2] = D === C && D !== B && C !== A ? C : P;
    o[y * 2 + 1][x * 2 + 1] = B === D && B !== A && D !== C ? D : P;
  }
  return o;
}
function scale3x(g) {
  const h = g.length, w = g[0].length, at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : g[y][x]);
  const o = Array.from({ length: h * 3 }, () => new Array(w * 3).fill(null));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const A = at(x - 1, y - 1), B = at(x, y - 1), C = at(x + 1, y - 1), D = at(x - 1, y), E = g[y][x], F = at(x + 1, y), G = at(x - 1, y + 1), Hh = at(x, y + 1), I = at(x + 1, y + 1);
    const e = [E, E, E, E, E, E, E, E, E];
    if (B !== Hh && D !== F) {
      e[0] = D === B ? D : E; e[1] = (D === B && E !== C) || (B === F && E !== A) ? B : E; e[2] = B === F ? F : E;
      e[3] = (D === B && E !== G) || (D === Hh && E !== A) ? D : E; e[5] = (B === F && E !== I) || (Hh === F && E !== C) ? F : E;
      e[6] = D === Hh ? D : E; e[7] = (D === Hh && E !== I) || (Hh === F && E !== G) ? Hh : E; e[8] = Hh === F ? F : E;
    }
    for (let k = 0; k < 9; k++) o[y * 3 + Math.floor(k / 3)][x * 3 + (k % 3)] = e[k];
  }
  return o;
}
function shade(c, f) { return (Math.round(((c >> 16) & 255) * f) << 16) | (Math.round(((c >> 8) & 255) * f) << 8) | Math.round((c & 255) * f); }
function upscale(rows, k) {
  let g = pixGrid(rows);
  if (k === 2) g = scale2x(g); else if (k === 3) g = scale3x(g); else if (k === 4) g = scale2x(scale2x(g));
  const h = g.length, w = g[0].length;
  // rim: pixels next to transparency get a darker shade
  return g.map((r, y) => r.map((c, x) => {
    if (c === null) return null;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const yy = y + dy, xx = x + dx; return yy < 0 || xx < 0 || yy >= h || xx >= w || g[yy][xx] === null; });
    return edge && c !== PAL.k && c !== PAL.b ? shade(c, 0.72) : c;
  }));
}
function drawGrid(sc, key, g, fw, fh, left, top) {
  const gr = sc.make.graphics({ x: 0, y: 0 }, false);
  g.forEach((r, y) => r.forEach((c, x) => { if (c === null) return; gr.fillStyle(c); gr.fillRect(left + x, top + y, 1, 1); }));
  gr.generateTexture(key, fw, fh); gr.destroy();
}
function makeTex(sc, key, rows, k = 2) { const g = upscale(rows, k); drawGrid(sc, key, g, g[0].length, g.length, 0, 0); }
// Characters sit in a fixed frame (Art Bible sizes), feet on the bottom edge, body centred horizontally.
// cc = the column (on the small grid) the character's body is centred on; extra width (a musket) hangs off to one side.
function makeChar(sc, key, rows, fw, fh, cc, k = 2) {
  const g = upscale(rows, k);
  drawGrid(sc, key, g, fw, fh, Math.round(fw / 2 - cc * k), fh - g.length);
}
// Procedural textures are written in the old 1x units and drawn at k x through this adapter.
const SCALED_ARGS = { fillRect: 4, fillCircle: 3, fillEllipse: 4, fillTriangle: 6, fillRoundedRect: 5, strokeRect: 4, strokeEllipse: 4, lineBetween: 4, lineStyle: 1 };
function gtex(sc, key, w, h, fn, k = 2) {
  const g = sc.make.graphics({ x: 0, y: 0 }, false);
  const sg = k === 1 ? g : new Proxy(g, { get(t, prop) {
    const f = t[prop]; if (typeof f !== 'function') return f;
    const n = SCALED_ARGS[prop];
    return (...a) => f.apply(t, n ? a.map((v, i) => (i < n ? v * k : v)) : a);
  } });
  fn(sg); g.generateTexture(key, w * k, h * k); g.destroy();
}
// Sprite origin = the centre of its physics body, so sprite.y is the middle of the character (feet at y + bh/2).
function setupBody(sp, bw, bh) {
  const fw = sp.frame.width, fh = sp.frame.height;
  sp.setOrigin(0.5, (fh - bh / 2) / fh);
  sp.body.setSize(bw, bh, false); sp.body.setOffset((fw - bw) / 2, fh - bh);
}
// Hit tests use physics bodies, never the (much larger) art frames.
function bodyRect(o) { const b = o.body; return b ? new Phaser.Geom.Rectangle(b.x, b.y, b.width, b.height) : o.getBounds(); }
function txt(sc, x, y, s, size = 10, color = '#f4efe2', extra = {}) {
  // Sizes are given in the old 384-wide units and scaled with the screen (x1.25), so phone legibility is unchanged.
  // Small sizes get a bigger bump: they need to stay legible on a phone.
  const px = Math.round((size <= 8 ? size + 2 : size + 1) * 1.25);
  return sc.add.text(x, y, s, Object.assign({ fontFamily: FONT, fontStyle: 'bold', fontSize: px + 'px', color, stroke: '#2b1d14', strokeThickness: 4, resolution: 3, align: 'center' }, extra));
}
function crier(sc, msg, dur = 2200) {
  const c = sc.add.container(W / 2, -38).setScrollFactor(0).setDepth(300);
  const t = sc.add.text(0, 0, 'HEAR YE! ' + msg, { fontFamily: FONT, fontStyle: 'bold', fontSize: '15px', color: '#2b1d14', resolution: 3, align: 'center', wordWrap: { width: 425 } }).setOrigin(0.5);
  const bg = sc.add.rectangle(0, 0, t.width + 30, t.height + 12, 0xe8dcc0).setStrokeStyle(2, 0x7a5230);
  const rl = sc.add.rectangle(-bg.width / 2, 0, 8, bg.height + 8, 0xb08a5a), rr = sc.add.rectangle(bg.width / 2, 0, 8, bg.height + 8, 0xb08a5a);
  c.add([bg, rl, rr, t]);
  sc.tweens.add({ targets: c, y: 50, duration: 320, ease: 'Back.Out', yoyo: true, hold: dur });
  sc.time.delayedCall(dur + 900, () => c.destroy());
}

// ---------- Boot ----------
class Boot extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    // Character frames per the Art Bible: players/Regulars 48x48, Grenadier 48x64 (tall hat), Stamp Man 96x96.
    const CHARS = { blacksmith: [48, 48, 6], merchant: [48, 48, 6], regular: [48, 48, 6], grenadier: [48, 64, 6], tory: [48, 48, 6], lightbob: [48, 48, 5.5],
      taxman: [48, 48, 6], militia: [48, 48, 6], peddler: [48, 48, 6], boss: [96, 96, 10, 3] };
    for (const [k, rows] of Object.entries(ART)) {
      const c = CHARS[k];
      if (c) makeChar(this, k, rows, c[0], c[1], c[2], c[3] || 2); else makeTex(this, k, rows, k === 'stamp' ? 3 : 2);
    }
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
    gtex(this, 'plank', 16, 16, g => { g.fillStyle(0x8a5a34); g.fillRect(0, 0, 16, 16); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x5e3b20); g.fillRect(0, 7, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(4, 0, 1, 7); g.fillRect(12, 8, 1, 7); }, 1);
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
    // ledge tiles: 16 wide (the tile grid), 8 tall
    gtex(this, 'beam', 16, 8, g => { g.fillStyle(0x7a5230); g.fillRect(0, 0, 16, 8); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x4a3018); g.fillRect(0, 7, 16, 1); g.fillRect(15, 2, 1, 5); g.fillStyle(0x2b1d14); g.fillRect(3, 4, 1, 1); g.fillRect(11, 4, 1, 1); }, 1);
    gtex(this, 'awning', 16, 8, g => { g.fillStyle(0xc0392b); g.fillRect(0, 0, 16, 8); g.fillStyle(0xf4efe2); g.fillRect(0, 0, 4, 8); g.fillRect(8, 0, 4, 8); g.fillStyle(0x2b1d14, 0.3); g.fillRect(0, 6, 16, 2); }, 1);
    gtex(this, 'cannon', 22, 14, g => {
      g.fillStyle(0x3b3f45); g.fillRect(0, 3, 17, 6); g.fillRect(15, 2, 4, 8); g.fillStyle(0x6a6f78); g.fillRect(1, 4, 14, 1);
      g.fillStyle(0x7a5230); g.fillRect(6, 8, 12, 3); g.fillStyle(0x2b1d14); g.fillCircle(8, 11, 3); g.fillCircle(16, 11, 3); g.fillStyle(0xa8743f); g.fillCircle(8, 11, 1); g.fillCircle(16, 11, 1);
    });
    gtex(this, 'cball', 14, 14, g => { g.fillStyle(0xff3b1f, 0.3); g.fillCircle(7, 7, 7); g.fillStyle(0x1f1a17); g.fillCircle(7, 7, 4.5); g.fillStyle(0xff8c3a); g.fillCircle(5.5, 5.5, 1.5); });
    gtex(this, 'pigeon', 7, 5, g => { g.fillStyle(0x8a8f98); g.fillEllipse(3.5, 3, 6, 4); g.fillStyle(0x6a6f78); g.fillCircle(6, 1.5, 1.5); g.fillStyle(0xe0b030); g.fillRect(7, 1, 1, 1); });
    gtex(this, 'cards', 8, 4, g => { g.fillStyle(0xf4efe2); g.fillRect(0, 0, 3, 4); g.fillRect(5, 0, 3, 4); g.fillStyle(0xc0392b); g.fillRect(1, 1, 1, 2); g.fillRect(6, 1, 1, 2); });
    gtex(this, 'pamph', 6, 7, g => { g.fillStyle(0xe8dcc0); g.fillRect(0, 0, 6, 7); g.fillStyle(0x7a5230); g.fillRect(1, 1, 4, 1); g.fillRect(1, 3, 4, 1); g.fillRect(1, 5, 3, 1); });
    gtex(this, 'crateledge', 16, 8, g => { g.fillStyle(0x8a5a34); g.fillRect(0, 0, 16, 8); g.fillStyle(0xa8743f); g.fillRect(0, 0, 16, 2); g.fillStyle(0x5e3b20); g.fillRect(0, 7, 16, 1); g.fillRect(0, 2, 1, 5); g.fillRect(8, 2, 1, 5); }, 1);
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
    this.add.tileSprite(0, H - 30, W, 30, 'plank').setOrigin(0);
    // the two starting trades stand on the dock
    this.add.image(W * 0.1, H - 30, 'blacksmith').setOrigin(0.5, 1);
    this.add.image(W * 0.9, H - 30, 'merchant').setOrigin(0.5, 1).setFlipX(true);
    txt(this, W / 2, 28, 'TOOLS OF LIBERTY', 26, '#c0392b').setOrigin(0.5);
    txt(this, W / 2, 53, 'A Revolutionary Roguelike  ·  v0.7: bigger, chunkier, taller', 8).setOrigin(0.5);
    const btn = (y, fn) => txt(this, W / 2, y, '', 11, '#ffd27f').setOrigin(0.5).setInteractive({ useHandCursor: true }).on('pointerdown', fn);
    this.bPlayers = btn(75, () => { this.np = this.np === 1 ? 2 : 1; this.refresh(); });
    this.bP1 = btn(98, () => this.cycle(0));
    this.dP1 = txt(this, W / 2, 114, '', 7).setOrigin(0.5);
    this.bP2 = btn(132, () => this.cycle(1));
    this.dP2 = txt(this, W / 2, 149, '', 7).setOrigin(0.5);
    this.bStart = txt(this, W / 2, 178, '[ MARCH! ]', 14, '#f4efe2').setOrigin(0.5).setInteractive({ useHandCursor: true }).on('pointerdown', () => this.start());
    this.tweens.add({ targets: this.bStart, scale: 1.08, yoyo: true, repeat: -1, duration: 500 });
    this.help = txt(this, W / 2, 212, '', 7, '#f4efe2', { wordWrap: { width: 370 } }).setOrigin(0.5);
    txt(this, W / 2, H - 12, `Treasury: $${treasury()} Continental (worth almost nothing)   ·   Almanac: ${ALM.size}/${ITEM_KEYS.length} items found`, 7, '#ffd27f').setOrigin(0.5);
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

// ---------- Player ----------
class Player {
  constructor(sc, idx, cfg, x) {
    this.s = sc; this.idx = idx; this.cfg = cfg; this.t = TRADES[cfg.trade];
    if (cfg.hp <= 0) cfg.hp = Math.ceil(cfg.maxHp / 2);
    const sp = this.spr = sc.playerGroup.create(x, GY - 20, cfg.trade);
    sp.owner = this; sp.setDepth(10); setupBody(sp, PLAYER_BODY.bw, PLAYER_BODY.bh); sp.body.setMaxVelocityY(1320);
    this.groundY = GY;
    this.throws = this.t.throws; this.throwT = 0; this.dropT = 0; this.pendingDash = 0;
    this.face = 1; this.cdMain = 0; this.cdSec = 0; this.cdDash = 0; this.dashT = 0; this.swingT = 0; this.invuln = 1;
    this.dropping = false; this.downed = false; this.revive = 0; this.helpT = 0; this.jumps = 0; this.dj = false;
    this.ctrl = new Controls(sc, idx, RUN.players.length);
    this.tool = sc.add.image(x, GY, cfg.trade === 'blacksmith' ? 'hammer' : 'cane').setOrigin(0.5, 1).setDepth(11);
    if (RUN.players.length > 1) this.tag = txt(sc, x, 0, 'P' + (idx + 1), 7, idx ? '#7fb7ff' : '#ffd27f').setOrigin(0.5, 1).setDepth(12);
  }
  get x() { return this.spr.x; }
  update(dt) {
    const sp = this.spr, b = sp.body, t = this.t, cfg = this.cfg, c = this.ctrl.read();
    this.invuln = Math.max(0, this.invuln - dt);
    sp.setAlpha(this.invuln > 0 && !this.downed && Math.floor(this.invuln * 20) % 2 ? 0.4 : 1);
    if (this.tag) this.tag.setPosition(sp.x, sp.body.top - 8);
    if (this.downed) {
      b.setVelocityX(0); this.helpT -= dt;
      if (this.helpT <= 0) { this.s.say(sp, 'Help!', 0.8); this.helpT = 2.2; }
      this.updateTool(); return;
    }
    const onG = b.blocked.down || b.touching.down;
    const mx = (c.right ? 1 : 0) - (c.left ? 1 : 0);
    if (mx && this.swingT <= 0 && this.dashT <= 0) this.face = mx;
    this.cdMain -= dt; this.cdSec -= dt; this.cdDash -= dt;
    if (this.throws < this.t.throws) { this.throwT += dt; if (this.throwT >= this.t.throwCd * cfg.cd) { this.throwT = 0; this.throws++; } }
    if (onG && b.velocity.y >= 0) { this.jumps = 0; this.dj = false; this.groundY = b.bottom; }
    const want = mx * t.speed * cfg.speed * (this.swingT > 0 && t.melee ? 0.55 : 1) * (onG && this.s.inkAt(sp.x, sp.y) ? 0.45 : 1);
    this.knockT = (this.knockT || 0) - dt;
    if (this.knockT > 0) { /* shoved: let the push play out */ }
    else if (this.dashT > 0) { this.dashT -= dt; b.setVelocityX(-this.face * 500); }
    else if (this.dropping) b.setVelocityX(0);
    else if (this.dj && !onG) b.setVelocityX(Phaser.Math.Linear(b.velocity.x, want, Math.min(1, dt * 3.5)));
    else b.setVelocityX(want);
    this.dropT -= dt;
    const onLedge = onG && this.s.ledgeUnder(b);
    if (this.pendingDash > 0) { this.pendingDash -= dt; if (this.pendingDash <= 0) this.dash(true); }
    if (c.jumpP && c.down && onLedge) { this.dropT = 0.28; this.pendingDash = 0; b.setVelocityY(113); }
    else if (c.jumpP && !this.dropping) {
      const boost = Math.min(1.06, cfg.speed);
      if (onG) { b.setVelocityY(-t.jump * boost); this.jumps = 1; }
      else if (this.jumps < 2) { b.setVelocityY(-t.jump2 * boost); this.jumps = 2; this.dj = true; this.s.puff(sp.x, sp.y + 16); }
    }
    if (c.abilityP) this.ability(onG);
    this.lastAct = !!c.actP;
    if (this.dropping && onG) { this.dropping = false; this.s.ironDrop(this); }
    sp.setFlipX(this.face < 0);
    if ((t.auto ? c.attack : c.attackP) && this.cdMain <= 0) this.main();
    if (c.secP && this.cdSec <= 0) { if (this.throws > 0) this.secondary(); else this.s.float(sp.x, sp.y - 32, 'No throws left!', '#f4efe2'); }
    if (c.specP && cfg.special >= 100) this.specialMove();
    this.swingT -= dt;
    this.updateTool();
  }
  main() {
    // Metal Slug rule: up close, the basic attack becomes a one-hit melee; otherwise it fires.
    const cfg = this.cfg, sp = this.spr, sc = this.s;
    this.hostile = true; sc.noise(sp.x, 240);
    const target = sc.meleeTarget(this);
    if (target) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; sc.meleeKill(this, target); return; }
    const crate = sc.meleeCrate(this);
    if (crate) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; sc.hitMCrate(crate, 3); return; }
    const pierce = 1 + cfg.pierce;
    if (cfg.trade === 'blacksmith') {
      // Hot rivets: short range, scattered, two at a time.
      this.cdMain = 0.32 * cfg.rate;
      for (let i = 0; i < 2 + cfg.extraShots; i++) sc.shoot(this, 'rivet', sp.x + this.face * 14, sp.y, this.face * Phaser.Math.Between(540, 600), Phaser.Math.Between(-48, 48), { dmg: 1.5 * cfg.dmg, life: 0.56, pierce });
    } else {
      // Coins: long range, accurate.
      this.cdMain = 0.16 * cfg.rate;
      const n = 1 + cfg.extraShots;
      for (let i = 0; i < n; i++) sc.shoot(this, 'coin', sp.x + this.face * 14, sp.y - 2, this.face * 680, (i - (n - 1) / 2) * 56 + Phaser.Math.Between(-10, 10), { dmg: cfg.dmg, life: 0.9, pierce });
    }
  }
  secondary() {
    const cfg = this.cfg, sp = this.spr;
    this.hostile = true; this.s.noise(sp.x, 240);
    if (cfg.trade === 'blacksmith') {
      this.cdSec = 0.25; this.throws--;
      this.s.shoot(this, 'shoe', sp.x + this.face * 12, sp.y - 8, this.face * 460, -320, { dmg: 2 * cfg.dmg, grav: true, bounce: 0.75, pierce: 3, life: 1.8, spin: true });
    } else {
      this.cdSec = 0.25; this.throws--;
      this.s.shoot(this, 'purse', sp.x + this.face * 12, sp.y - 8, this.face * 340, -434, { dmg: cfg.dmg, grav: true, life: 2, burst: true, spin: true });
    }
  }
  specialMove() {
    const cfg = this.cfg, sc = this.s, sp = this.spr, cam = sc.cameras.main; cfg.special = 0;
    this.hostile = true; sc.noise(sp.x, 600);
    const top = cam.scrollY - 40;
    if (cfg.trade === 'blacksmith') {
      sc.say(sp, 'Anvil incoming!', 1);
      const xs = sc.enemies.filter(e => !e.dead && !e.d.tory && sc.inView(e.spr.x, e.spr.y)).slice(0, 4).map(e => e.spr.x);
      for (let i = 1; xs.length < 3; i++) xs.push(Phaser.Math.Clamp(sp.x + this.face * 120 * i, cam.scrollX + 20, cam.scrollX + W - 20));
      xs.forEach((x, i) => sc.time.delayedCall(i * 150, () => sc.shoot(this, 'anvil', x, top, 0, 565, { dmg: 14 * cfg.dmg, grav: true, life: 3, impact: 72 })));
    } else {
      sc.say(sp, 'Make it rain!', 1);
      for (let i = 0; i < 14; i++) sc.time.delayedCall(i * 70, () => sc.shoot(this, 'bag', cam.scrollX + 40 + Math.random() * (W - 80), top + 20, 0, 283, { dmg: 5 * cfg.dmg, grav: true, life: 3, impact: 48 }));
    }
  }
  ability(onG) {
    if (this.cfg.trade === 'blacksmith') {
      if (!onG && !this.dropping) { this.dropping = true; this.spr.body.setVelocityY(1225); this.invuln = Math.max(this.invuln, 0.3); }
    } else if (this.cdDash <= 0) {
      // on a platform, wait a beat in case this is Down + Jump (drop through)
      if (onG && this.s.ledgeUnder(this.spr.body)) this.pendingDash = 0.12; else this.dash(onG);
    }
  }
  dash(onG) {
    this.dashT = 0.18; this.cdDash = 0.7; this.invuln = Math.max(this.invuln, 0.25);
    if (onG) this.spr.body.setVelocityY(-226);
  }
  updateTool() {
    if (!this.tool) return;
    const sp = this.spr; this.tool.setPosition(sp.x + this.face * 10, sp.y + 6);
    const a = this.swingT > 0 ? -70 + 190 * (1 - this.swingT / 0.16) : (this.cfg.trade === 'blacksmith' ? 30 : 15);
    this.tool.setAngle(a * this.face).setVisible(!this.downed).setAlpha(sp.alpha);
  }
  onKill() {
    const cfg = this.cfg; if (!cfg.ledger || this.downed) return;
    this.kills = (this.kills || 0) + 1;
    if (this.kills >= Math.max(5, 11 - cfg.ledger)) { this.kills = 0; if (cfg.hp < cfg.maxHp) { cfg.hp++; this.s.float(this.x, this.spr.y - 28, '+1 (debt repaid)', '#7fe07f'); } }
  }
  hurt(n) {
    if (this.downed || this.invuln > 0 || this.s.done) return;
    if (this.cfg.block && Math.random() < this.cfg.block) { this.invuln = 0.5; this.s.float(this.x, this.spr.y - 28, 'BLOCKED!', '#ffffff'); return; }
    this.cfg.hp -= n; this.invuln = 1.1; this.s.cameras.main.shake(80, 0.004);
    const sp = this.spr; sp.setTintFill(0xffffff); this.s.time.delayedCall(70, () => sp.active && sp.clearTint());
    if (this.t.knock) sp.body.setVelocity(-this.face * 220, -245);
    if (this.cfg.hp <= 0) this.down();
  }
  down() { this.downed = true; this.cfg.hp = 0; this.dropping = false; this.dashT = 0; this.spr.setAngle(-90 * this.face); this.helpT = 0.3; this.revive = 0; }
  reviveUp() { this.downed = false; this.cfg.hp = Math.ceil(this.cfg.maxHp / 2); this.spr.setAngle(0); this.invuln = 1.5; this.s.say(this.spr, 'we\'re so back', 1); }
}

// ---------- Enemy ----------
class Enemy {
  constructor(sc, type, x, y = GY - 60) {
    this.s = sc; this.type = type; this.d = EDEF[type];
    const sp = this.spr = sc.enemyGroup.create(x, y, type);
    sp.e = this; sp.setDepth(8); setupBody(sp, this.d.bw, this.d.bh);
    if (this.d.static) { sp.body.allowGravity = false; sp.body.immovable = true; }
    this.hp = this.maxHp = this.d.hp * (this.d.tory ? 1 : sc.hpScale);
    this.face = -1; this.state = type === 'boss' ? 'intro' : type === 'tory' ? 'arrive' : 'walk';
    this.t = 0; this.cool = Math.random() * 0.8; this.stun = 0; this.knockT = 0; this.dead = false; this.gone = false; this.removed = false;
    // How close they like to get before shooting. Kept inside the 480px screen: they only fire once on screen.
    this.range = type === 'grenadier' ? Phaser.Math.Between(170, 220) : Phaser.Math.Between(140, 220);
    this.aware = true; this.sus = 0;
    if (type === 'tory') this.targetX = sc.cameras.main.scrollX + W * 0.74;
    if (type === 'boss') this.stamp = sc.add.image(x, y, 'stamp').setDepth(9);
  }
  update(dt, live) {
    if (this.dead) return;
    const sp = this.spr, b = sp.body;
    if (this.burn > 0) {
      this.burn -= dt; this.burnT = (this.burnT || 0) - dt;
      if (this.burnT <= 0) { this.burnT = 0.5; this.s.ember(sp.x, sp.y - 12); this.s.damageEnemy(this, 0.5 * this.burnLv, sp.x, 0, this.burnOwner, false); if (this.dead) return; }
    }
    if (!this.aware) { this.idle(dt, live); sp.setFlipX(this.face < 0); return; }
    let tgt = null, best = 1e9;
    for (const p of live) { const d = Math.abs(p.x - sp.x); if (d < best) { best = d; tgt = p; } }
    this.t -= dt; this.cool -= dt; this.knockT -= dt; this.wantVx = 0;
    if (this.stun > 0) {
      this.stun -= dt; if (this.knockT <= 0) b.setVelocityX(0);
      sp.setAngle(this.stun > 0 ? Math.sin(this.stun * 30) * 8 : 0);
    } else if (this.type === 'regular') this.regular(dt, tgt);
    else if (this.type === 'grenadier') this.grenadier(dt, tgt);
    else if (this.type === 'tory') this.tory(dt);
    else if (this.type === 'boss') this.boss(dt, tgt);
    else if (this.type === 'cannon') this.cannon(dt, tgt);
    else if (this.type === 'taxman') this.taxman(dt, tgt);
    else if (this.type === 'lightbob') this.lightbob(dt, tgt);
    // Walls: hop small ones, clamber up tall ones (buildings, crate stacks) while pushing into them.
    const pushing = (this.wantVx < 0 && b.blocked.left) || (this.wantVx > 0 && b.blocked.right);
    const commit = ['rush', 'ready', 'cm_ready', 'cm_hit'].includes(this.state);
    if (this.type !== 'boss' && this.type !== 'cannon' && pushing && !commit && this.stun <= 0) {
      if (b.blocked.down) b.setVelocityY(-560);
      else if (b.velocity.y > -300) b.setVelocityY(-300);
    }
    sp.setFlipX(this.face < 0);
    if (this.stamp) {
      const up = this.state === 'windup' || this.state === 'air', down = this.state === 'stuck' || (this.state === 'lean' && this.t < 1.0);
      // stamping: on the desk top in phase 1, on the cobbles after that
      const deskTop = this.phase === 1 && this.s.desk ? this.s.desk.body.top : GY;
      this.stamp.setPosition(sp.x + this.face * 34, down ? deskTop - 12 : sp.y + (up ? -50 : 9)).setFlipX(this.face < 0).setAngle(up || down ? 0 : this.face * 10);
    }
  }
  vx(v) { this.wantVx = v; if (this.knockT <= 0) this.spr.body.setVelocityX(v); }
  // Light Bob: faster than you, so you can't outrun him. Creeps up, readies his bayonet (glint), lunges, then has to recover.
  // Light Bob, in two parts: (1) creeps up slowly on tiptoe (you can turn and deal with him),
  // (2) once close, crouches with a bayonet glint, then RUSHES. Jump over the rush or hit him first. Afterwards he's winded.
  lightbob(dt, tgt) {
    const sp = this.spr, sc = this.s;
    if (!tgt) { this.vx(0); return; }
    const dx = tgt.x - sp.x, adx = Math.abs(dx), level = Math.abs(tgt.spr.y - sp.y) < 40;
    const climb = () => { const up = sp.body.bottom - tgt.spr.body.bottom; if (up > 40 && adx < 160 && sp.body.blocked.down) sp.body.setVelocityY(-Math.min(830, Math.sqrt(2 * GRAV * (up + 32)))); };
    if (this.state === 'walk' || this.state === 'sneak') {
      this.face = dx < 0 ? -1 : 1;
      // far away (or off screen): jog to catch up so he can't simply be outrun; near: tiptoe
      const far = adx > 230;
      this.state = far ? 'walk' : 'sneak';
      this.vx(this.face * (far ? 220 : 92)); climb();
      if (!far && adx < 150 && level && sp.body.blocked.down) { this.state = 'ready'; this.t = 0.45; this.vx(0); sp.setTint(0xffdddd); }
    } else if (this.state === 'ready') {
      this.vx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 14) % 2) sc.spark(sp.x + this.face * 26, sp.y - 2);
      if (this.t <= 0) { sp.clearTint(); this.state = 'rush'; this.t = 0.55; this.hitDone = false; }
    } else if (this.state === 'rush') {
      this.vx(this.face * 460);
      if (Math.random() < 0.4) sc.puff(sp.x - this.face * 12, sp.y + 12);
      if (!this.hitDone) for (const p of sc.players) {
        const r = bodyRect(sp); r.width += 24; if (this.face < 0) r.x -= 24;
        if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(r, bodyRect(p.spr))) { p.hurt(2); this.hitDone = true; }
      }
      if (this.t <= 0) { this.state = 'recover'; this.t = 1.2; }
    } else if (this.state === 'recover') {
      this.vx(0); sp.setAngle(Math.sin(this.t * 10) * 4);
      if (this.t <= 0) { sp.setAngle(0); this.state = 'sneak'; }
    }
  }
  taxman(dt, tgt) {
    const sp = this.spr, sc = this.s;
    if (this.state === 'flee') {
      this.vx(this.face * this.d.speed * 1.4);
      if (sp.x < 8 || sp.x > W - 8) { this.dead = true; this.gone = true; this.stolen = 0; this.cleanup(0); }
      return;
    }
    if (!tgt) { this.vx(0); return; }
    const dx = tgt.x - sp.x; this.face = dx < 0 ? -1 : 1;
    this.vx(this.face * this.d.speed);
    if (Math.abs(dx) < 20 && Math.abs(tgt.spr.y - sp.y) < 32 && !tgt.downed) {
      const amt = Math.min(2, Math.floor(RUN.dollars));
      RUN.dollars -= amt; this.stolen = amt;
      sc.float(sp.x, sp.y - 32, amt ? `-$${amt} TAXED!` : 'Nothing to tax?!', '#c0392b');
      this.state = 'flee'; this.face = sp.x < W / 2 ? -1 : 1;
    }
  }
  cannon(dt, tgt) {
    const sp = this.spr; sp.body.setVelocity(0, 0);
    if (this.state === 'windup') {
      if (Math.floor(this.t * 12) % 2) this.s.spark(sp.x + this.face * 24, sp.y - 4);
      // the camera moved on mid-windup: hold fire until he's back on screen
      if (this.t <= 0 && !this.s.inView(sp.x, sp.y)) { this.state = 'walk'; this.cool = 0.5; return; }
      if (this.t <= 0) {
        this.s.eshoot('cball', sp.x + this.face * 26, sp.y - 2, this.face * 330, 0, { life: 3.2 });
        this.s.boom(sp.x + this.face * 28, sp.y - 2, 20); this.s.cameras.main.shake(80, 0.005);
        sp.x -= this.face * 6; this.s.tweens.add({ targets: sp, x: sp.x + this.face * 6, duration: 300 });
        this.state = 'walk'; this.cool = 2.8;
      }
      return;
    }
    if (!tgt || this.cool > 0) return;
    const dx = tgt.x - sp.x;
    if (!this.s.inView(sp.x, sp.y, 16)) return;
    if (Math.sign(dx) === this.face && Math.abs(dx) < 480 && Math.abs(tgt.spr.y - sp.y) < 48) { this.state = 'windup'; this.t = 0.9; }
  }
  // --- before they notice you ---
  setIdle(activity) {
    const a = ACTIVITIES[activity]; this.aware = false; this.activity = activity; this.sleepy = !!a.sleepy;
    if (a.face) this.face = a.face;
    if (a.prop) this.prop = this.s.add.image(this.spr.x, this.spr.y, a.prop).setDepth(9);
    if (activity === 'nap') this.spr.setAngle(-8);
    this.idleT = Math.random() * 2;
  }
  idle(dt, live) {
    const sp = this.spr, sc = this.s, a = ACTIVITIES[this.activity] || {};
    this.vx(0); this.idleT += dt;
    if (this.prop) {
      let bob = 0;
      if (this.activity === 'tea') bob = Math.max(0, Math.sin(this.idleT * 1.5)) * -8;
      if (this.activity === 'pigeon') bob = Math.abs(Math.sin(this.idleT * 6)) * -2;
      this.prop.setPosition(sp.x + this.face * a.px, sp.y + a.py + bob).setFlipX(this.face < 0);
    }
    if (this.activity === 'nap' && Math.floor(this.idleT / 1.4) !== Math.floor((this.idleT - dt) / 1.4)) sc.float(sp.x + 8, sp.y - 24, 'z', '#f4efe2');
    if (this.activity === 'polish' && Math.random() < dt * 1.5) sc.spark(sp.x + this.face * 24, sp.y - 4);
    // Sight: far in the direction he's facing, short behind him. Nappers see less.
    // (Sight stays inside half a screen, so you usually see a guard before he sees you.)
    let seen = 0;
    for (const p of live) {
      if (p.t.unnoticed && !p.hostile) continue;
      const dx = p.x - sp.x, front = Math.sign(dx) === this.face, adx = Math.abs(dx);
      const rng = (front ? 240 : 64) * (this.sleepy ? 0.5 : 1);
      if (adx < rng && Math.abs(p.spr.y - sp.y) < 128) seen = Math.max(seen, adx < 100 ? 3 : 1.6);
    }
    this.sus = Math.max(0, this.sus + (seen ? seen * dt : -dt));
    if (this.sus >= 1) this.alert();
  }
  alert(spread = true) {
    if (this.aware || this.dead) return;
    const sp = this.spr, sc = this.s;
    this.aware = true; sp.setAngle(0);
    if (this.qIcon) { this.qIcon.destroy(); this.qIcon = null; }
    this.state = this.type === 'tory' ? 'signal' : 'walk'; this.cool = 0.6 + Math.random() * 0.4;
    const bang = txt(sc, sp.x, sp.body.top - 6, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150);
    sc.tweens.add({ targets: bang, y: bang.y - 14, alpha: 0, duration: 700, delay: 250, onComplete: () => bang.destroy() });
    if (this.prop) {
      const pr = this.prop; this.prop = null;
      if (this.activity === 'pigeon') sc.tweens.add({ targets: pr, x: pr.x + 120, y: pr.y - 160, alpha: 0, duration: 700, onComplete: () => pr.destroy() });
      else sc.tweens.add({ targets: pr, y: sp.body.bottom - 4, angle: 200, alpha: 0, duration: 500, delay: 100, onComplete: () => pr.destroy() });
    }
    if (sc.quipReady()) sc.say(sp, Phaser.Utils.Array.GetRandom(ALARM_QUIPS), 1);
    sc.onAlarm();
    if (spread) for (const o of sc.enemies) if (!o.aware && o !== this && Math.abs(o.spr.x - sp.x) < 200) sc.time.delayedCall(250 + Math.random() * 250, () => o.alert(true));
  }
  placeLantern() {
    const sp = this.spr, sc = this.s;
    const base = sp.body ? sp.body.bottom : GY;
    this.post = sc.add.image(sp.x - 32, base, 'stand').setOrigin(0.5, 1).setDepth(5);
    const l = this.lantern = sc.lanterns.create(sp.x - 32, base - 26, 'lantern');
    l.setDepth(6); l.charge = 0; l.hp = 2; l.owner = this; l.broken = false;
  }
  offscreen() {
    const cx = this.s.cameras.main.scrollX, x = this.spr.x;
    if (x < cx + 16) { this.face = 1; this.vx(this.d.speed); return true; }
    if (x > cx + W - 16) { this.face = -1; this.vx(-this.d.speed); return true; }
    return false;
  }
  // Shared close-range move. Returns true while it's running.
  closeMove(tgt, opts) {
    const sp = this.spr, sc = this.s;
    if (this.state === 'cm_ready') {
      this.vx(0);
      if (Math.floor(this.t * 16) % 2) sc.spark(sp.x + this.face * 20, sp.y - 4);
      if (this.t <= 0) { sp.clearTint(); this.state = 'cm_hit'; this.t = 0.14; this.cmDone = false; }
      return true;
    }
    if (this.state === 'cm_hit') {
      this.vx(this.face * 120);
      const r = new Phaser.Geom.Rectangle(this.face > 0 ? sp.x : sp.x - opts.reach, sp.y - 24, opts.reach, 44);
      if (!this.cmDone) for (const p of sc.players) {
        if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(r, bodyRect(p.spr))) {
          p.hurt(1); this.cmDone = true;
          if (!p.downed && p.t.knock !== false && p.t.name !== 'Blacksmith') { p.spr.body.setVelocity(this.face * opts.knock, -265); p.knockT = 0.22; }
        }
      }
      if (this.t <= 0) { this.state = 'walk'; this.cmCool = opts.cool; }
      return true;
    }
    this.cmCool = (this.cmCool || 0) - this.s.game.loop.delta / 1000;
    if (!tgt || this.cmCool > 0) return false;
    const dx = tgt.x - sp.x;
    if (Math.abs(dx) < opts.range && Math.abs(tgt.spr.y - sp.y) < 32 && sp.body.blocked.down) {
      this.face = dx < 0 ? -1 : 1; this.state = 'cm_ready'; this.t = opts.tell; sp.clearTint(); sp.setTint(0xfff0b0);
      return true;
    }
    return false;
  }
  regular(dt, tgt) {
    const sp = this.spr;
    if (!tgt) { this.vx(0); return; }
    // Up close he switches to a quick bayonet jab (but not mid-reload: that's still your opening).
    if (this.state !== 'reload' && this.closeMove(tgt, { range: 64, tell: 0.28, reach: 56, knock: 400, cool: 1.3 })) return;
    if (this.state === 'walk' && this.offscreen()) return;
    const dx = tgt.x - sp.x, adx = Math.abs(dx);
    // A musket holds one shot: aim (silent, but the muzzle sparks), fire, then a long reload where he's a sitting duck.
    if (this.state === 'walk') {
      this.face = dx < 0 ? -1 : 1;
      this.vx(adx > this.range ? this.face * this.d.speed : adx < 80 ? -this.face * this.d.speed * 0.8 : 0);
      if (this.s.inView(sp.x, sp.y, 16) && adx <= this.range + 20 && this.cool <= 0) { this.state = 'aim'; this.t = 0.75; this.vx(0); sp.setTint(0xffdddd); }
    } else if (this.state === 'aim') {
      this.vx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 12) % 2) this.s.spark(sp.x + this.face * 26, sp.y - 4);
      // never fire from off screen: if the camera moved on while he aimed, he lowers the musket and re-aims later
      if (this.t <= 0 && !this.s.inView(sp.x, sp.y)) { sp.clearTint(); this.state = 'walk'; this.cool = 0.4; return; }
      if (this.t <= 0) {
        sp.clearTint();
        // Aim up or down at a target on another level (up to a steep-ish angle).
        const ady = tgt ? Phaser.Math.Clamp((tgt.spr.y - sp.y) / Math.max(60, adx), -0.6, 0.6) : 0;
        this.s.eshoot('ball', sp.x + this.face * 24, sp.y - 4, this.face * 430, ady * 430, { life: 2.5 });
        this.s.puff(sp.x + this.face * 28, sp.y - 4);
        this.state = 'reload'; this.t = this.reloadTime = this.d.reload * this.s.reloadMul * (0.85 + Math.random() * 0.3);
        if (this.s.quipReady()) this.s.say(sp, Phaser.Utils.Array.GetRandom(RELOAD_QUIPS), 1.2);
      }
    } else if (this.state === 'reload') {
      this.vx(0);
      sp.setAngle(Math.sin(this.t * 14) * 4);
      if (this.t <= 0) { sp.setAngle(0); this.state = 'walk'; this.cool = 0.3 + Math.random() * 0.4; }
    }
  }
  grenadier(dt, tgt) {
    const sp = this.spr;
    if (!tgt) { this.vx(0); return; }
    // Corner a Grenadier and he shoves you away with a big, slow two-handed push.
    if (this.state !== 'windup' && this.closeMove(tgt, { range: 60, tell: 0.38, reach: 56, knock: 600, cool: 1.6 })) return;
    if (this.state === 'windup') {
      this.vx(0);
      if (Math.floor(this.t * 10) % 2) this.s.spark(sp.x - this.face * 4, sp.y - 24);
      if (this.t <= 0 && !this.s.inView(sp.x, sp.y)) { sp.clearTint(); this.state = 'walk'; this.cool = 0.6; return; }
      if (this.t <= 0) {
        // Slow, high lob (lighter gravity) aimed where the target was when he started winding up.

        const T = 1.35, g = BOMB_GRAV, sy = sp.y - 20, dy = this.aimY - sy, dx = this.aimX - sp.x;
        const b = this.s.eshoot('bomb', sp.x, sy, Phaser.Math.Clamp(dx / T, -360, 360), (dy - 0.5 * g * T * T) / T, { grav: true, life: 5 });
        b.body.setGravityY(g - GRAV); b.landX = sp.x + Phaser.Math.Clamp(dx / T, -360, 360) * T; b.landY = this.aimY + 8;
        sp.clearTint(); this.state = 'walk'; this.cool = 2.6 + Math.random() * 1.0;
      }
      return;
    }
    if (this.offscreen()) return;
    const inView = this.s.inView(sp.x, sp.y, 40);
    const dx = tgt.x - sp.x, adx = Math.abs(dx); this.face = dx < 0 ? -1 : 1;
    this.vx(adx > this.range ? this.face * this.d.speed : adx < 150 ? -this.face * this.d.speed : 0);
    if (inView && adx < 360 && this.cool <= 0) { this.state = 'windup'; this.t = 0.6; this.aimX = tgt.x; this.aimY = tgt.spr.body.bottom - 8; sp.setTint(0xffe0a0); }
  }
  tory(dt) {
    const sp = this.spr, sc = this.s;
    if (this.state === 'arrive') {
      this.face = -1; this.vx(-this.d.speed);
      if (sp.x <= this.targetX) {
        this.vx(0); this.state = 'signal'; this.face = -1;
        this.placeLantern();
        sc.say(sp, 'I need to speak to your officer', 1.4);
      }
    } else if (this.state === 'signal') { this.vx(0); }
    else if (this.state === 'flee') {
      this.face = 1; this.vx(this.d.speed * 2.2);
      sp.setAngle(Math.sin(sc.time.now / 60) * 10);
      if (sp.x > sc.cameras.main.scrollX + W + 60) { this.dead = true; this.cleanup(0); }
    }
  }
  flee() {
    if (this.state === 'flee') return;
    this.state = 'flee'; this.gone = true;
    this.s.say(this.spr, Phaser.Utils.Array.GetRandom(TORY_FLEE), 1.4);
    this.s.addDollars(this.d.cash, this.spr.x, this.spr.y - 32, this.d.chance);
  }
  // The Stamp Man: 1) Paperwork (behind his desk)  2) Collections (stamp slams, charges)  3) Final Notice (ink, Tax Collectors)
  boss(dt, tgt) {
    const sp = this.spr, b = sp.body, sc = this.s, onG = b.blocked.down;
    sp.x = Phaser.Math.Clamp(sp.x, 40, W - 40);
    if (this.state === 'intro') {
      if (onG) { sc.cameras.main.shake(300, 0.015); sc.say(sp, 'per my last notice...', 1.4); this.state = 'p1idle'; this.t = 1.6; this.phase = 1; this.face = -1; sc.setBossPhase(1); }
      return;
    }
    if (this.state === 'transition') { this.vx(0); if (this.t <= 0) { this.state = 'walk'; this.t = 0.8; } return; }
    // phase changes
    if (this.phase === 1 && this.hp <= this.maxHp * 0.66) return this.toPhase(2);
    if (this.phase === 2 && this.hp <= this.maxHp * 0.33) return this.toPhase(3);
    if (!tgt) { this.vx(0); return; }
    const dx = tgt.x - sp.x, fast = this.phase === 3 ? 0.75 : 1;
    if (this.phase === 1) return this.paperwork(dt, tgt, dx);
    switch (this.state) {
      case 'walk': {
        // Keeps a little distance instead of crowding you into a wall.
        this.face = dx < 0 ? -1 : 1;
        this.vx(Math.abs(dx) > 120 ? this.face * this.d.speed / fast : Math.abs(dx) < 70 ? -this.face * 50 : 0);
        if (this.t <= 0) {
          this.vx(0);
          const r = Math.random();
          if (this.phase === 3 && r < 0.25) { this.state = 'throw'; this.t = 0.5; }
          else if (r < 0.6) { this.state = 'windup'; this.t = 0.6 * fast; this.landX = Phaser.Math.Clamp(tgt.x, 60, W - 60); sp.setTint(0xff9999); }
          else { this.state = 'chargeup'; this.t = 0.75 * fast; sp.setTint(0xffbbbb); this.bang = txt(sc, sp.x, sp.body.top - 8, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150); }
        }
        break;
      }
      case 'windup':
        this.vx(0);
        sc.fx.lineStyle(2, 0xc0392b, 0.8); sc.fx.strokeEllipse(this.landX, GY - 2, 80, 12);
        // the leap peaks ~150px up (well over a double jump) and lands on the marker
        if (this.t <= 0) { sp.clearTint(); b.setVelocityY(-700); b.setVelocityX((this.landX - sp.x) / (2 * 700 / GRAV)); this.state = 'air'; this.t = 0.2; }
        break;
      case 'air':
        if (this.t <= 0 && onG) { b.setVelocityX(0); sc.bossSlam(this); this.state = 'stuck'; this.t = 1.4; sc.say(sp, Phaser.Utils.Array.GetRandom(['it\'s stuck?? be so fr', 'hnnngh', 'not the stamp']), 1); }
        break;
      case 'stuck': // the stamp is wedged in the cobbles: punish him!
        this.vx(0); sp.setAngle(Math.sin(this.t * 25) * 3);
        if (this.t <= 0) { sp.setAngle(0); this.state = 'walk'; this.t = 1.0 * fast; }
        break;
      case 'chargeup':
        this.vx(0); this.face = dx < 0 ? -1 : 1;
        if (this.bang) this.bang.setPosition(sp.x, sp.body.top - 4);
        if (Math.random() < 0.3) sc.puff(sp.x - this.face * 24, GY - 6);
        if (this.t <= 0) { if (this.bang) { this.bang.destroy(); this.bang = null; } sp.clearTint(); this.state = 'charge'; }
        break;
      case 'charge':
        this.vx(this.face * 380);
        if ((this.face < 0 && sp.x <= 44) || (this.face > 0 && sp.x >= W - 44)) { this.vx(0); sc.cameras.main.shake(200, 0.015); this.state = 'dazed'; this.t = 1.3; sc.say(sp, 'my wig. snatched.', 1); }
        break;
      case 'dazed':
        this.vx(0); sp.setAngle(Math.sin(this.t * 12) * 6);
        if (this.t <= 0) { sp.setAngle(0); this.state = 'walk'; this.t = 0.9 * fast; }
        break;
      case 'throw':
        this.vx(0);
        if (this.t <= 0) { this.throwPapers(dx, 5); this.state = 'walk'; this.t = 1.2; }
        break;
    }
    if (this.phase === 3) {
      this.taxT = (this.taxT || 0) - dt;
      if (this.taxT <= 0 && sc.enemies.filter(e => e.type === 'taxman' && !e.gone).length < 2) { this.taxT = 9; sc.spawn('taxman', Math.random() < 0.5 ? 0.03 : 0.97, GY - 40); }
    }
  }
  paperwork(dt, tgt, dx) {
    const sp = this.spr, sc = this.s; this.vx(0); this.face = -1;
    if (this.state === 'p1idle') {
      sp.setAngle(0);
      if (this.t <= 0) {
        this.p1n = (this.p1n || 0) + 1;
        if (this.p1n % 3 === 0) { this.state = 'lean'; this.t = 1.6; sc.say(sp, 'APPROVED!', 0.8); }
        else { this.state = 'p1throw'; this.t = 0.5; sp.setTint(0xffe0a0); }
      }
    } else if (this.state === 'p1throw') {
      if (this.t <= 0) { sp.clearTint(); this.throwPapers(dx, 3); this.state = 'p1idle'; this.t = 1.5; }
    } else if (this.state === 'lean') {
      // Leans over the desk to stamp: head in reach, takes double damage.
      sp.setAngle(-14);
      if (Math.floor(this.t * 6) % 2 === 0 && this.t > 0.4 && this.t < 1.4) sc.spark(sp.x - 30, sp.y - 10);
      if (Math.abs(this.t - 0.8) < dt) { sc.cameras.main.shake(100, 0.006); sc.eshoot('wave', 312, GY - 9, -212, 0, { life: 2.4 }); }
      if (this.t <= 0) { sp.setAngle(0); this.state = 'p1idle'; this.t = 1.0; }
    }
  }
  throwPapers(dx, n) {
    const sp = this.spr, sc = this.s;
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2, T = 0.9 + k * 0.12, sy = sp.y - 28, dy = GY - 12 - sy;
      sc.eshoot('paper', sp.x + this.face * 22, sy, Phaser.Math.Clamp((dx + k * 56) / T, -330, 330), (dy - 0.5 * GRAV * T * T) / T, { grav: true, life: 3, spin: true });

    }
  }
  toPhase(n) {
    const sp = this.spr, sc = this.s;
    this.phase = n; this.state = 'transition'; this.t = 1.4; sp.clearTint(); sp.setAngle(0);
    sc.setBossPhase(n);
    if (n === 2) { sc.flipDesk(); sc.say(sp, 'ok paperwork era is OVER', 1.6); }
    if (n === 3) { sc.say(sp, 'FINAL NOTICE!', 1.4); sp.setTint(0xffcccc); sc.time.delayedCall(300, () => sp.active && sp.clearTint()); this.taxT = 1.5; }
  }
  // How much of each hit lands: phase 1 only when he leans; later doubled while he's stuck or dazed.
  bossDmgMul() {
    if (this.phase === 1) return this.state === 'lean' ? 2 : 0.35;
    if (this.state === 'stuck' || this.state === 'dazed') return 2;
    if (this.state === 'transition' || this.state === 'intro') return 0;
    return 1;
  }
  die() {
    if (this.dead) return;
    this.dead = true; this.gone = true;
    const sp = this.spr, sc = this.s;
    sp.body.enable = false; sp.clearTint();
    if (this.stolen) { RUN.dollars += this.stolen; sc.float(sp.x, sp.y - 40, `+$${this.stolen} refunded`, '#ffd27f'); this.stolen = 0; }
    else sc.addDollars(this.d.cash, sp.x, sp.y - 32, this.d.chance);
    if (this.type === 'boss') { sc.bossDown(this); return; }
    if (this.type === 'cannon') { sc.boom(sp.x, sp.y, 40); sc.cameras.main.shake(120, 0.01); sp.setTint(0x333333); sc.tweens.add({ targets: sp, angle: 25, alpha: 0, duration: 600, onComplete: () => { sp.destroy(); this.removed = true; } }); return; }
    sc.maybeDrop(this);
    const floor = sp.body.bottom;
    if (this.d.hat) {
      const h = this.hatImg = sc.add.image(sp.x, sp.body.top - 4, this.d.hat).setDepth(9);
      sc.tweens.add({ targets: h, x: h.x - this.face * 52, y: h.y - 56, angle: 360, duration: 380, ease: 'Quad.Out', onComplete: () => sc.tweens.add({ targets: h, y: floor - 4, angle: 540, duration: 320, ease: 'Quad.In' }) });
    }
    sc.tweens.add({ targets: sp, angle: -this.face * 90, y: floor - 12, duration: 320, ease: 'Bounce.Out' });

    if (this.type !== 'boss' && !this.d.tory && sc.quipReady(0.5)) sc.say(sp, Phaser.Utils.Array.GetRandom(QUIPS), 1.3);
    this.cleanup(1400);
  }
  cleanup(delay) {
    const sc = this.s;
    sc.time.delayedCall(delay, () => {
      if (this.qIcon) { this.qIcon.destroy(); this.qIcon = null; }
      if (this.prop) { this.prop.destroy(); this.prop = null; }
      const t = [this.spr, this.hatImg].filter(Boolean);
      sc.tweens.add({ targets: t, alpha: 0, duration: 300, onComplete: () => { t.forEach(o => o.destroy()); this.removed = true; } });
    });
  }
}


// ---------- Harbor Docks, built from a pacing template ----------
// Every level follows the same 8 beats (opener, wave 1, stop, set piece, twist, rest, finale, breather).
// Each beat has hand-made variants; a run picks one per beat. Rest beats pause reinforcements.
// posts: [type, x, activity, surfaceY]. mix: who arrives as reinforcements while you're in this section.
// Heights are in tiles (T = 16px) above the dock. Reach: a single jump clears 3 tiles, a double jump 5.
// So: LOW (2T) = one jump, MID (4T) = a double jump, HIGH (8T) = MID + another double jump.
// Bouncy awnings (2T) launch you ~7 tiles, enough for the 6T and 8T rooftops.
const DOCKS_TEMPLATE = (() => {
  const D = GY, LOW = D - 2 * T, MID = D - 4 * T, HIGH = D - 8 * T;
  const DECK = D - 4 * T, Y1 = D - 8 * T, Y2 = D - 10 * T, NEST = D - 12 * T;
  const ship = (sc, x0) => {
    sc.addBlock(x0 + 80, D - 2 * T, 64, 2 * T, 'crates'); // step up to the deck
    sc.addBlock(x0 + 160, DECK, 1400, 4 * T, 'hull');
    const m = sc.add.graphics().setDepth(-1);
    [x0 + 480, x0 + 1080].forEach(mx => {
      m.fillStyle(0x3b2a1a); m.fillRect(mx - 4, D - 236, 8, DECK - (D - 236));
      m.fillStyle(0xe8dcc0, 0.85); m.fillRect(mx - 68, D - 224, 136, 40); m.fillRect(mx - 60, D - 120, 120, 40);
      m.fillStyle(0x2e3b5c); m.fillRect(mx + 4, D - 248, 20, 12);
    });
    // rigging: yards on both masts, a spar between them (mystery crate), a crow's nest up top
    sc.addLedge(x0 + 390, Y1, 192); sc.addLedge(x0 + 640, Y2, 240); sc.addLedge(x0 + 990, Y1, 192);
    sc.addLedge(x0 + 1050, NEST, 80); m.fillStyle(0x5e3b20); m.fillRect(x0 + 1050, NEST + 8, 80, 16);
    sc.addBreakable(x0 + 760, Y2, 'mcrate'); // skill route: up the rigging
    sc.addBlock(x0 + 1560, D - 2 * T, 64, 2 * T, 'crates');
  };
  return [
    { beat: 'opener', variants: [
      { name: 'Quiet pier', w: 840, mix: null, build: (sc, x0) => { sc.addBlock(x0 + 560, LOW, 32, 2 * T, 'crates'); return [['regular', x0 + 680, 'tea', D]]; } },
      { name: 'Fishing pier', w: 840, mix: null, build: (sc, x0) => { sc.addBlock(x0 + 496, MID, 32, 4 * T, 'crates'); sc.addBlock(x0 + 528, LOW, 32, 2 * T, 'crates'); return [['regular', x0 + 700, 'nap', D]]; } },
    ] },
    { beat: 'wave1', variants: [
      // New idea: the Grenadier, met alone. Then a card game you can approach from above (drop in for a surprise) or head-on.
      // Platforms here are choices, never walls: the ground path is always open.
      { name: 'Cargo stacks', w: 1200, mix: null, build: (sc, x0) => {
        sc.addLedge(x0 + 256, MID, 160); sc.postsUnder(x0 + 256, 160, MID);
        sc.addLedge(x0 + 576, LOW, 64, 'crateledge'); sc.postsUnder(x0 + 576, 64, LOW);
        sc.addLedge(x0 + 656, MID, 384); sc.postsUnder(x0 + 656, 384, MID);
        sc.addLedge(x0 + 960, HIGH, 128); sc.postsUnder(x0 + 960, 128, HIGH, MID);
        sc.addBreakable(x0 + 1024, HIGH, 'mcrate');
        return [['grenadier', x0 + 336, 'polish', MID], ['regular', x0 + 840, 'cards', D], ['regular', x0 + 884, 'cards', D]];
      } },
      { name: 'Barricade', w: 1200, mix: null, build: (sc, x0) => {
        sc.addLedge(x0 + 256, MID, 160); sc.postsUnder(x0 + 256, 160, MID);
        // low crates are cover: musket balls stop on them, and you hop them in one jump
        sc.addBlock(x0 + 672, LOW, 32, 2 * T, 'crates'); sc.addBlock(x0 + 928, LOW, 32, 2 * T, 'crates');
        sc.addLedge(x0 + 752, MID, 288); sc.postsUnder(x0 + 752, 288, MID);
        sc.addLedge(x0 + 1056, HIGH, 96); sc.postsUnder(x0 + 1056, 96, HIGH, MID);
        sc.addBreakable(x0 + 1104, HIGH, 'mcrate');
        return [['grenadier', x0 + 336, 'tea', MID], ['regular', x0 + 992, 'cards', D], ['regular', x0 + 1036, 'cards', D]];
      } },
    ] },
    { beat: 'setpiece', variants: [
      // First real mix: Regulars and a Grenadier together. The deck cannon is met alone.
      { name: 'The ship (cannon at the stern)', w: 1800, mix: { regular: 0.75, grenadier: 0.25 }, build: (sc, x0) => { ship(sc, x0);
        return [['regular', x0 + 340, 'tea', DECK], ['grenadier', x0 + 490, 'pamphlet', Y1], ['regular', x0 + 660, 'pigeon', DECK], ['regular', x0 + 1090, 'nap', NEST], ['cannon', x0 + 1520, 'sentry', DECK]];
      } },
      { name: 'The ship (cannon at the bow)', w: 1800, mix: { regular: 0.75, grenadier: 0.25 }, build: (sc, x0) => { ship(sc, x0);
        return [['cannon', x0 + 600, 'sentry', DECK], ['regular', x0 + 1090, 'nap', NEST], ['regular', x0 + 1200, 'cards', DECK], ['regular', x0 + 1244, 'cards', DECK], ['grenadier', x0 + 1040, 'tea', Y1]];
      } },
    ] },
    { beat: 'twist', variants: [
      // The Boston Tea Party: tea chests hang from cargo cranes. Cut a rope and the chest drops on whoever is below.
      // Crate-ledges at MID height line your shots up with the hanging chests. The first Light Bob sneaks in from behind once things are calm.
      { name: 'Tea Party (cranes)', w: 1120, lightbobIntro: true, mix: { lightbob: 0.5, regular: 0.4, grenadier: 0.1 }, build: (sc, x0) => {
        for (let i = 0; i < 3; i++) sc.addBreakable(x0 + 60 + i * 36, D, 'teacrate', true);
        sc.addLedge(x0 + 220, MID, 64, 'crateledge'); sc.postsUnder(x0 + 220, 64, MID);
        sc.addHanger(x0 + 400, D - 176, MID); sc.addHanger(x0 + 600, D - 176, MID); sc.addHanger(x0 + 840, D - 176, MID);
        sc.addLedge(x0 + 680, MID, 64, 'crateledge'); sc.postsUnder(x0 + 680, 64, MID);
        return [['regular', x0 + 400, 'tea', D], ['regular', x0 + 580, 'cards', D], ['regular', x0 + 624, 'cards', D], ['tory', x0 + 872, null, D]];
      } },
      { name: 'Tea Party (ship yard)', w: 1120, lightbobIntro: true, mix: { lightbob: 0.5, regular: 0.4, grenadier: 0.1 }, build: (sc, x0) => {
        sc.addLedge(x0 + 160, MID, 64, 'crateledge'); sc.postsUnder(x0 + 160, 64, MID);
        sc.addHanger(x0 + 340, D - 176, MID); sc.addHanger(x0 + 460, D - 176, MID); sc.addHanger(x0 + 760, D - 176, MID);
        sc.addLedge(x0 + 580, MID, 96, 'crateledge'); sc.postsUnder(x0 + 580, 96, MID);
        for (let i = 0; i < 3; i++) sc.addBreakable(x0 + 940 + i * 36, D, 'teacrate', true);
        return [['regular', x0 + 320, 'cards', D], ['regular', x0 + 364, 'cards', D], ['grenadier', x0 + 460, 'polish', D], ['tory', x0 + 792, null, D]];
      } },
    ] },
    { beat: 'rest', variants: [
      // Rest beat: the Peddler sets up here, plus an optional reward.
      { name: "Peddler's jetty", w: 880, rest: true, build: (sc, x0) => {
        sc.addLedge(x0 + 140, LOW, 96, 'awning'); sc.stall(x0 + 140, 96, LOW); sc.addLedge(x0 + 260, HIGH, 144); sc.postsUnder(x0 + 260, 144, HIGH);
        sc.bonusSnacks.push([x0 + 330, HIGH - 16]); sc.cartX = x0 + 640; return [];
      } },
      { name: "Peddler's crates", w: 880, rest: true, build: (sc, x0) => {
        sc.addBlock(x0 + 160, LOW, 64, 2 * T, 'crates'); sc.addBlock(x0 + 224, MID, 64, 4 * T, 'crates');
        sc.addBreakable(x0 + 256, MID, 'mcrate'); sc.bonusSnacks.push([x0 + 400, D - 24]); sc.cartX = x0 + 660; return [];
      } },
    ] },
    { beat: 'finale', variants: [
      { name: 'Warehouse rooftops', w: 1320, mix: { regular: 0.45, grenadier: 0.25, lightbob: 0.3 }, build: (sc, x0) => {
        sc.addLedge(x0 + 80, LOW, 96, 'awning'); sc.addBlock(x0 + 176, D - 6 * T, 336, 6 * T, 'brick');
        sc.addLedge(x0 + 560, LOW, 96, 'awning'); sc.addBlock(x0 + 656, HIGH, 336, 8 * T, 'brick');
        sc.addBlock(x0 + 1040, LOW, 64, 2 * T, 'crates');
        return [['regular', x0 + 260, 'tea', D - 6 * T], ['grenadier', x0 + 440, 'polish', D - 6 * T], ['regular', x0 + 560, 'cards', D], ['regular', x0 + 604, 'cards', D],
          ['grenadier', x0 + 840, 'pigeon', HIGH], ['regular', x0 + 940, 'nap', HIGH], ['regular', x0 + 1200, 'pamphlet', D]];
      } },
      { name: 'Tall warehouse', w: 1320, mix: { regular: 0.45, grenadier: 0.25, lightbob: 0.3 }, build: (sc, x0) => {
        sc.addLedge(x0 + 120, LOW, 96, 'awning'); sc.stall(x0 + 120, 96, LOW); sc.addLedge(x0 + 220, MID, 80); sc.postsUnder(x0 + 220, 80, MID);
        sc.addBlock(x0 + 300, HIGH, 440, 8 * T, 'brick'); sc.addLedge(x0 + 740, MID, 96); sc.postsUnder(x0 + 740, 96, MID);
        sc.addBlock(x0 + 1040, LOW, 64, 2 * T, 'crates');
        return [['regular', x0 + 400, 'tea', HIGH], ['grenadier', x0 + 600, 'polish', HIGH], ['regular', x0 + 840, 'cards', D], ['regular', x0 + 884, 'cards', D],
          ['grenadier', x0 + 1072, 'tea', LOW], ['regular', x0 + 1220, 'nap', D]];
      } },
    ] },
    { beat: 'breather', variants: [
      { name: 'Road to town', w: 600, rest: true, build: () => [] },
    ] },
  ];
})();
// Picks one variant per beat (window.FORCE_VARIANT = 0/1 pins them, for testing).
function planDocks() {
  let x = 0;
  const plan = DOCKS_TEMPLATE.map(slot => {
    const vi = typeof window.FORCE_VARIANT === 'number' ? Math.min(window.FORCE_VARIANT, slot.variants.length - 1) : Phaser.Math.Between(0, slot.variants.length - 1);
    const v = slot.variants[vi], sec = { ...v, beat: slot.beat, x0: x, x1: x + v.w };
    x += v.w; return sec;
  });
  return { plan, levelW: x };
}

// ---------- Game ----------
class Game extends Phaser.Scene {
  constructor() { super('Game'); }
  init(d) { this.stage = d.stage || 'docks'; }
  create() {
    const isBoss = this.stage === 'boss';
    showTouch(true);
    if (!isBoss) { const p = planDocks(); this.plan = p.plan; this.levelW = p.levelW; } else { this.plan = null; this.levelW = W; }
    this.bonusSnacks = []; this.hangers = []; this.posts = null; this.cartX = null; this.lbIntroDone = false; this.lbIntroT = 0;
    this.reloadMul = 1; // lower = faster reloads; later levels / Endless will lower this
    this.over = false; this.done = false; this.lock = null; this.waveIdx = 0; this.boss = null; this.pendingSpawns = 0; this.trickleT = 7;
    this.quipsLeft = QUIP_BUDGET; this.lastQuip = -99999;
    this.enemies = []; this.players = []; this.bubbles = [];
    this.physics.world.setBounds(0, -300, this.levelW, H + 500);
    fitCam(this); this.cameras.main.scrollX = 0;
    this.drawBackground(isBoss);
    this.ground = this.add.rectangle(this.levelW / 2, GY + 30, this.levelW, 60, 0, 0);
    this.physics.add.existing(this.ground, true);
    this.add.tileSprite(0, GY, this.levelW, H - GY + 32, 'plank').setOrigin(0).setDepth(2);
    this.crates = this.physics.add.staticGroup();
    this.blocks = []; this.ledges = [];
    this.mcrates = this.physics.add.staticGroup();
    if (!isBoss) this.buildDocks(); else this.buildSquare();
    this.solids = [this.ground, this.crates, ...this.blocks];
    this.enemyGroup = this.physics.add.group();
    this.pShots = this.physics.add.group();
    this.eShots = this.physics.add.group();
    this.lanterns = this.physics.add.staticGroup();
    this.playerGroup = this.physics.add.group();
    this.pickups = this.physics.add.group();
    const n = RUN.players.length; this.hpScale = 1 + 0.6 * (n - 1);
    RUN.players.forEach((cfg, i) => this.players.push(new Player(this, i, cfg, 100 + i * 52)));
    this.cart = null; this.militia = null; this.shopCd = 0;
    if (!isBoss) {
      // Peddler's cart (a "stop": opens a quick choice screen) and mystery crates (in-world, no pause).
      const cx = this.cartX || this.levelW - 1200;
      this.add.image(cx + 24, GY, 'peddler').setOrigin(0.5, 1).setDepth(2.5);
      this.add.image(cx, GY, 'cart').setOrigin(0.5, 1).setDepth(3);
      this.addLedge(cx - 42, GY - 72, 84, 'awning', false); // the cart's own awning is bouncy too
      this.cart = { x: cx, stock: SHOP.map(o => ({ ...o, sold: false })), line: Phaser.Utils.Array.GetRandom(PEDDLER_LINES) };
      this.cartPrompt = txt(this, cx, GY - 90, IS_TOUCH ? 'Tap SHOP' : RUN.players.length > 1 ? 'E / Enter: Shop' : 'E: Shop', 8, '#ffd27f').setOrigin(0.5).setDepth(30).setVisible(false);
      this.tweens.add({ targets: this.cartPrompt, y: GY - 98, yoyo: true, repeat: -1, duration: 400 });
    }
    if (RUN.companion) this.makeMilitia();
    this.bonusSnacks.forEach(([x, y], i) => { const pk = this.spawnPickup(x, y, i % 2 ? 'f_coffee' : 'f_turkey'); pk.body.setVelocity(0, 0); pk.life = 9999; });
    this.events.on('resume', () => { showTouch(true); this.shopCd = 0.6; this.players.forEach(p => p.ctrl.read()); });
    this.physics.add.collider(this.playerGroup, this.solids);
    this.physics.add.collider(this.enemyGroup, this.solids);
    const oneWay = (a, b) => { const o = a.isLedge ? b : a, l = a.isLedge ? a : b; if (o.owner && o.owner.dropT > 0) return false; return o.body.velocity.y >= 0 && o.body.bottom - o.body.deltaY() <= l.body.top + 3; };
    this.physics.add.collider(this.playerGroup, this.ledges, (a, b) => {
      const o = a.isLedge ? b : a, l = a.isLedge ? a : b;
      // bouncy awnings launch you ~7 tiles (and you still have your double jump)
      if (l.bounce && o.body.touching.down) { o.body.setVelocityY(-BOUNCE_V); if (o.owner) o.owner.jumps = 1; this.puff(o.x, o.body.bottom); }
    }, oneWay);
    this.physics.add.collider(this.enemyGroup, this.ledges, null, (a, b) => { const o = a.isLedge ? b : a; return !(o.e && o.e.type === 'boss') && oneWay(a, b); });
    this.physics.add.collider(this.pickups, this.ledges, null, oneWay);
    this.physics.add.collider(this.eShots, this.ledges, (a, b) => { const sh = a.isLedge ? b : a; if (sh.kind === 'bomb') this.eShotGround(sh); }, (a, b) => { const sh = a.isLedge ? b : a; return sh.kind === 'bomb' && oneWay(a, b); });
    this.physics.add.collider(this.pShots, this.solids, (a, b) => this.shotGround(a.kind ? a : b));
    this.physics.add.collider(this.eShots, this.solids, (a, b) => this.eShotGround(a.kind ? a : b));
    this.physics.add.overlap(this.pShots, this.enemyGroup, (s, e) => this.shotHit(s, e));
    this.physics.add.overlap(this.pShots, this.lanterns, (s, l) => this.shotLantern(s, l));
    this.physics.add.overlap(this.eShots, this.playerGroup, (s, p) => this.eShotHit(s, p));
    this.physics.add.collider(this.pickups, this.solids);
    this.physics.add.overlap(this.playerGroup, this.pickups, (a, b) => { const pl = a.owner ? a : b, pk = a.owner ? b : a; this.collect(pl.owner, pk); });
    this.physics.add.overlap(this.pShots, this.mcrates, (s, c) => this.shotCrate(s, c));
    this.physics.add.overlap(this.pShots, this.eShots, (a, b) => { const bomb = a.kind === 'bomb' ? a : b.kind === 'bomb' ? b : null, shot = bomb === a ? b : a; if (bomb && shot.owner) this.defuse(bomb); });
    this.fx = this.add.graphics().setDepth(20);
    this.makeHud();
    if (isBoss) {
      crier(this, 'Catch thy breath... the Stamp Man approacheth!', 2600);
      this.time.delayedCall(3200, () => { this.boss = this.spawn('boss', 0.9, -60); });
    } else {
      crier(this, 'Act I: Boston Harbor!');
      this.waves = [];
      this.postIdx = 0; this.alarm = false;
    }
    this.events.once('shutdown', () => showTouch(false));
  }
  // ---- level building helpers ----
  addBlock(x, top, w, h, look) {
    const r = this.add.rectangle(x + w / 2, top + h / 2, w, h, 0, 0); this.physics.add.existing(r, true); this.blocks.push(r);
    const g = this.add.graphics().setDepth(3);
    // crates are 32px (2x2 tiles)
    if (look === 'crates') { for (let cx = x; cx < x + w; cx += 32) for (let cy = top; cy < top + h; cy += 32) this.add.image(cx + 16, cy + 16, (cx / 32 + cy / 32) % 4 ? 'crate' : 'teacrate').setDepth(3); }
    else if (look === 'hull') {
      g.fillStyle(0x5e3b20); g.fillRect(x, top, w, h); g.fillStyle(0x7a5230); for (let yy = top + 8; yy < top + h; yy += 14) g.fillRect(x, yy, w, 2);
      g.fillStyle(0xa8743f); g.fillRect(x, top, w, 6); g.fillStyle(0x2b1d14); for (let px = x + 80; px < x + w - 40; px += 180) g.fillCircle(px, top + 32, 6);
    } else if (look === 'brick') {
      g.fillStyle(0x9a4b3a); g.fillRect(x, top, w, h); g.fillStyle(0x7f3a2c); for (let yy = top + 10; yy < top + h; yy += 12) g.fillRect(x, yy, w, 2);
      g.fillStyle(0x3b2a1a); g.fillRect(x - 4, top, w + 8, 8);
      for (let wy = top + 28; wy < top + h - 36; wy += 52) for (let wx = x + 24; wx < x + w - 28; wx += 68) {
        g.fillStyle(0x2b1d14); g.fillRect(wx, wy, 24, 28); g.fillStyle(0xffd27f, 0.5); g.fillRect(wx + 4, wy + 4, 16, 20);
      }
    }
    return r;
  }
  stall(x, w, top = GY - 2 * T) { // a fishmonger's stall under a free-standing awning
    const g = this.add.graphics().setDepth(2.5);
    g.fillStyle(0x3b2a1a); g.fillRect(x + 4, top + 8, 6, GY - top - 8); g.fillRect(x + w - 10, top + 8, 6, GY - top - 8);
    g.fillStyle(0x8a5a34); g.fillRect(x + 8, GY - 20, w - 16, 20); g.fillStyle(0xa8743f); g.fillRect(x + 8, GY - 20, w - 16, 4);
    g.fillStyle(0xb8c4cc); g.fillRect(x + 20, GY - 26, 16, 6); g.fillRect(x + 44, GY - 26, 18, 6); g.fillStyle(0x8fb8d8); g.fillRect(x + 68, GY - 26, 12, 6);
  }
  postsUnder(x, w, top, bottom = GY) { const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a); g.fillRect(x + 8, top + 8, 6, bottom - top - 8); g.fillRect(x + w - 14, top + 8, 6, bottom - top - 8); }
  // A tea chest hanging from a cargo crane. Shoot (or swing at) the rope to drop it on whoever stands below.
  addHanger(x, beamY, crateBottom) {
    const g = this.add.graphics().setDepth(1.5);
    g.fillStyle(0x5e3b20); g.fillRect(x + 44, beamY - 8, 8, GY - beamY + 8); g.fillRect(x - 16, beamY - 8, 68, 8);
    g.lineStyle(2, 0x5e3b20); g.lineBetween(x + 48, beamY + 28, x + 16, beamY);
    const rope = this.add.graphics().setDepth(4);
    const crate = this.add.image(x, crateBottom - 16, 'teacrate').setDepth(4);
    const h = { x, top: beamY, bottom: crateBottom - 32, crateBottom, rope, crate, cut: false, sway: Math.random() * 6 };
    this.hangers.push(h); return h;
  }
  updateHangers() {
    const g = this.fx, t = this.time.now / 600;
    for (const h of this.hangers) {
      if (h.cut) continue;
      const off = Math.sin(t + h.sway) * 3;
      h.rope.clear(); h.rope.lineStyle(3, 0xc9b38a); h.rope.lineBetween(h.x, h.top, h.x + off, h.bottom);
      h.crate.x = h.x + off;
      // drop-zone marker so the chance is readable
      g.fillStyle(0x2b1d14, 0.25); g.fillEllipse(h.x, GY - 2, 44, 8);
      for (const s of this.pShots.getChildren()) {
        if (!s.active || !s.owner) continue;
        if (Math.abs(s.x - h.crate.x) < 18 && s.y > h.top && s.y < h.crateBottom - 4) { this.cutRope(h, s.owner); if (!s.spin) s.destroy(); break; }
      }
    }
  }
  cutRope(h, who) {
    if (h.cut) return; h.cut = true;
    h.rope.clear(); h.rope.lineStyle(3, 0xc9b38a); h.rope.lineBetween(h.x, h.top, h.x, h.top + 16);
    this.float(h.x, h.bottom - 8, 'SNAP!', '#ffffff');
    this.tweens.add({ targets: h.crate, x: h.x, y: GY - 16, angle: 20, duration: 260 + (GY - h.crateBottom), ease: 'Quad.In', onComplete: () => {
      const hit = this.enemies.filter(e => !e.dead && e.type !== 'boss' && Math.abs(e.spr.x - h.x) < 36 && e.spr.y > GY - 80);
      hit.forEach(e => { if (e.d.tory) e.flee(); else this.damageEnemy(e, 99, h.x, 0, who); });
      this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - h.x) < 40) { this.hitLantern(l); this.hitLantern(l); } });
      this.cameras.main.shake(90, 0.006); this.puff(h.x, GY - 12); this.puff(h.x + 16, GY - 20);
      this.float(h.x, GY - 60, hit.some(e => !e.d.tory) ? 'SPECIAL DELIVERY!' : Phaser.Utils.Array.GetRandom(['Tea overboard!', 'No taxation!']), '#ffd27f');
      this.addDollars(1, h.x, GY - 48, 0.35);
      this.tweens.add({ targets: h.crate, alpha: 0, scaleY: 0.3, y: GY - 4, duration: 300, onComplete: () => h.crate.destroy() });
    } });
  }
  ledgeUnder(b) { return this.ledges.find(l => Math.abs(l.body.top - b.bottom) < 3 && b.right > l.body.left && b.left < l.body.right); }
  // One-way ledges are 8px thick: jump up through them, stand on top, Down + Jump to drop through.
  addLedge(x, top, w, look = 'beam', draw = true) {
    const r = this.add.rectangle(x + w / 2, top + 4, w, 8, 0, 0); this.physics.add.existing(r, true);
    r.isLedge = true; r.bounce = look === 'awning'; this.ledges.push(r);
    if (draw) this.add.tileSprite(x, top, w, 8, look).setOrigin(0).setDepth(3);
    return r;
  }
  addBreakable(x, surface, key, tea) { const c = this.mcrates.create(x, surface - 16, key).setDepth(4); c.hp = tea ? 1 : 3; c.broken = false; c.tea = !!tea; return c; }
  buildSquare() {
    this.puddles = [];
    // Balconies on both sides at double-jump height (he can't climb them, and his charge passes under them),
    // plus a beam in the middle hung from the Custom House.
    this.addLedge(8, GY - 4 * T, 104); this.addLedge(W - 112, GY - 4 * T, 104);
    this.addLedge(160, GY - 7 * T, 160);
    const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a);
    [14, 98, W - 106, W - 20].forEach(x => g.fillRect(x, GY - 4 * T + 8, 6, 4 * T - 8));
    g.fillStyle(0x5e3b20); [172, 306].forEach(x => g.fillRect(x, 0, 3, GY - 7 * T));
    // The customs desk (phase 1). Low shots hit the desk; jump to reach him.
    const d = this.addBlock(320, GY - 2 * T, 72, 2 * T, null);
    const look = this.add.container(356, GY - T).setDepth(9);
    const dg = this.add.graphics(); dg.fillStyle(0x5e3b20); dg.fillRect(-36, -16, 72, 32); dg.fillStyle(0x8a5a34); dg.fillRect(-39, -20, 78, 6);
    dg.fillStyle(0x3b2a1a); dg.fillRect(-28, -8, 24, 18); dg.fillRect(4, -8, 24, 18);
    dg.fillStyle(0xf4efe2); dg.fillRect(-26, -27, 16, 7); dg.fillRect(8, -29, 14, 9); dg.fillStyle(0xc0392b); dg.fillRect(13, -27, 5, 5);
    look.add(dg); d.look = look; this.desk = d;
    // The clerk's platform he works from in phase 1: it lifts him so jump shots and balcony shots reach him over the desk.
    const dais = this.addBlock(400, GY - 2 * T, 72, 2 * T, null);
    const dl = this.add.graphics().setDepth(2.6);
    dl.fillStyle(0x5e3b20); dl.fillRect(400, GY - 2 * T, 72, 2 * T); dl.fillStyle(0xa8743f); dl.fillRect(400, GY - 2 * T, 72, 6);
    dl.fillStyle(0x3b2a1a); for (let x = 408; x < 468; x += 20) dl.fillRect(x, GY - 2 * T + 10, 12, 18);
    dais.look = dl; this.dais = dais;
  }
  buildDocks() {
    this.posts = [];
    for (const sec of this.plan) for (const p of sec.build(this, sec.x0)) this.posts.push({ x: p[1], g: [[p[0], 0, p[2], p[3]]] });
    this.posts.sort((a, b) => a.x - b.x);
    // signpost
    // (kept left of the phone's button cluster)
    const lw = this.levelW - 100, sign = this.add.graphics().setDepth(1); sign.fillStyle(0x5e3b20); sign.fillRect(lw - 100, GY - 68, 6, 68);
    sign.fillStyle(0xe8dcc0); sign.fillTriangle(lw - 132, GY - 80, lw - 36, GY - 80, lw - 20, GY - 66); sign.fillRect(lw - 132, GY - 80, 96, 28);
    txt(this, lw - 84, GY - 66, 'TOWN SQ.', 7, '#2b1d14', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0.5).setDepth(1);
  }
  drawBackground(isBoss) {
    const g = this.add.graphics().setScrollFactor(0).setDepth(-10);
    g.fillGradientStyle(0x8fb8d8, 0x8fb8d8, 0xf0d9a8, 0xf0d9a8, 1); g.fillRect(0, 0, W, H);
    const cl = this.add.graphics().setScrollFactor(0.15, 0.3).setDepth(-9); cl.fillStyle(0xffffff, 0.7);
    for (let i = 0; i < 10; i++) { const x = i * 340 + 80, y = 40 + (i * 37) % 70; cl.fillEllipse(x, y, 120, 28); cl.fillEllipse(x + 36, y - 12, 68, 28); }
    if (!isBoss) {
      // distant ships and the harbor water stay level with the dock when the camera climbs
      for (let i = 0; i < 9; i++) this.add.image(180 + i * 460, GY - 12, 'ship').setOrigin(0.5, 1).setScrollFactor(0.35, 1).setDepth(-8);
      this.water = this.add.tileSprite(0, GY - 48, W, 56, 'water').setOrigin(0).setScrollFactor(0, 1).setDepth(-7);
    } else {
      const b = this.add.graphics().setDepth(-6);
      const cols = [0x9a4b3a, 0x8a5a44, 0xa0603a, 0x7f4a3a];
      for (let i = 0; i < 4; i++) {
        const x = i * 120 + 5, h = 150 + (i % 2) * 25, y = GY - h;
        b.fillStyle(cols[i]); b.fillRect(x, y, 110, h);
        b.fillStyle(0x3b2a1a); b.fillTriangle(x - 5, y, x + 115, y, x + 55, y - 28);
        b.fillStyle(0xe8dcc0); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) b.fillRect(x + 12 + c * 34, y + 16 + r * 44, 16, 20);
      }
      b.fillStyle(0xf4efe2); b.fillRect(W / 2 - 58, GY - 200, 116, 20);
      txt(this, W / 2, GY - 190, 'CUSTOM HOUSE', 8, '#2b1d14', { stroke: '#f4efe2', strokeThickness: 0 }).setOrigin(0.5).setDepth(-5);
    }
  }
  makeHud() {
    this.hud = this.add.graphics().setScrollFactor(0).setDepth(290);
    this.hudTxt = RUN.players.map((p, i) => txt(this, i ? W - 8 : 8, 5, '', 8).setOrigin(i ? 1 : 0, 0).setScrollFactor(0).setDepth(291));
    this.itemIcons = RUN.players.map(() => []);
    this.throwIcons = RUN.players.map(c => Array.from({ length: TRADES[c.trade].throws }, () => this.add.image(0, 0, TRADES[c.trade].throwKey).setScrollFactor(0).setDepth(291)));
    RUN.players.forEach((p, i) => this.refreshIcons(i));
    this.moneyTxt = txt(this, W / 2, 5, '', 8, '#ffd27f').setOrigin(0.5, 0).setScrollFactor(0).setDepth(291);
    this.goTxt = txt(this, W - 20, H / 2, 'GO! →', 14, '#ffd27f').setOrigin(1, 0.5).setScrollFactor(0).setDepth(291).setVisible(false);
    if (this.stage === 'boss') this.bossTxt = txt(this, W / 2, H - 20, 'THE STAMP MAN', 7).setOrigin(0.5, 1).setScrollFactor(0).setDepth(291).setVisible(false);
  }

  refreshIcons(i) {
    this.itemIcons[i].forEach(o => o.destroy()); this.itemIcons[i] = [];
    const items = RUN.players[i].items.slice(-12), right = i === 1;
    items.forEach((k, j) => this.itemIcons[i].push(this.add.image(right ? W - 14 - j * 13 : 14 + j * 13, 74, 'i_' + k).setScale(0.7).setScrollFactor(0).setDepth(291)));
  }
  drawHud() {
    const g = this.hud; g.clear();
    this.players.forEach((p, i) => {
      const cfg = p.cfg, right = i === 1, x0 = right ? W - 8 : 8;
      this.hudTxt[i].setText(`P${i + 1} ${p.t.name.toUpperCase()}${p.downed ? ' - DOWN!' : ''}`);
      for (let h = 0; h < cfg.maxHp; h++) { g.fillStyle(h < cfg.hp ? 0xc0392b : 0x3a2a20); g.fillRect(right ? x0 - 8 - h * 10 : x0 + h * 10, 24, 8, 8); }
      const bw = 80, bx = right ? x0 - bw : x0, full = cfg.special >= 100;
      g.fillStyle(0x2b1d14); g.fillRect(bx, 35, bw, 6);
      g.fillStyle(full && Math.floor(this.time.now / 150) % 2 ? 0xffffff : 0xe0b030); g.fillRect(bx, 35, bw * cfg.special / 100, 6);
      // throw charges: bright = ready, dim with a filling bar = recharging
      for (let k = 0; k < p.t.throws; k++) {
        const ix = right ? x0 - 8 - k * 19 : x0 + 8 + k * 19, ready = k < p.throws, ic = this.throwIcons[i][k];
        g.fillStyle(ready ? 0xf4e2b8 : 0x2b1d14, ready ? 1 : 0.6); g.fillRect(ix - 8, 44, 16, 16);
        g.lineStyle(1, ready ? 0xffd27f : 0x6a5a4a); g.strokeRect(ix - 8, 44, 16, 16);
        ic.setPosition(ix, 52).setScale(0.8).setAlpha(ready ? 1 : 0.2);
        if (!ready && k === p.throws) { g.fillStyle(0xffd27f); g.fillRect(ix - 8, 61, 16 * p.throwT / (p.t.throwCd * cfg.cd), 3); }
      }
    });
    this.moneyTxt.setText(`$${Math.floor(RUN.dollars)} Continental`);
    if (this.boss && !this.boss.dead) {
      this.bossTxt.setVisible(true);
      g.fillStyle(0x2b1d14); g.fillRect(W / 2 - 126, H - 16, 252, 10);
      g.fillStyle(0xc0392b); g.fillRect(W / 2 - 125, H - 15, 250 * Math.max(0, this.boss.hp) / this.boss.maxHp, 8);
    } else if (this.bossTxt) this.bossTxt.setVisible(false);
    if (IS_TOUCH) {
      const b = document.querySelector('#btns [data-a=special]'); if (b) b.classList.toggle('ready', this.players[0].cfg.special >= 100);
      const tb = document.querySelector('#btns [data-a=secondary]'), lbl = 'THROW ' + this.players[0].throws;
      if (tb && tb.textContent !== lbl) tb.textContent = lbl;
    }
  }
  update(time, delta) {
    const dt = Math.min(delta / 1000, 0.05);
    this.players.forEach(p => p.update(dt));
    for (const p of this.players) if (p.downed) {
      const helper = this.players.find(q => !q.downed && Math.abs(q.x - p.x) < 56 && Math.abs(q.spr.y - p.spr.y) < 60);
      if (helper) { p.revive += dt; if (p.revive >= 1.2) p.reviveUp(); } else p.revive = Math.max(0, p.revive - dt);
    }
    if (!this.over && !this.done && this.players.every(p => p.downed)) {
      this.over = true; crier(this, 'Alas! The Revolution must wait...', 2200);
      this.time.delayedCall(2700, () => this.scene.start('End', { win: false }));
    }
    this.updateCamera(dt);
    const live = this.players.filter(p => !p.downed);
    this.enemies.forEach(e => e.update(dt, live));
    this.enemies = this.enemies.filter(e => !e.removed);
    this.rescueStragglers(dt);
    this.fx.clear();
    this.edgeWarnings();
    if (this.hangers.length) this.updateHangers();
    this.updateShots(dt);
    this.updatePickups(dt);
    this.updatePuddles(dt);
    this.updateMilitia(dt);
    this.updateCart(dt);
    this.bossContact();
    if (this.stage === 'docks') this.updateWaves();
    this.updateLanterns(dt);
    this.updateBubbles(dt);
    this.drawHud();
  }
  updateCamera(dt = 1 / 60) {
    const cam = this.cameras.main;
    const live = this.players.filter(p => !p.downed), ref = live.length ? live : this.players;
    if (this.levelW > W) {
      const ax = ref.reduce((s, p) => s + p.x, 0) / ref.length;
      const maxX = this.lock ? this.lockX : this.levelW - W;
      const target = Math.min(ax - W * 0.42, maxX);
      if (target > cam.scrollX) cam.scrollX = Math.min(target, cam.scrollX + 8);
      if (this.water) this.water.tilePositionX = cam.scrollX * 0.6 + this.time.now * 0.01;
    }
    // Vertical: follow the height you're standing at (not every jump), so climbing rigging or rooftops lifts the view.
    // The view rests on the dock while you're within 4 tiles of it, and never drops below the dock.
    if (this.stage === 'docks') {
      const tops = ref.map(p => p.spr.body.top), bots = ref.map(p => p.spr.body.bottom);
      let ty = Math.min(...ref.map(p => p.groundY)) - 176;
      ty = Math.min(ty, Math.min(...tops) - 28);          // a high jump stays in view
      ty = Math.max(ty, Math.max(...bots) + 24 - H);      // so does whoever is lowest
      ty = Phaser.Math.Clamp(ty, CAM_TOP, 0);
      cam.scrollY += (ty - cam.scrollY) * Math.min(1, dt * 5);
      if (Math.abs(ty - cam.scrollY) < 0.5) cam.scrollY = ty;
    } else cam.scrollY = 0;
    for (const p of this.players) p.spr.x = Phaser.Math.Clamp(p.spr.x, cam.scrollX + 12, cam.scrollX + W - 12);
  }
  // Is a point inside the camera view (shrunk by a margin)? Enemies only fire at you from on screen.
  inView(x, y, mx = 0, my = mx) {
    const cam = this.cameras.main;
    return x > cam.scrollX + mx && x < cam.scrollX + W - mx && y > cam.scrollY + my && y < cam.scrollY + H - my;
  }
  // Spawns never land on top of a player: nudge a spawn point at least `gap` px from every standing player.
  safeX(x, gap = 72) {
    const cam = this.cameras.main, live = this.players.filter(p => !p.downed);
    const ok = v => live.every(p => Math.abs(p.x - v) >= gap);
    if (ok(x)) return x;
    const near = live.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a));
    const side = x < near.x ? -1 : 1;
    for (const d of [gap, -gap, 2 * gap, -2 * gap, 3 * gap, -3 * gap]) {
      const v = Phaser.Math.Clamp(near.x + side * d, Math.max(12, cam.scrollX - W), Math.min(this.levelW - 12, cam.scrollX + 2 * W));
      if (ok(v)) return v;
    }
    return x;
  }
  updateWaves() {
    const cam = this.cameras.main;
    if (this.lock && this.lock.pending === 0 && this.lock.members.every(e => e.gone)) { this.lock = null; if (this.waveIdx < this.waves.length) this.showGo(); }
    while (!this.lock && this.waveIdx < this.waves.length && cam.scrollX >= this.waves[this.waveIdx].at) {
      const w = this.waves[this.waveIdx++];
      const lock = w.lock ? { members: [], pending: w.spawn.length } : null;
      if (lock) { this.lock = lock; this.lockX = cam.scrollX; }
      w.spawn.forEach(([t, f, d = 0]) => {
        this.pendingSpawns++;
        this.time.delayedCall(d * 1000, () => {
          this.pendingSpawns--; if (lock) lock.pending--;
          if (this.done || this.over) return;
          const e = this.spawn(t, f); if (lock) lock.members.push(e);
        });
      });
    }
    if (this.posts) this.updatePosts();
    this.updateTrickle();
    const exit = this.players.find(p => !p.downed && p.x >= this.levelW - 60);
    if (!this.done && !this.over && exit) {
      this.done = true; this.players.forEach(p => { p.invuln = 99; });
      this.addDollars(2, exit.x - 40, exit.spr.y - 40);
      crier(this, 'Onward to the town square!', 1600);
      this.cameras.main.fadeOut(1800, 31, 26, 23);
      this.time.delayedCall(2100, () => this.scene.start('Upgrade'));
    }
  }
  rescueStragglers(dt) {
    // Safety net: an enemy stuck off-screen, inside scenery or below the dock is put back where players can reach it.
    const cam = this.cameras.main;
    for (const e of this.enemies) {
      if (e.dead || e.gone || e.type === 'boss' || !e.aware) continue;
      const sp = e.spr;
      const out = sp.y > GY + 8 || sp.x < cam.scrollX - 60 || sp.x > cam.scrollX + W + 60;
      const still = Math.abs(sp.body.velocity.x) < 1 && (e.state === 'walk' || e.state === 'arrive') && (sp.x < cam.scrollX + 16 || sp.x > cam.scrollX + W - 16);
      e.stuckT = (out || still) ? (e.stuckT || 0) + dt : 0;
      const jammed = e.wantVx && Math.abs(sp.body.velocity.x) < 2 && Math.abs(sp.body.velocity.y) < 2 && e.type !== 'cannon';
      e.jamT = jammed ? (e.jamT || 0) + dt : 0;
      // put back in from above the view, never on top of a player
      if (e.jamT > 3) {
        const p = this.players.find(q => !q.downed) || this.players[0], side = sp.x < p.x ? -1 : 1;
        sp.setPosition(this.safeX(Phaser.Math.Clamp(p.x + side * 200, cam.scrollX + 32, cam.scrollX + W - 32)), cam.scrollY - 30); sp.body.setVelocity(0, 0); e.jamT = 0;
      }
      if (out && sp.y > GY + 8 || e.stuckT > 2) {
        sp.setPosition(this.safeX(Phaser.Math.Clamp(sp.x, cam.scrollX + 48, cam.scrollX + W - 48)), cam.scrollY - 30); sp.body.setVelocity(0, 0); e.stuckT = 0;
      }
    }
    // Last resort: if a locked wave or the final screen has had no reachable enemy for 5s, move on anyway.
    if (this.stage !== 'docks' || this.done) return;
    const waiting = !!this.lock && this.pendingSpawns === 0;
    const visible = this.enemies.some(e => !e.gone && e.spr.x > cam.scrollX - 20 && e.spr.x < cam.scrollX + W + 20);
    this.quietT = waiting && !visible ? (this.quietT || 0) + dt : 0;
    if (this.quietT > 5) {
      this.quietT = 0;
      this.enemies.forEach(e => { if (!e.gone) { e.gone = true; e.dead = true; e.cleanup(0); } });
    }
  }
  edgeWarnings() {
    // A red arrow at the left edge when a Light Bob is sneaking up from behind.
    const cam = this.cameras.main, g = this.fx;
    if (Math.floor(this.time.now / 180) % 2) return;
    for (const e of this.enemies) {
      if (e.dead || e.type !== 'lightbob' || e.spr.x > cam.scrollX + 8) continue;
      const x = cam.scrollX + 6, y = Phaser.Math.Clamp(e.spr.y, cam.scrollY + 90, cam.scrollY + H - 20);
      g.fillStyle(0xc0392b, 0.9); g.fillTriangle(x, y, x + 16, y - 11, x + 16, y + 11);
    }
  }
  sectionAt(x) { return this.plan && (this.plan.find(sec => x >= sec.x0 && x < sec.x1) || this.plan[this.plan.length - 1]); }
  updateTrickle() {
    // A steady stream of stragglers between set waves, so there's never dead air.
    if (this.done || this.over || !this.plan) return;
    const lead = Math.max(...this.players.filter(p => !p.downed).map(p => p.x).concat([0]));
    const sec = this.sectionAt(lead);
    // The first Light Bob is introduced alone, the first time you reach the twist.
    if (sec.lightbobIntro && !this.lbIntroDone) {
      const cam = this.cameras.main, busy = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && e.type !== 'cannon' && e.spr.x > cam.scrollX - 40 && e.spr.x < cam.scrollX + W + 40);
      if (!busy) { this.lbIntroDone = true; this.lbIntroT = 8; this.spawn('lightbob', -0.05); }
    }
    if (this.lbIntroT > 0) { this.lbIntroT -= this.game.loop.delta / 1000; if (this.enemies.some(e => !e.dead && e.type === 'lightbob')) return; }
    if (!this.alarm) return;
    // Rest beats: reinforcements stop, so the next wave feels like a wave.
    if (sec.rest || !sec.mix) {
      // Off-screen stragglers lose track of you, so a rest beat is actually restful.
      if (sec.rest) { const cam = this.cameras.main; this.enemies.forEach(e => { if (!e.dead && !e.gone && e.type !== 'cannon' && !e.d.tory && (e.spr.x < cam.scrollX - 80 || e.spr.x > cam.scrollX + W + 80)) { e.gone = true; e.dead = true; e.cleanup(0); } }); }
      this.trickleT = Math.max(this.trickleT, 2.5); return;
    }
    this.trickleT -= this.game.loop.delta / 1000;
    if (this.trickleT > 0) return;
    this.trickleT = 2.4 + Math.random() * 1.6;
    const cap = 4 + 2 * (RUN.players.length - 1);
    if (this.enemies.filter(e => !e.gone).length >= cap) return;
    let r = Math.random(), type = 'regular';
    for (const [k, p] of Object.entries(sec.mix)) { if (r < p) { type = k; break; } r -= p; }
    this.spawn(type, type === 'lightbob' ? -0.05 : 1.08);
  }
  showGo() { this.goTxt.setVisible(true).setAlpha(1); this.tweens.add({ targets: this.goTxt, alpha: 0.2, yoyo: true, repeat: 3, duration: 250, onComplete: () => this.goTxt.setVisible(false) }); }
  // Reinforcements drop in from just above the view (or walk in from off screen), away from players.
  spawn(type, frac, y = null) {
    const cam = this.cameras.main;
    const x = Phaser.Math.Clamp(this.safeX(cam.scrollX + frac * W), 12, this.levelW - 12);
    const e = new Enemy(this, type, x, y === null ? cam.scrollY - 40 : y); this.enemies.push(e); return e;
  }

  // --- player attacks ---
  shoot(owner, kind, x, y, vx, vy, o = {}) {
    const s = this.pShots.create(x, y, kind); s.setDepth(9);
    s.body.allowGravity = !!o.grav; s.setVelocity(vx, vy);
    Object.assign(s, { kind, owner, dmg: o.dmg || 1, pierce: o.pierce || 1, life: o.life || 1, impact: o.impact || 0, burst: !!o.burst, spin: !!o.spin, hitSet: new Set() });
    if (o.bounce) s.setBounce(o.bounce);
    return s;
  }
  melee(p, cx, cy, w, h, dmg, knock) {
    const r = new Phaser.Geom.Rectangle(cx - w / 2, cy - h / 2, w, h), I = Phaser.Geom.Intersects.RectangleToRectangle;
    let hit = false;
    for (const e of this.enemies) {
      if (e.dead || !I(r, bodyRect(e.spr))) continue;
      if (e.d.tory) { if (Math.random() < 0.4) this.say(e.spr, 'Hmph!', 0.6); continue; }
      this.damageEnemy(e, dmg, p.x, knock, p); hit = true;
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && I(r, bodyRect(l))) { this.hitLantern(l); hit = true; } });
    (this.hangers || []).forEach(h => { if (!h.cut && I(r, new Phaser.Geom.Rectangle(h.x - 16, h.top, 32, h.crateBottom - h.top))) { this.cutRope(h, p); hit = true; } });
    this.eShots.getChildren().slice().forEach(s => { if ((s.kind === 'ball' || s.kind === 'paper') && I(r, bodyRect(s))) { this.float(s.x, s.y, 'PING!', '#ffffff'); s.destroy(); } });
    if (hit) this.puff(cx + p.face * 12, cy);
  }
  // The up-close swing reaches about a body length in front of you.
  swingRect(p) { const sp = p.spr; return new Phaser.Geom.Rectangle(p.face > 0 ? sp.x - 8 : sp.x - 52, sp.y - 32, 60, 64); }
  meleeTarget(p) {
    const sp = p.spr, r = this.swingRect(p), I = Phaser.Geom.Intersects.RectangleToRectangle;
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      if (e.dead || e.d.tory || (e.type === 'boss' && e.state === 'intro') || !I(r, bodyRect(e.spr))) continue;
      const d = Math.abs(e.spr.x - sp.x); if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  meleeKill(p, e) {
    const sp = p.spr;
    this.time.delayedCall(50, () => {
      if (!sp.active || e.dead) return;
      this.damageEnemy(e, e.type === 'boss' ? 6 * p.cfg.dmg : e.hp + 99, p.x, 400, p);
      this.float(e.spr.x, e.spr.y - 28, Phaser.Utils.Array.GetRandom(p.cfg.trade === 'blacksmith' ? ['CLANG!', 'BONK!'] : ['WHACK!', 'THWAP!']), '#ffffff');
      this.puff(e.spr.x, e.spr.y);
      this.cameras.main.shake(60, 0.004);
    });
    // a swing also knocks musket balls out of the air
    const r = this.swingRect(p);
    this.eShots.getChildren().slice().forEach(s => {
      if (!Phaser.Geom.Intersects.RectangleToRectangle(r, bodyRect(s))) return;
      if (s.kind === 'ball' || s.kind === 'paper') { this.float(s.x, s.y, 'PING!', '#ffffff'); s.destroy(); }
      else if (s.kind === 'bomb') this.defuse(s);
    });
  }
  noise(x, r) { for (const e of this.enemies) if (!e.aware && !e.dead && Math.abs(e.spr.x - x) < r) e.alert(); }
  onAlarm() { if (!this.alarm) { this.alarm = true; this.trickleT = 4; } }
  spawnIdle(type, x, activity, surface = GY) {
    const e = new Enemy(this, type, x, surface - EDEF[type].bh / 2 - 1); this.enemies.push(e);
    if (type === 'tory') { e.state = 'signal'; e.face = -1; e.placeLantern(); e.aware = false; e.activity = 'pamphlet'; e.idleT = 0; }
    else e.setIdle(activity);
    return e;
  }
  updatePosts() {
    const cam = this.cameras.main;
    while (this.postIdx < this.posts.length && this.posts[this.postIdx].x < cam.scrollX + W + 160) {
      const p = this.posts[this.postIdx++];
      let cardFace = this.cardFace || 1;
      p.g.forEach(([type, dx, act, y]) => { const e = this.spawnIdle(type, p.x + dx, act || 'sentry', y); if (act === 'cards') { e.face = cardFace; cardFace = -cardFace; } });
      this.cardFace = cardFace;
    }
  }
  defuse(b) { if (!b.active) return; this.float(b.x, b.y - 16, 'Fizzle!', '#ffffff'); this.puff(b.x, b.y); b.destroy(); }
  spark(x, y) { const c = this.add.image(x, y, 'rivet').setDepth(15).setTint(0xffe08a); this.tweens.add({ targets: c, alpha: 0, scale: 0.3, duration: 120, onComplete: () => c.destroy() }); }
  // Redcoat quips are a treat: at most QUIP_BUDGET per level, spaced well apart.
  quipReady(chance = 0.35) { const now = this.time.now; if (this.quipsLeft <= 0 || now - this.lastQuip < 20000 || Math.random() > chance) return false; this.lastQuip = now; this.quipsLeft--; return true; }
  meleeCrate(p) {
    const sp = p.spr;
    return this.mcrates.getChildren().find(c => !c.broken && Math.abs(c.y - sp.y) < 44 && (p.face > 0 ? c.x - sp.x : sp.x - c.x) > -12 && Math.abs(c.x - sp.x) < 52);
  }
  shotCrate(s, c) {
    if (!s.active || c.broken) return;
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    this.hitMCrate(c, 1); s.destroy();
  }
  hitMCrate(c, dmg) {
    if (c.broken) return;
    c.hp -= dmg; c.setTintFill(0xffffff); this.time.delayedCall(60, () => c.active && c.clearTint());
    if (c.hp > 0) return;
    c.broken = true; c.body.enable = false; this.puff(c.x, c.y); this.puff(c.x + 12, c.y - 8);
    if (c.tea) {
      this.tweens.add({ targets: c, x: c.x + 60, y: c.y - 60, angle: 300, alpha: 0, duration: 600, ease: 'Quad.Out', onComplete: () => c.destroy() });
      this.float(c.x, c.y - 24, Phaser.Utils.Array.GetRandom(['Tea overboard!', 'SPLASH!', 'No taxation!']), '#ffffff');
      this.addDollars(1, c.x, c.y - 48, 0.3);
      return;
    }
    this.tweens.add({ targets: c, alpha: 0, scaleY: 0.3, y: c.y + 12, duration: 250, onComplete: () => c.destroy() });
    const r = Math.random();
    if (r < 0.25) { this.float(c.x, c.y - 24, 'Loot!', '#ffd27f'); this.spawnPickup(c.x, c.y - 12, Phaser.Utils.Array.GetRandom(itemPool())); }
    else if (r < 0.6) {
      // a napping Redcoat pops out of the crate (on the far side from whoever smashed it)
      const near = this.players.filter(p => !p.downed).sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0];
      const ex = near && Math.abs(near.x - c.x) < 40 ? near.x + Math.sign(c.x - near.x || 1) * 40 : c.x;
      const e = new Enemy(this, 'regular', ex, c.y - 30); this.enemies.push(e); e.cool = 1.5;
      this.say(e.spr, 'wait is it teatime rn?', 1.4);
      if (this.lock) this.lock.members.push(e);
    } else { this.float(c.x, c.y - 24, "It's just tea.", '#ffffff'); this.addDollars(1, c.x, c.y - 48); }
  }
  maybeDrop(e) {
    if (e.d.tory || this.done) return;
    const chance = (e.type === 'grenadier' ? 0.03 : 0.012) * RUN.dropMul;
    if (Math.random() < chance) { this.spawnPickup(e.spr.x, e.spr.y - 16, Phaser.Utils.Array.GetRandom(itemPool())); return; }
    // snacks: food heals, coffee/tea fills the special meter
    if (Math.random() < (e.type === 'grenadier' ? 0.12 : 0.07)) {
      const hurt = this.players.some(p => !p.downed && p.cfg.hp < p.cfg.maxHp), r = Math.random();
      const key = r < (hurt ? 0.6 : 0.35) ? (Math.random() < 0.8 ? 'f_cake' : 'f_turkey') : (Math.random() < 0.6 ? 'f_coffee' : 'f_tea');
      this.spawnPickup(e.spr.x, e.spr.y - 16, key);
    }
  }
  spawnPickup(x, y, key) {
    const pk = this.pickups.create(x, y, 'i_' + key); pk.setDepth(12); pk.key = key; pk.life = 14;
    pk.body.setVelocity(Phaser.Math.Between(-60, 60), -320); pk.body.setBounce(0.3); pk.body.setDragX(240);
    pk.snack = !!SNACKS[key];
    if (pk.snack) pk.deco = [this.add.image(x, y, 'plate').setDepth(11)];
    else {
      pk.setScale(1.25);
      pk.deco = [this.add.image(x, y, 'lootbeam').setOrigin(0.5, 1).setDepth(10), this.add.image(x, y, 'glow').setDepth(11).setScale(1.4),
        this.add.image(x, y, 'sparkle').setDepth(13), this.add.image(x, y, 'sparkle').setDepth(13)];
    }
    return pk;
  }
  updatePickups(dt) {
    for (const pk of this.pickups.getChildren().slice()) {
      pk.life -= dt; const t = this.time.now;
      if (pk.snack) pk.deco[0].setPosition(pk.x, pk.body.bottom);
      else {
        const [beam, glow, s1, s2] = pk.deco, a = t / 260;
        beam.setPosition(pk.x, pk.body.bottom).setAlpha(0.7 + Math.sin(t / 200) * 0.3);
        glow.setPosition(pk.x, pk.y).setScale(1.4 + Math.sin(t / 150) * 0.2);
        s1.setPosition(pk.x + Math.cos(a) * 18, pk.y + Math.sin(a) * 12).setAlpha(0.5 + 0.5 * Math.sin(t / 90));
        s2.setPosition(pk.x - Math.cos(a) * 18, pk.y - Math.sin(a) * 12).setAlpha(0.5 + 0.5 * Math.cos(t / 90));

      }
      if (pk.life < 3) { const al = Math.floor(pk.life * 8) % 2 ? 0.3 : 1; pk.setAlpha(al); pk.deco.forEach(d => d.setAlpha(al)); }
      if (pk.life <= 0) { pk.deco.forEach(d => d.destroy()); pk.destroy(); }
    }
  }
  collect(p, pk) {
    if (!pk.active || p.downed) return;
    const key = pk.key; pk.deco.forEach(d => d.destroy()); pk.destroy();
    const f = SNACKS[key];
    if (f) {
      const c = p.cfg;
      if (f.hp) c.hp = Math.min(c.maxHp, c.hp + f.hp);
      if (f.special) c.special = Math.min(100, c.special + f.special);
      this.float(p.x, p.spr.y - 32, f.label, f.hp ? '#7fe07f' : '#ffd27f');
      return;
    }
    this.giveItem(p, key);
  }
  giveItem(p, key) {
    const it = ITEMS[key]; it.fn(p.cfg); p.cfg.items.push(key);
    const isNew = discover(key);
    this.refreshIcons(p.idx);
    this.itemBanner(key, isNew);
  }
  itemBanner(key, isNew) {
    if (this.banner) this.banner.destroy();
    const it = ITEMS[key], c = this.banner = this.add.container(W / 2, 90).setScrollFactor(0).setDepth(295);
    const bg = this.add.rectangle(0, 0, 312, isNew ? 50 : 40, 0xe8dcc0).setStrokeStyle(2, 0x7a5230);
    const icon = this.add.image(-140, 0, 'i_' + key).setScale(1.25);
    const t1 = txt(this, -125, isNew ? -16 : -11, it.name, 10, '#2b1d14', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0, 0.5);
    const t2 = txt(this, -125, isNew ? 1 : 8, it.desc, 7, '#5a3a22', { stroke: '#e8dcc0', strokeThickness: 0, wordWrap: { width: 275 }, align: 'left' }).setOrigin(0, 0.5);
    c.add([bg, icon, t1, t2]);
    if (isNew) c.add(txt(this, -125, 18, 'NEW! Added to the Almanac', 7, '#c0392b', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0, 0.5));
    c.setAlpha(0); this.tweens.add({ targets: c, alpha: 1, duration: 150 });
    this.time.delayedCall(2800, () => { if (c.active) this.tweens.add({ targets: c, alpha: 0, duration: 300, onComplete: () => c.destroy() }); });
  }
  ember(x, y) { const c = this.add.image(x + Phaser.Math.Between(-8, 8), y, 'rivet').setDepth(15); this.tweens.add({ targets: c, y: y - 20, alpha: 0, duration: 400, onComplete: () => c.destroy() }); }
  teaSpill(x, y, owner) {
    const c = this.add.image(x, y, 'dust').setDepth(15).setTint(0x9b6b43).setScale(2); this.tweens.add({ targets: c, scale: 4, alpha: 0, duration: 350, onComplete: () => c.destroy() });
    this.float(x, y - 32, 'SCALDED!', '#ffb347');
    for (const e of this.enemies) if (!e.dead && !e.d.tory && Math.abs(e.spr.x - x) < 60 && Math.abs(e.spr.y - y) < 48) this.damageEnemy(e, 2 * owner.cfg.dmg, x, 60, owner, false);
  }
  makeMilitia() {
    const sp = this.physics.add.sprite(60, GY - 20, 'militia'); sp.setDepth(9); setupBody(sp, PLAYER_BODY.bw, PLAYER_BODY.bh);
    this.physics.add.collider(sp, this.solids);
    this.physics.add.collider(sp, this.ledges, null, (a, b) => { const o = a.isLedge ? b : a, l = a.isLedge ? a : b; return o.body.velocity.y >= 0 && o.body.bottom - o.body.deltaY() <= l.body.top + 3; });
    this.militia = { spr: sp, cd: 1.2, face: 1 };
    this.time.delayedCall(800, () => this.say(sp, 'Lesser Puddington stand up!', 1.4));
  }
  updateMilitia(dt) {
    const m = this.militia; if (!m) return;
    const lead = this.players.find(p => !p.downed) || this.players[0], sp = m.spr, b = sp.body, cam = this.cameras.main;
    const dx = lead.x - lead.face * 44 - sp.x;
    b.setVelocityX(Math.abs(dx) > 12 ? Math.sign(dx) * Math.min(280, Math.abs(dx) * 4) : 0);
    if ((b.blocked.down || b.touching.down) && (b.blocked.left || b.blocked.right || lead.spr.y < sp.y - 48)) b.setVelocityY(-560);
    if (Math.abs(lead.x - sp.x) > 240 || lead.spr.y < sp.y - 140) sp.setPosition(lead.x - lead.face * 36, lead.spr.y - 20);
    sp.x = Phaser.Math.Clamp(sp.x, cam.scrollX + 12, cam.scrollX + W - 12);
    m.cd -= dt;
    let tgt = null, best = 400;
    for (const e of this.enemies) { if (e.dead || e.d.tory) continue; const d = Math.abs(e.spr.x - sp.x); if (d < best && Math.abs(e.spr.y - sp.y) < 60 && this.inView(e.spr.x, e.spr.y)) { best = d; tgt = e; } }
    if (tgt) {
      m.face = tgt.spr.x < sp.x ? -1 : 1;
      if (m.cd <= 0) { m.cd = 1.1; this.shoot(lead, 'mball', sp.x + m.face * 16, sp.y - 4, m.face * 600, 0, { dmg: 1.5, life: 0.9 }); this.puff(sp.x + m.face * 20, sp.y - 4); }
    } else m.face = lead.face;
    sp.setFlipX(m.face < 0);
  }
  updateCart(dt) {
    if (!this.cart) return;
    this.shopCd -= dt;
    const near = !this.done && !this.over && this.players.find(p => !p.downed && Math.abs(p.x - this.cart.x) < 56 && p.spr.body.blocked.down);
    const hot = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && this.inView(e.spr.x, e.spr.y));
    this.cartPrompt.setVisible(!!near).setText(hot ? 'Not while there\'s shooting!' : IS_TOUCH ? 'Tap SHOP' : RUN.players.length > 1 ? 'E / Enter: Shop' : 'E: Shop');
    showActButton(!!near && !hot, 'SHOP');
    if (!near || hot || this.shopCd > 0) return;
    if (this.players.some(p => !p.downed && Math.abs(p.x - this.cart.x) < 56 && p.lastAct)) {
      this.players.forEach(p => { p.lastAct = false; });
      showActButton(false);
      this.scene.launch('Shop', { who: near.idx });
      this.scene.pause();
    }
  }
  ironDrop(p) {
    this.cameras.main.shake(140, 0.01); this.noise(p.x, 280);
    const fy = p.spr.body.bottom - 8;
    [-1, 1].forEach(d => { const du = this.add.image(p.x, fy, 'dust').setDepth(12); this.tweens.add({ targets: du, x: p.x + d * 92, scale: 2.2, alpha: 0, duration: 300, onComplete: () => du.destroy() }); });
    for (const e of this.enemies) {
      if (e.dead || e.d.tory) continue;
      if (Math.abs(e.spr.x - p.x) < 116 && Math.abs(e.spr.y - p.spr.y) < 64) {
        this.damageEnemy(e, 2 * p.cfg.dmg, p.x, 280, p); if (!e.dead) e.stun = e.type === 'boss' ? 0.4 : 1.3;
      }
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - p.x) < 80 && Math.abs(l.y - p.spr.y) < 64) this.hitLantern(l); });
    this.mcrates.getChildren().forEach(c => { if (!c.broken && Math.abs(c.x - p.x) < 80 && Math.abs(c.y - p.spr.y) < 64) this.hitMCrate(c, 3); });
  }
  shotGround(s) {
    if (!s.active) return;
    if (s.kind === 'coin' || s.kind === 'rivet' || s.kind === 'mball') { s.destroy(); }
    else if (s.kind === 'purse') this.burst(s);
    else if (s.impact) this.impactShot(s);
  }
  shotHit(s, eSpr) {
    if (!s.active) return; const e = eSpr.e;
    if (!e || e.dead || s.hitSet.has(e)) return;
    if (e.d.tory) { s.hitSet.add(e); if (Math.random() < 0.3) this.say(e.spr, 'Hmph!', 0.6); return; }
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    s.hitSet.add(e); this.damageEnemy(e, s.dmg, s.x, s.kind === 'shoe' ? 180 : 80, s.owner);
    if (--s.pierce <= 0) s.destroy();
  }
  shotLantern(s, l) {
    if (!s.active || l.broken) return;
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    this.hitLantern(l); s.destroy();
  }
  impactShot(s) {
    const x = s.x, y = s.y, r = s.impact, dmg = s.dmg, owner = s.owner, kind = s.kind; s.destroy();
    this.boom(x, y, r);
    if (kind === 'anvil') this.cameras.main.shake(120, 0.012);
    for (const e of this.enemies) {
      if (e.dead || e.d.tory) continue;
      const b = bodyRect(e.spr);
      if (Math.abs(b.centerX - x) < r + b.width / 2 && Math.abs(b.centerY - y) < r + b.height / 2) this.damageEnemy(e, dmg, x, 240, owner);
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - x) < r + 8 && Math.abs(l.y - y) < r + 16) { this.hitLantern(l); this.hitLantern(l); } });
    this.mcrates.getChildren().forEach(c => { if (!c.broken && Math.abs(c.x - x) < r + 16 && Math.abs(c.y - y) < r + 16) this.hitMCrate(c, 3); });
    if (kind === 'bag') for (let i = 0; i < 3; i++) this.shoot(owner, 'coin', x, y - 8, Phaser.Math.Between(-240, 240), Phaser.Math.Between(-377, -226), { dmg: owner.cfg.dmg, grav: true, life: 0.9 });
  }
  burst(s) {
    const x = s.x, y = s.y, owner = s.owner, dmg = s.dmg; s.destroy();
    this.puff(x, y);
    for (let i = 0; i < 8; i++) { const a = -Math.PI * (0.1 + 0.8 * i / 7); this.shoot(owner, 'coin', x, y - 6, Math.cos(a) * 400, Math.sin(a) * 415, { dmg, grav: true, life: 1, pierce: 1 }); }
  }
  damageEnemy(e, dmg, fromX, knock, owner, proc = true) {
    if (e.dead) return;
    const sp = e.spr, oc = owner && owner.cfg;
    if (!e.aware) {
      // Surprise! The first hit on a guard who hasn't noticed you lands hard.
      if (e.type !== 'boss' && !e.d.tory) { dmg *= 3; this.float(sp.x, sp.y - 40, 'SURPRISE!', '#ffd27f'); }
      e.alert();
    }
    if (proc && oc) {
      if (oc.crit && Math.random() < oc.crit) { dmg *= 2; this.float(sp.x, sp.y - 36, 'CRIT!', '#ffd27f'); }
      if (oc.burn) { e.burn = 2; e.burnLv = oc.burn; e.burnOwner = owner; }
    }
    if (e.type === 'boss' && e.bossDmgMul) {
      const m = e.bossDmgMul(); dmg *= m;
      if (m < 1) { sp.setTintFill(0x888888); this.time.delayedCall(60, () => sp.active && sp.clearTint()); if (m === 0) return; }
    }
    e.hp -= dmg;
    sp.setTintFill(0xffffff); this.time.delayedCall(60, () => { if (sp.active && !e.dead) { sp.clearTint(); if (e.state === 'aim') sp.setTint(0xffdddd); if (e.state === 'windup') sp.setTint(0xff9999); } });
    if (e.type !== 'boss' && knock) { sp.body.setVelocityX(Math.sign(sp.x - fromX || 1) * knock); e.knockT = 0.15; }
    if (owner && !owner.downed) owner.cfg.special = Math.min(100, owner.cfg.special + Math.min(dmg, 4) * owner.t.meter * owner.cfg.meter);
    if (e.hp <= 0) { e.die(); if (owner && owner.onKill) owner.onKill(); }
    else if (proc && oc && oc.tea && Math.random() < oc.tea) this.teaSpill(sp.x, sp.y, owner);
  }
  hitLantern(l) {
    if (l.broken) return;
    l.hp--; l.setTintFill(0xffffff); this.time.delayedCall(60, () => l.active && l.clearTint());
    if (l.hp > 0) return;
    l.broken = true; l.body.enable = false; l.setTexture('lanternx');
    this.float(l.x, l.y - 12, 'SMASH!', '#ffd27f');
    this.tweens.add({ targets: l, y: l.y + 20, angle: 120, duration: 400, ease: 'Bounce.Out' });
    if (l.owner) l.owner.flee();
  }
  updateLanterns(dt) {
    const g = this.fx;
    for (const l of this.lanterns.getChildren()) {
      if (l.broken || this.done || (l.owner && !l.owner.aware)) continue;
      l.charge += dt / 6;
      l.setTexture(l.charge > 0.12 && (l.charge > 0.6 || Math.random() < 0.7) ? 'lanternlit' : 'lantern');
      g.fillStyle(0x2b1d14); g.fillRect(l.x - 26, l.y - 28, 52, 8);
      g.fillStyle(l.charge > 0.75 && Math.floor(this.time.now / 120) % 2 ? 0xffffff : 0xffb347); g.fillRect(l.x - 24, l.y - 26, 48 * Math.min(1, l.charge), 4);
      if (l.charge >= 1) {
        l.charge = 0;
        if (l.owner) this.say(l.owner.spr, 'over here besties!', 1.2);
        const add = [this.spawn('regular', 1.08), this.spawn('regular', 1.2)];
        if (this.lock) this.lock.members.push(...add);
      }
    }
  }
  // --- enemy attacks ---
  eshoot(kind, x, y, vx, vy, o = {}) {
    const s = this.eShots.create(x, y, kind); s.setDepth(9);
    s.body.allowGravity = !!o.grav; s.setVelocity(vx, vy);
    Object.assign(s, { kind, life: o.life || 3, spin: !!o.spin, landed: false, fuse: 0 });
    if (vx < 0) s.setFlipX(true);
    // hitboxes are much smaller than the glowing art, so near-misses feel fair
    if (kind === 'ball') { s.setFlipX(false); s.setRotation(Math.atan2(vy, vx)); s.body.setSize(10, 10, false); s.body.setOffset(vx < 0 ? 4 : 18, 4); }
    else if (kind === 'cball') { s.body.setSize(16, 16, false).setOffset(6, 6); }
    else if (kind === 'bomb') { s.body.setSize(18, 18, false).setOffset(5, 8); }
    else if (kind === 'paper') { s.body.setSize(20, 16, false).setOffset(6, 5); }
    else if (kind === 'wave') { s.body.setSize(26, 14, false).setOffset(3, 4); }
    return s;
  }
  eShotGround(s) {
    if (!s.active) return;
    if (s.kind === 'bomb') { if (!s.landed) { s.landed = true; s.fuse = 1.0; s.setVelocity(0, 0); s.body.allowGravity = false; s.landX = s.x; s.landY = s.body.bottom; } }
    else if (s.kind !== 'wave') { this.puff(s.x, s.y); s.destroy(); }
  }
  eShotHit(s, pSpr) {
    const p = pSpr.owner;
    if (!s.active || p.downed || p.invuln > 0) return;
    if (s.kind === 'bomb') return this.explode(s);
    p.hurt(1); if (s.kind !== 'wave') s.destroy();
  }
  explode(s) {
    const x = s.x, y = s.y; s.destroy(); this.boom(x, y, BOMB_R); this.cameras.main.shake(90, 0.006);
    for (const p of this.players) if (!p.downed && Math.abs(p.x - x) < BOMB_R && Math.abs(p.spr.y - y) < BOMB_R) p.hurt(1);
  }
  bossSlam(e) {
    this.cameras.main.shake(250, 0.02); this.puff(e.spr.x - 24, GY - 8); this.puff(e.spr.x + 24, GY - 8);
    if (e.phase === 3) this.puddles.push({ x: e.spr.x + e.face * 40, t: 6 });
    [-1, 1].forEach(d => this.eshoot('wave', e.spr.x + d * 28, GY - 9, d * 240, 0, { life: 2.6 }));
  }
  setBossPhase(n) {
    this.bossPhase = n;
    if (this.bossTxt) this.bossTxt.setText('THE STAMP MAN: ' + ['', 'Paperwork', 'Collections', 'Final Notice'][n]);
    if (n > 1) crier(this, ['', '', "He's coming over the desk!", 'FINAL NOTICE! Mind the ink!'][n], 1600);
  }
  flipDesk() {
    const d = this.desk; if (!d) return;
    d.body.enable = false; this.blocks.splice(this.blocks.indexOf(d), 1);
    this.cameras.main.shake(250, 0.015);
    this.tweens.add({ targets: d.look, x: '-=100', y: '-=64', angle: -200, alpha: 0, duration: 700, ease: 'Quad.Out' });
    for (let i = 0; i < 6; i++) { const p = this.add.image(d.x, d.y - 20, 'paper').setDepth(14); this.tweens.add({ targets: p, x: d.x + Phaser.Math.Between(-150, 100), y: GY - 8, angle: Phaser.Math.Between(-400, 400), alpha: 0, duration: 1100, onComplete: () => p.destroy() }); }
    this.desk = null;
    // he jumps down off his platform, which gets shoved over too
    const dz = this.dais;
    if (dz) { dz.body.enable = false; this.blocks.splice(this.blocks.indexOf(dz), 1); this.tweens.add({ targets: dz.look, alpha: 0, y: 24, duration: 700, delay: 200 }); this.dais = null; }

  }
  updatePuddles(dt) {
    if (!this.puddles) return;
    const g = this.fx;
    this.puddles = this.puddles.filter(p => (p.t -= dt) > 0);
    for (const p of this.puddles) { g.fillStyle(0xc0392b, Math.min(0.55, p.t / 2)); g.fillEllipse(p.x, GY - 2, 84, 12); }
  }
  inkAt(x, y) { return this.puddles && y > GY - 40 && this.puddles.some(p => Math.abs(p.x - x) < 42); }
  bossContact() {
    const b = this.boss; if (!b || b.dead || !(b.state === 'charge' || (b.state === 'air' && b.spr.body.velocity.y > 0))) return;
    const bb = bodyRect(b.spr);
    for (const p of this.players) if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(bb, bodyRect(p.spr))) p.hurt(1);
  }
  bossDown(e) {
    this.done = true; this.players.forEach(p => { p.invuln = 99; }); this.puddles = [];
    this.enemies.forEach(o => { if (o !== e && !o.dead) o.die(); });
    this.eShots.clear(true, true);
    const sp = e.spr;
    this.say(sp, 'I\'m leaving a 1-star review', 2);
    this.tweens.add({ targets: e.stamp, x: sp.x + 100, y: GY - 12, angle: 400, duration: 700, ease: 'Quad.Out' });
    this.tweens.add({ targets: sp, angle: -e.face * 90, y: GY - 30, duration: 500, ease: 'Bounce.Out' });
    this.cameras.main.shake(400, 0.02);
    this.time.delayedCall(1400, () => crier(this, 'The Stamp Man is... stamped out!', 2000));
    this.time.delayedCall(4000, () => this.scene.start('End', { win: true }));
  }
  updateShots(dt) {
    const cam = this.cameras.main;
    for (const grp of [this.pShots, this.eShots]) for (const s of grp.getChildren().slice()) {
      s.life -= dt; if (s.spin) s.angle += dt * 720;
      if (grp === this.eShots && s.kind !== 'wave') s.setScale(1 + 0.12 * Math.sin(this.time.now / 60));
      if (s.kind === 'bomb') {
        // Danger marker on the ground: where it will land, then the blast radius while the fuse burns.
        const g = this.fx, lx = s.landX !== undefined ? s.landX : s.x, ly = s.landY !== undefined ? s.landY : GY - 2;
        if (s.landed) {
          s.fuse -= dt; s.setAlpha(Math.floor(s.fuse * (s.fuse < 0.4 ? 24 : 10)) % 2 ? 0.5 : 1);
          g.fillStyle(0xc0392b, 0.25); g.fillEllipse(lx, ly, BOMB_R * 2, 14); g.lineStyle(3, 0xc0392b, 0.6 + 0.4 * (1 - s.fuse)); g.strokeEllipse(lx, ly, BOMB_R * 2, 14);
          if (s.fuse <= 0) { this.explode(s); continue; }
        } else { g.fillStyle(0xc0392b, 0.18); g.fillEllipse(lx, ly, BOMB_R * 2, 14); g.fillStyle(0x2b1d14, 0.4); g.fillEllipse(lx, ly, 28, 8); g.lineStyle(3, 0xc0392b, 0.8); g.strokeEllipse(lx, ly, BOMB_R * 2, 14); }
      }
      if (s.life <= 0 || s.x < cam.scrollX - 100 || s.x > cam.scrollX + W + 100 || s.y > GY + 60) s.destroy();
    }
  }
  // --- feedback ---
  addDollars(n, x, y, chance = 1) {
    if (Math.random() > chance) return;
    RUN.dollars += n * RUN.dollarMul * (RUN.players.some(p => p.trade === 'merchant') ? 1.25 : 1);
    this.float(x, y, '+$' + n, '#ffd27f');
  }
  float(x, y, s, color) { const t = txt(this, x, y, s, 8, color).setOrigin(0.5).setDepth(160); this.tweens.add({ targets: t, y: y - 30, alpha: 0, duration: 800, onComplete: () => t.destroy() }); }
  boom(x, y, r) { const c = this.add.image(x, y, 'boom').setDepth(15).setScale(r / 24); this.tweens.add({ targets: c, scale: r / 16, alpha: 0, duration: 300, onComplete: () => c.destroy() }); }
  puff(x, y) { const c = this.add.image(x, y, 'dust').setDepth(15).setAlpha(0.9); this.tweens.add({ targets: c, scale: 2, alpha: 0, y: y - 12, duration: 350, onComplete: () => c.destroy() }); }
  say(spr, msg, dur = 0.9) {
    const t = this.add.text(spr.x, spr.y - 24, msg, { fontFamily: FONT, fontStyle: 'bold', fontSize: '13px', color: '#2b1d14', backgroundColor: '#f4efe2', padding: { x: 3, y: 1 }, resolution: 3 }).setOrigin(0.5, 1).setDepth(150);
    this.bubbles.push({ t, spr, life: dur });
  }
  updateBubbles(dt) {
    this.bubbles = this.bubbles.filter(b => {
      b.life -= dt;
      if (b.life <= 0) { b.t.destroy(); return false; }
      if (b.spr.active) {
        // above the head (hats included), kept on screen
        const cam = this.cameras.main, hw = b.t.width / 2 + 2, top = b.spr.body ? b.spr.body.top - 10 : b.spr.y - 24;
        b.t.setPosition(Phaser.Math.Clamp(b.spr.x, cam.scrollX + hw, cam.scrollX + W - hw), Phaser.Math.Clamp(top, cam.scrollY + b.t.height + 2, cam.scrollY + H));
      }
      return true;
    });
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
    this.opts = Phaser.Utils.Array.Shuffle(avail.slice()).slice(0, 3);
    this.sel = 0; this.cards = [];
    const n = this.opts.length;
    this.opts.forEach((u, i) => {
      const x = W / 2 + (i - (n - 1) / 2) * 155, y = 146;
      const r = this.add.rectangle(x, y, 145, 132, 0xe8dcc0).setStrokeStyle(3, 0x7a5230).setInteractive({ useHandCursor: true });
      r.on('pointerdown', () => this.choose(i)); r.on('pointerover', () => { this.sel = i; this.mark(); });
      const dark = { stroke: '#e8dcc0', strokeThickness: 0 };
      txt(this, x, y - 53, String(u.year), 7, '#7a5230', dark).setOrigin(0.5);
      txt(this, x, y - 32, u.name, 10, '#2b1d14', { ...dark, wordWrap: { width: 132 } }).setOrigin(0.5);
      txt(this, x, y + 15, u.desc, 7, '#5a3a22', { ...dark, wordWrap: { width: 130 } }).setOrigin(0.5);
      txt(this, x, y + 53, IS_TOUCH ? 'tap to repeal' : `[${i + 1}] repeal`, 7, '#7a5230', dark).setOrigin(0.5);
      this.cards.push(r);
    });
    txt(this, W / 2, H - 28, 'A repealed law is gone for good. The others stay in effect.', 7, '#f4efe2').setOrigin(0.5);
    txt(this, W / 2, H - 12, `$${Math.floor(RUN.dollars)} Continental this run`, 7, '#ffd27f').setOrigin(0.5);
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
    const u = this.opts[i]; u.fn(); RUN.repealed.push(u.id); RUN.picked.push(u.name);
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
    const G = this.G = this.scene.get('Game'), cart = G.cart;
    this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6);
    this.add.rectangle(W / 2, H / 2 + 5, W - 30, H - 50, 0x2b1d14).setStrokeStyle(2, 0x7a5230);
    txt(this, W / 2, 42, "THE PEDDLER'S CART", 13, '#ffd27f').setOrigin(0.5);
    txt(this, W / 2, 62, '"' + cart.line + '"', 8, '#f4efe2').setOrigin(0.5);
    this.wallet = txt(this, W / 2, 80, '', 8, '#ffd27f').setOrigin(0.5);
    this.cards = []; this.sel = 0;
    cart.stock.forEach((o, i) => {
      const x = W / 2 + (i - 1) * 148, y = 152;
      const r = this.add.rectangle(x, y, 138, 108, 0xe8dcc0).setStrokeStyle(3, 0x7a5230).setInteractive({ useHandCursor: true });
      r.on('pointerdown', () => this.buy(i)); r.on('pointerover', () => { this.sel = i; this.mark(); });
      const dark = { stroke: '#e8dcc0', strokeThickness: 0 };
      const name = txt(this, x, y - 35, o.name, 10, '#2b1d14', dark).setOrigin(0.5);
      const desc = txt(this, x, y + 3, o.desc, 7, '#5a3a22', { ...dark, wordWrap: { width: 122 } }).setOrigin(0.5);
      const price = txt(this, x, y + 38, `$${o.price}`, 9, '#7a5230', dark).setOrigin(0.5);
      this.cards.push({ r, name, desc, price });
    });
    const leave = txt(this, W / 2, H - 38, IS_TOUCH ? '[ tap here to leave ]' : '[ E / Esc: leave ]   [1-3: buy]', 8, '#f4efe2').setOrigin(0.5).setInteractive({ useHandCursor: true });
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
    this.G.cart.stock.forEach((o, i) => {
      const c = this.cards[i], poor = !o.sold && RUN.dollars < o.price;
      c.r.setFillStyle(o.sold ? 0x9a8a70 : 0xe8dcc0);
      c.price.setText(o.sold ? 'SOLD' : poor ? `$${o.price} (can't afford)` : `$${o.price}`).setColor(poor ? '#c0392b' : '#7a5230');
    });
  }
  mark() { this.cards.forEach((c, i) => c.r.setStrokeStyle(3, i === this.sel ? 0xc0392b : 0x7a5230)); }
  buy(i) {
    const o = this.G.cart.stock[i]; if (!o) return;
    if (o.sold) return;
    if (RUN.dollars < o.price) { this.cameras.main.shake(80, 0.004); return; }
    RUN.dollars -= o.price; o.sold = true;
    if (o.item) {
      const key = Phaser.Utils.Array.GetRandom(itemPool()), p = this.G.players[this.who] || this.G.players[0];
      this.G.giveItem(p, key);
      this.cards[i].name.setText(ITEMS[key].name); this.cards[i].desc.setText(ITEMS[key].desc);
    } else o.fn();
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
    txt(this, W / 2, 58, this.win ? 'HUZZAH!' : 'ALAS!', 28, this.win ? '#ffd27f' : '#c0392b').setOrigin(0.5);
    txt(this, W / 2, 98, this.win ? 'Boston is free... ish.' : 'The Redcoats send their regards (politely).', 10).setOrigin(0.5);
    if (this.win) txt(this, W / 2, 125, 'Story Mode would march on to the Winter Camp.\nComing in a future build!', 8, '#f4efe2').setOrigin(0.5);
    txt(this, W / 2, 165, `Earned this run: $${RUN.dollars} Continental\nTreasury: $${total}`, 9, '#ffd27f').setOrigin(0.5);
    const items = RUN.players.flatMap(p => p.items).map(k => ITEMS[k].name);
    if (RUN.picked.length) txt(this, W / 2, 190, 'Laws repealed: ' + RUN.picked.join(', '), 7, '#f4efe2', { wordWrap: { width: 450 } }).setOrigin(0.5);
    if (items.length) txt(this, W / 2, 208, 'Items: ' + items.join(', '), 7, '#f4efe2', { wordWrap: { width: 450 } }).setOrigin(0.5);
    const again = txt(this, W / 2, 234,
 IS_TOUCH ? '[ tap to play again ]' : '[ press Enter or click to play again ]', 9, '#f4efe2').setOrigin(0.5);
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
  physics: { default: 'arcade', arcade: { gravity: { y: GRAV }, debug: false } },
  input: { gamepad: true, activePointers: 4 },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [Boot, Menu, Game, Upgrade, Shop, End],
}); };
// Wait (briefly) for the pixel font so text renders in it from the first frame.
const fontReady = document.fonts && document.fonts.load ? Promise.all(['Aa1$', '-...·→←↓↑★⤒'].map(t => document.fonts.load('700 16px "Nunito"', t))).catch(() => {}) : Promise.resolve();
Promise.race([fontReady, new Promise(r => setTimeout(r, 2500))]).then(startGame);
