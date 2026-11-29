'use strict';
// ===== Tools of Liberty: first playable build =====
// The game logic runs on a 384x216 grid; it's rendered at 3x so text and sprites stay crisp when scaled up.
const Z = 3, FONT = '"Nunito","Trebuchet MS",Arial,sans-serif';
function fitCam(sc) { sc.cameras.main.setZoom(Z).setOrigin(0, 0); }
const W = 384, H = 216, GY = 188, GRAV = 900;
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
  blacksmith: { name: 'Blacksmith', role: 'Tank', hp: 7, speed: 80, jump: 245, jump2: 215, meter: 4, auto: true, melee: true, throws: 3, throwCd: 3, throwKey: 'shoe', blurb: 'Tank · hot rivets (short range), horseshoes, anvil drop', move: 'Iron Drop (down while jumping)' },
  merchant: { name: 'Merchant', role: 'Ranged', hp: 4, speed: 98, jump: 255, jump2: 220, meter: 3, auto: true, knock: true, throws: 2, throwCd: 4.5, throwKey: 'purse', blurb: 'Ranged · long-range coins, coin purse, money rain', move: 'Backstep dash (down)' },
};
const TRADE_KEYS = Object.keys(TRADES);
const BOMB_GRAV = 420, BOMB_R = 30;
const EDEF = {
  regular: { hp: 3, bw: 8, bh: 14, ox: 3, oy: 1, speed: 42, cash: 1, chance: 0.07, hat: 'hat', reload: 2.6 },
  grenadier: { hp: 5, bw: 8, bh: 15, ox: 2, oy: 2, speed: 36, cash: 1, chance: 0.3, hat: 'tallhat' },
  tory: { hp: 1, bw: 8, bh: 14, ox: 2, oy: 1, speed: 55, cash: 2, chance: 1, tory: true },
  lightbob: { hp: 2, bw: 8, bh: 13, ox: 2, oy: 1, speed: 108, cash: 1, chance: 0.25, hat: 'cap' },
  taxman: { hp: 2, bw: 8, bh: 13, ox: 2, oy: 1, speed: 80, cash: 1, chance: 1, hat: 'hat' },
  cannon: { hp: 10, bw: 18, bh: 10, ox: 2, oy: 3, speed: 0, cash: 1, chance: 1, static: true },
  boss: { hp: 110, bw: 26, bh: 40, ox: 7, oy: 4, speed: 55, cash: 10, chance: 1 },
};
// What guards do before they notice you. face: which way they look (-1 = toward the player's side).
const ACTIVITIES = {
  tea: { face: -1, prop: 'i_tea', px: 6, py: -1 },
  polish: { face: -1, prop: null },
  cards: { face: 0, prop: 'cards', px: 11, py: 5 },
  pigeon: { face: 1, prop: 'pigeon', px: 12, py: 6 },
  sentry: { face: -1, prop: null },
  pamphlet: { face: 1, prop: 'pamph', px: 7, py: -3 },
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
    txt(this, W / 2, 42, 'A Revolutionary Roguelike  ·  v0.6.2: enemies fight back up close', 8).setOrigin(0.5);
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

// ---------- Player ----------
class Player {
  constructor(sc, idx, cfg, x) {
    this.s = sc; this.idx = idx; this.cfg = cfg; this.t = TRADES[cfg.trade];
    if (cfg.hp <= 0) cfg.hp = Math.ceil(cfg.maxHp / 2);
    const sp = this.spr = sc.playerGroup.create(x, GY - 12, cfg.trade);
    sp.owner = this; sp.setDepth(10); sp.body.setSize(8, 14).setOffset(2, 2); sp.body.setMaxVelocityY(700);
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
    if (this.tag) this.tag.setPosition(sp.x, sp.y - 10);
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
    if (onG && b.velocity.y >= 0) { this.jumps = 0; this.dj = false; }
    const want = mx * t.speed * cfg.speed * (this.swingT > 0 && t.melee ? 0.55 : 1) * (onG && this.s.inkAt(sp.x, sp.y) ? 0.45 : 1);
    this.knockT = (this.knockT || 0) - dt;
    if (this.knockT > 0) { /* shoved: let the push play out */ }
    else if (this.dashT > 0) { this.dashT -= dt; b.setVelocityX(-this.face * 250); }
    else if (this.dropping) b.setVelocityX(0);
    else if (this.dj && !onG) b.setVelocityX(Phaser.Math.Linear(b.velocity.x, want, Math.min(1, dt * 3.5)));
    else b.setVelocityX(want);
    this.dropT -= dt;
    const onLedge = onG && this.s.ledgeUnder(b);
    if (this.pendingDash > 0) { this.pendingDash -= dt; if (this.pendingDash <= 0) this.dash(true); }
    if (c.jumpP && c.down && onLedge) { this.dropT = 0.28; this.pendingDash = 0; b.setVelocityY(60); }
    else if (c.jumpP && !this.dropping) {
      const boost = Math.min(1.06, cfg.speed);
      if (onG) { b.setVelocityY(-t.jump * boost); this.jumps = 1; }
      else if (this.jumps < 2) { b.setVelocityY(-t.jump2 * boost); this.jumps = 2; this.dj = true; this.s.puff(sp.x, sp.y + 8); }
    }
    if (c.abilityP) this.ability(onG);
    this.lastAct = !!c.actP;
    if (this.dropping && onG) { this.dropping = false; this.s.ironDrop(this); }
    sp.setFlipX(this.face < 0);
    if ((t.auto ? c.attack : c.attackP) && this.cdMain <= 0) this.main();
    if (c.secP && this.cdSec <= 0) { if (this.throws > 0) this.secondary(); else this.s.float(sp.x, sp.y - 16, 'No throws left!', '#f4efe2'); }
    if (c.specP && cfg.special >= 100) this.specialMove();
    this.swingT -= dt;
    this.updateTool();
  }
  main() {
    // Metal Slug rule: up close, the basic attack becomes a one-hit melee; otherwise it fires.
    const cfg = this.cfg, sp = this.spr, sc = this.s;
    this.hostile = true; sc.noise(sp.x, 140);
    const target = sc.meleeTarget(this);
    if (target) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; sc.meleeKill(this, target); return; }
    const crate = sc.meleeCrate(this);
    if (crate) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; sc.hitMCrate(crate, 3); return; }
    const pierce = 1 + cfg.pierce;
    if (cfg.trade === 'blacksmith') {
      // Hot rivets: short range, scattered, two at a time.
      this.cdMain = 0.32 * cfg.rate;
      for (let i = 0; i < 2 + cfg.extraShots; i++) sc.shoot(this, 'rivet', sp.x + this.face * 7, sp.y, this.face * Phaser.Math.Between(270, 300), Phaser.Math.Between(-24, 24), { dmg: 1.5 * cfg.dmg, life: 0.56, pierce });
    } else {
      // Coins: long range, accurate.
      this.cdMain = 0.16 * cfg.rate;
      const n = 1 + cfg.extraShots;
      for (let i = 0; i < n; i++) sc.shoot(this, 'coin', sp.x + this.face * 7, sp.y - 1, this.face * 340, (i - (n - 1) / 2) * 28 + Phaser.Math.Between(-5, 5), { dmg: cfg.dmg, life: 0.9, pierce });
    }
  }
  secondary() {
    const cfg = this.cfg, sp = this.spr;
    this.hostile = true; this.s.noise(sp.x, 140);
    if (cfg.trade === 'blacksmith') {
      this.cdSec = 0.25; this.throws--;
      this.s.shoot(this, 'shoe', sp.x + this.face * 6, sp.y - 4, this.face * 230, -170, { dmg: 2 * cfg.dmg, grav: true, bounce: 0.75, pierce: 3, life: 1.8, spin: true });
    } else {
      this.cdSec = 0.25; this.throws--;
      this.s.shoot(this, 'purse', sp.x + this.face * 6, sp.y - 4, this.face * 170, -230, { dmg: cfg.dmg, grav: true, life: 2, burst: true, spin: true });
    }
  }
  specialMove() {
    const cfg = this.cfg, sc = this.s, sp = this.spr, cam = sc.cameras.main; cfg.special = 0;
    this.hostile = true; sc.noise(sp.x, 400);
    if (cfg.trade === 'blacksmith') {
      sc.say(sp, 'Anvil incoming!', 1);
      const xs = sc.enemies.filter(e => !e.dead && !e.d.tory && e.spr.x > cam.scrollX && e.spr.x < cam.scrollX + W).slice(0, 4).map(e => e.spr.x);
      for (let i = 1; xs.length < 3; i++) xs.push(Phaser.Math.Clamp(sp.x + this.face * 60 * i, cam.scrollX + 10, cam.scrollX + W - 10));
      xs.forEach((x, i) => sc.time.delayedCall(i * 150, () => sc.shoot(this, 'anvil', x, -20, 0, 300, { dmg: 14 * cfg.dmg, grav: true, life: 3, impact: 36 })));
    } else {
      sc.say(sp, 'Make it rain!', 1);
      for (let i = 0; i < 14; i++) sc.time.delayedCall(i * 70, () => sc.shoot(this, 'bag', cam.scrollX + 20 + Math.random() * (W - 40), -10, 0, 150, { dmg: 5 * cfg.dmg, grav: true, life: 3, impact: 24 }));
    }
  }
  ability(onG) {
    if (this.cfg.trade === 'blacksmith') {
      if (!onG && !this.dropping) { this.dropping = true; this.spr.body.setVelocityY(650); this.invuln = Math.max(this.invuln, 0.3); }
    } else if (this.cdDash <= 0) {
      // on a platform, wait a beat in case this is Down + Jump (drop through)
      if (onG && this.s.ledgeUnder(this.spr.body)) this.pendingDash = 0.12; else this.dash(onG);
    }
  }
  dash(onG) {
    this.dashT = 0.18; this.cdDash = 0.7; this.invuln = Math.max(this.invuln, 0.25);
    if (onG) this.spr.body.setVelocityY(-120);
  }
  updateTool() {
    if (!this.tool) return;
    const sp = this.spr; this.tool.setPosition(sp.x + this.face * 5, sp.y + 3);
    const a = this.swingT > 0 ? -70 + 190 * (1 - this.swingT / 0.16) : (this.cfg.trade === 'blacksmith' ? 30 : 15);
    this.tool.setAngle(a * this.face).setVisible(!this.downed).setAlpha(sp.alpha);
  }
  onKill() {
    const cfg = this.cfg; if (!cfg.ledger || this.downed) return;
    this.kills = (this.kills || 0) + 1;
    if (this.kills >= Math.max(5, 11 - cfg.ledger)) { this.kills = 0; if (cfg.hp < cfg.maxHp) { cfg.hp++; this.s.float(this.x, this.spr.y - 14, '+1 (debt repaid)', '#7fe07f'); } }
  }
  hurt(n) {
    if (this.downed || this.invuln > 0 || this.s.done) return;
    if (this.cfg.block && Math.random() < this.cfg.block) { this.invuln = 0.5; this.s.float(this.x, this.spr.y - 14, 'BLOCKED!', '#ffffff'); return; }
    this.cfg.hp -= n; this.invuln = 1.1; this.s.cameras.main.shake(80, 0.004);
    const sp = this.spr; sp.setTintFill(0xffffff); this.s.time.delayedCall(70, () => sp.active && sp.clearTint());
    if (this.t.knock) sp.body.setVelocity(-this.face * 110, -130);
    if (this.cfg.hp <= 0) this.down();
  }
  down() { this.downed = true; this.cfg.hp = 0; this.dropping = false; this.dashT = 0; this.spr.setAngle(-90 * this.face); this.helpT = 0.3; this.revive = 0; }
  reviveUp() { this.downed = false; this.cfg.hp = Math.ceil(this.cfg.maxHp / 2); this.spr.setAngle(0); this.invuln = 1.5; this.s.say(this.spr, 'we\'re so back', 1); }
}

// ---------- Enemy ----------
function fitBody(spr, d) { const fw = spr.frame.width; spr.body.setOffset(spr.flipX ? fw - d.ox - d.bw : d.ox, d.oy); }
class Enemy {
  constructor(sc, type, x, y = GY - 30) {
    this.s = sc; this.type = type; this.d = EDEF[type];
    const sp = this.spr = sc.enemyGroup.create(x, y, type);
    sp.e = this; sp.setDepth(8); sp.body.setSize(this.d.bw, this.d.bh); fitBody(sp, this.d);
    if (this.d.static) { sp.body.allowGravity = false; sp.body.immovable = true; }
    this.hp = this.maxHp = this.d.hp * (this.d.tory ? 1 : sc.hpScale);
    this.face = -1; this.state = type === 'boss' ? 'intro' : type === 'tory' ? 'arrive' : 'walk';
    this.t = 0; this.cool = Math.random() * 0.8; this.stun = 0; this.knockT = 0; this.dead = false; this.gone = false; this.removed = false;
    this.range = type === 'grenadier' ? Phaser.Math.Between(150, 190) : Phaser.Math.Between(95, 150);
    this.aware = true; this.sus = 0;
    if (type === 'tory') this.targetX = sc.cameras.main.scrollX + W * 0.74;
    if (type === 'boss') this.stamp = sc.add.image(x, y, 'stamp').setDepth(9);
  }
  update(dt, live) {
    if (this.dead) return;
    const sp = this.spr, b = sp.body;
    if (this.burn > 0) {
      this.burn -= dt; this.burnT = (this.burnT || 0) - dt;
      if (this.burnT <= 0) { this.burnT = 0.5; this.s.ember(sp.x, sp.y - 6); this.s.damageEnemy(this, 0.5 * this.burnLv, sp.x, 0, this.burnOwner, false); if (this.dead) return; }
    }
    if (!this.aware) { this.idle(dt, live); sp.setFlipX(this.face < 0); fitBody(sp, this.d); return; }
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
      if (b.blocked.down) b.setVelocityY(-300);
      else if (b.velocity.y > -160) b.setVelocityY(-160);
    }
    sp.setFlipX(this.face < 0); fitBody(sp, this.d);
    if (this.stamp) {
      const up = this.state === 'windup' || this.state === 'air', down = this.state === 'stuck' || (this.state === 'lean' && this.t < 1.0);
      this.stamp.setPosition(sp.x + this.face * 22, down ? GY - 8 : sp.y + (up ? -34 : 6)).setFlipX(this.face < 0).setAngle(up || down ? 0 : this.face * 10);
    }
  }
  vx(v) { this.wantVx = v; if (this.knockT <= 0) this.spr.body.setVelocityX(v); }
  // Light Bob: faster than you, so you can't outrun him. Creeps up, readies his bayonet (glint), lunges, then has to recover.
  // Light Bob, in two parts: (1) creeps up slowly on tiptoe (you can turn and deal with him),
  // (2) once close, crouches with a bayonet glint, then RUSHES. Jump over the rush or hit him first. Afterwards he's winded.
  lightbob(dt, tgt) {
    const sp = this.spr, sc = this.s;
    if (!tgt) { this.vx(0); return; }
    const dx = tgt.x - sp.x, adx = Math.abs(dx), level = Math.abs(tgt.spr.y - sp.y) < 20;
    const climb = () => { const up = sp.body.bottom - tgt.spr.body.bottom; if (up > 20 && adx < 80 && sp.body.blocked.down) sp.body.setVelocityY(-Math.min(440, Math.sqrt(2 * GRAV * (up + 16)))); };
    if (this.state === 'walk' || this.state === 'sneak') {
      this.face = dx < 0 ? -1 : 1;
      // far away (or off screen): jog to catch up so he can't simply be outrun; near: tiptoe
      const far = adx > 170;
      this.state = far ? 'walk' : 'sneak';
      this.vx(this.face * (far ? 110 : 46)); climb();
      if (!far && adx < 92 && level && sp.body.blocked.down) { this.state = 'ready'; this.t = 0.45; this.vx(0); sp.setTint(0xffdddd); }
    } else if (this.state === 'ready') {
      this.vx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 14) % 2) sc.spark(sp.x + this.face * 13, sp.y - 1);
      if (this.t <= 0) { sp.clearTint(); this.state = 'rush'; this.t = 0.55; this.hitDone = false; }
    } else if (this.state === 'rush') {
      this.vx(this.face * 230);
      if (Math.random() < 0.4) sc.puff(sp.x - this.face * 6, sp.y + 6);
      if (!this.hitDone) for (const p of sc.players) {
        const r = sp.getBounds(); r.width += 12; if (this.face < 0) r.x -= 12;
        if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(r, p.spr.getBounds())) { p.hurt(2); this.hitDone = true; }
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
      if (sp.x < 4 || sp.x > W - 4) { this.dead = true; this.gone = true; this.stolen = 0; this.cleanup(0); }
      return;
    }
    if (!tgt) { this.vx(0); return; }
    const dx = tgt.x - sp.x; this.face = dx < 0 ? -1 : 1;
    this.vx(this.face * this.d.speed);
    if (Math.abs(dx) < 10 && Math.abs(tgt.spr.y - sp.y) < 16 && !tgt.downed) {
      const amt = Math.min(2, Math.floor(RUN.dollars));
      RUN.dollars -= amt; this.stolen = amt;
      sc.float(sp.x, sp.y - 16, amt ? `-$${amt} TAXED!` : 'Nothing to tax?!', '#c0392b');
      this.state = 'flee'; this.face = sp.x < W / 2 ? -1 : 1;
    }
  }
  cannon(dt, tgt) {
    const sp = this.spr; sp.body.setVelocity(0, 0);
    if (this.state === 'windup') {
      if (Math.floor(this.t * 12) % 2) this.s.spark(sp.x + this.face * 12, sp.y - 2);
      if (this.t <= 0) {
        this.s.eshoot('cball', sp.x + this.face * 13, sp.y - 1, this.face * 165, 0, { life: 3.2 });
        this.s.boom(sp.x + this.face * 14, sp.y - 1, 10); this.s.cameras.main.shake(80, 0.005);
        sp.x -= this.face * 3; this.s.tweens.add({ targets: sp, x: sp.x + this.face * 3, duration: 300 });
        this.state = 'walk'; this.cool = 2.8;
      }
      return;
    }
    if (!tgt || this.cool > 0) return;
    const dx = tgt.x - sp.x, cam = this.s.cameras.main;
    if (sp.x < cam.scrollX + 8 || sp.x > cam.scrollX + W - 8) return;
    if (Math.sign(dx) === this.face && Math.abs(dx) < 300 && Math.abs(tgt.spr.y - sp.y) < 30) { this.state = 'windup'; this.t = 0.9; }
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
      if (this.activity === 'tea') bob = Math.max(0, Math.sin(this.idleT * 1.5)) * -4;
      if (this.activity === 'pigeon') bob = Math.abs(Math.sin(this.idleT * 6)) * -1;
      this.prop.setPosition(sp.x + this.face * a.px, sp.y + a.py + bob).setFlipX(this.face < 0);
    }
    if (this.activity === 'nap' && Math.floor(this.idleT / 1.4) !== Math.floor((this.idleT - dt) / 1.4)) sc.float(sp.x + 4, sp.y - 12, 'z', '#f4efe2');
    if (this.activity === 'polish' && Math.random() < dt * 1.5) sc.spark(sp.x + this.face * 12, sp.y - 2);
    // Sight: far in the direction he's facing, short behind him. Nappers see less.
    let seen = 0;
    for (const p of live) {
      if (p.t.unnoticed && !p.hostile) continue;
      const dx = p.x - sp.x, front = Math.sign(dx) === this.face, adx = Math.abs(dx);
      const rng = (front ? 150 : 40) * (this.sleepy ? 0.5 : 1);
      if (adx < rng && Math.abs(p.spr.y - sp.y) < 80) seen = Math.max(seen, adx < 60 ? 3 : 1.6);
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
    const bang = txt(sc, sp.x, sp.y - 12, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150);
    sc.tweens.add({ targets: bang, y: bang.y - 8, alpha: 0, duration: 700, delay: 250, onComplete: () => bang.destroy() });
    if (this.prop) {
      const pr = this.prop; this.prop = null;
      if (this.activity === 'pigeon') sc.tweens.add({ targets: pr, x: pr.x + 60, y: pr.y - 80, alpha: 0, duration: 700, onComplete: () => pr.destroy() });
      else sc.tweens.add({ targets: pr, y: GY - 2, angle: 200, alpha: 0, duration: 500, delay: 100, onComplete: () => pr.destroy() });
    }
    if (sc.quipReady()) sc.say(sp, Phaser.Utils.Array.GetRandom(ALARM_QUIPS), 1);
    sc.onAlarm();
    if (spread) for (const o of sc.enemies) if (!o.aware && o !== this && Math.abs(o.spr.x - sp.x) < 120) sc.time.delayedCall(250 + Math.random() * 250, () => o.alert(true));
  }
  placeLantern() {
    const sp = this.spr, sc = this.s;
    const base = sp.body ? sp.body.bottom : GY;
    this.post = sc.add.image(sp.x - 16, base, 'stand').setOrigin(0.5, 1).setDepth(5);
    const l = this.lantern = sc.lanterns.create(sp.x - 16, base - 13, 'lantern');
    l.setDepth(6); l.charge = 0; l.hp = 2; l.owner = this; l.broken = false;
  }
  offscreen() {
    const cx = this.s.cameras.main.scrollX, x = this.spr.x;
    if (x < cx + 10) { this.face = 1; this.vx(this.d.speed); return true; }
    if (x > cx + W - 10) { this.face = -1; this.vx(-this.d.speed); return true; }
    return false;
  }
  // Shared close-range move. Returns true while it's running.
  closeMove(tgt, opts) {
    const sp = this.spr, sc = this.s;
    if (this.state === 'cm_ready') {
      this.vx(0);
      if (Math.floor(this.t * 16) % 2) sc.spark(sp.x + this.face * 10, sp.y - 2);
      if (this.t <= 0) { sp.clearTint(); this.state = 'cm_hit'; this.t = 0.14; this.cmDone = false; }
      return true;
    }
    if (this.state === 'cm_hit') {
      this.vx(this.face * 60);
      const r = new Phaser.Geom.Rectangle(this.face > 0 ? sp.x : sp.x - opts.reach, sp.y - 12, opts.reach, 22);
      if (!this.cmDone) for (const p of sc.players) {
        if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(r, p.spr.getBounds())) {
          p.hurt(1); this.cmDone = true;
          if (!p.downed && p.t.knock !== false && p.t.name !== 'Blacksmith') { p.spr.body.setVelocity(this.face * opts.knock, -140); p.knockT = 0.22; }
        }
      }
      if (this.t <= 0) { this.state = 'walk'; this.cmCool = opts.cool; }
      return true;
    }
    this.cmCool = (this.cmCool || 0) - this.s.game.loop.delta / 1000;
    if (!tgt || this.cmCool > 0) return false;
    const dx = tgt.x - sp.x;
    if (Math.abs(dx) < opts.range && Math.abs(tgt.spr.y - sp.y) < 18 && sp.body.blocked.down) {
      this.face = dx < 0 ? -1 : 1; this.state = 'cm_ready'; this.t = opts.tell; sp.clearTint(); sp.setTint(0xfff0b0);
      return true;
    }
    return false;
  }
  regular(dt, tgt) {
    const sp = this.spr;
    if (!tgt) { this.vx(0); return; }
    // Up close he switches to a quick bayonet jab (but not mid-reload: that's still your opening).
    if (this.state !== 'reload' && this.closeMove(tgt, { range: 36, tell: 0.28, reach: 30, knock: 200, cool: 1.3 })) return;
    if (this.state === 'walk' && this.offscreen()) return;
    const dx = tgt.x - sp.x, adx = Math.abs(dx);
    // A musket holds one shot: aim (silent, but the muzzle sparks), fire, then a long reload where he's a sitting duck.
    if (this.state === 'walk') {
      this.face = dx < 0 ? -1 : 1;
      this.vx(adx > this.range ? this.face * this.d.speed : adx < 45 ? -this.face * this.d.speed * 0.8 : 0);
      const cam = this.s.cameras.main, seen = sp.x > cam.scrollX + 8 && sp.x < cam.scrollX + W - 8;
      if (seen && adx <= this.range + 10 && this.cool <= 0) { this.state = 'aim'; this.t = 0.75; this.vx(0); sp.setTint(0xffdddd); }
    } else if (this.state === 'aim') {
      this.vx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 12) % 2) this.s.spark(sp.x + this.face * 13, sp.y - 2);
      if (this.t <= 0) {
        sp.clearTint();
        // Aim up or down at a target on another level (up to a steep-ish angle).
        const ady = tgt ? Phaser.Math.Clamp((tgt.spr.y - sp.y) / Math.max(30, adx), -0.6, 0.6) : 0;
        this.s.eshoot('ball', sp.x + this.face * 12, sp.y - 2, this.face * 215, ady * 215, { life: 2.5 });
        this.s.puff(sp.x + this.face * 14, sp.y - 2);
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
    if (this.state !== 'windup' && this.closeMove(tgt, { range: 34, tell: 0.38, reach: 30, knock: 300, cool: 1.6 })) return;
    if (this.state === 'windup') {
      this.vx(0);
      if (Math.floor(this.t * 10) % 2) this.s.spark(sp.x - this.face * 2, sp.y - 12);
      if (this.t <= 0) {
        // Slow, high lob (lighter gravity) aimed where the target was when he started winding up.
        const T = 1.35, g = BOMB_GRAV, sy = sp.y - 10, dy = this.aimY - sy, dx = this.aimX - sp.x;
        const b = this.s.eshoot('bomb', sp.x, sy, Phaser.Math.Clamp(dx / T, -180, 180), (dy - 0.5 * g * T * T) / T, { grav: true, life: 5 });
        b.body.setGravityY(g - GRAV); b.landX = sp.x + Phaser.Math.Clamp(dx / T, -180, 180) * T; b.landY = this.aimY + 2;
        sp.clearTint(); this.state = 'walk'; this.cool = 2.6 + Math.random() * 1.0;
      }
      return;
    }
    if (this.offscreen()) return;
    const cam = this.s.cameras.main, inView = sp.x > cam.scrollX + 30 && sp.x < cam.scrollX + W - 30;
    const dx = tgt.x - sp.x, adx = Math.abs(dx); this.face = dx < 0 ? -1 : 1;
    this.vx(adx > this.range ? this.face * this.d.speed : adx < 90 ? -this.face * this.d.speed : 0);
    if (inView && adx < 220 && this.cool <= 0) { this.state = 'windup'; this.t = 0.6; this.aimX = tgt.x; this.aimY = tgt.spr.y + 6; sp.setTint(0xffe0a0); }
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
      if (sp.x > sc.cameras.main.scrollX + W + 30) { this.dead = true; this.cleanup(0); }
    }
  }
  flee() {
    if (this.state === 'flee') return;
    this.state = 'flee'; this.gone = true;
    this.s.say(this.spr, Phaser.Utils.Array.GetRandom(TORY_FLEE), 1.4);
    this.s.addDollars(this.d.cash, this.spr.x, this.spr.y - 16, this.d.chance);
  }
  // The Stamp Man: 1) Paperwork (behind his desk)  2) Collections (stamp slams, charges)  3) Final Notice (ink, Tax Collectors)
  boss(dt, tgt) {
    const sp = this.spr, b = sp.body, sc = this.s, onG = b.blocked.down;
    sp.x = Phaser.Math.Clamp(sp.x, 26, W - 26);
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
        this.vx(Math.abs(dx) > 80 ? this.face * this.d.speed / fast : Math.abs(dx) < 50 ? -this.face * 30 : 0);
        if (this.t <= 0) {
          this.vx(0);
          const r = Math.random();
          if (this.phase === 3 && r < 0.25) { this.state = 'throw'; this.t = 0.5; }
          else if (r < 0.6) { this.state = 'windup'; this.t = 0.6 * fast; this.landX = Phaser.Math.Clamp(tgt.x, 50, W - 50); sp.setTint(0xff9999); }
          else { this.state = 'chargeup'; this.t = 0.75 * fast; sp.setTint(0xffbbbb); this.bang = txt(sc, sp.x, sp.y - 30, '!', 14, '#c0392b').setOrigin(0.5, 1).setDepth(150); }
        }
        break;
      }
      case 'windup':
        this.vx(0);
        sc.fx.lineStyle(2, 0xc0392b, 0.8); sc.fx.strokeEllipse(this.landX, GY - 1, 50, 8);
        if (this.t <= 0) { sp.clearTint(); b.setVelocityY(-440); b.setVelocityX((this.landX - sp.x) / 0.95); this.state = 'air'; this.t = 0.2; }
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
        if (this.bang) this.bang.setPosition(sp.x, sp.y - 26);
        if (Math.random() < 0.3) sc.puff(sp.x - this.face * 14, GY - 3);
        if (this.t <= 0) { if (this.bang) { this.bang.destroy(); this.bang = null; } sp.clearTint(); this.state = 'charge'; }
        break;
      case 'charge':
        this.vx(this.face * 240);
        if ((this.face < 0 && sp.x <= 30) || (this.face > 0 && sp.x >= W - 30)) { this.vx(0); sc.cameras.main.shake(200, 0.015); this.state = 'dazed'; this.t = 1.3; sc.say(sp, 'my wig. snatched.', 1); }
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
      if (this.taxT <= 0 && sc.enemies.filter(e => e.type === 'taxman' && !e.gone).length < 2) { this.taxT = 9; sc.spawn('taxman', Math.random() < 0.5 ? 0.02 : 0.98, GY - 20); }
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
      if (Math.floor(this.t * 6) % 2 === 0 && this.t > 0.4 && this.t < 1.4) sc.spark(sp.x - 18, sp.y - 6);
      if (Math.abs(this.t - 0.8) < dt) { sc.cameras.main.shake(100, 0.006); sc.eshoot('wave', 252, GY - 5, -170, 0, { life: 2.4 }); }
      if (this.t <= 0) { sp.setAngle(0); this.state = 'p1idle'; this.t = 1.0; }
    }
  }
  throwPapers(dx, n) {
    const sp = this.spr, sc = this.s;
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2, T = 0.9 + k * 0.12, sy = sp.y - 18, dy = GY - 6 - sy;
      sc.eshoot('paper', sp.x + this.face * 14, sy, Phaser.Math.Clamp((dx + k * 45) / T, -260, 260), (dy - 0.5 * GRAV * T * T) / T, { grav: true, life: 3, spin: true });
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
    if (this.stolen) { RUN.dollars += this.stolen; sc.float(sp.x, sp.y - 26, `+$${this.stolen} refunded`, '#ffd27f'); this.stolen = 0; }
    else sc.addDollars(this.d.cash, sp.x, sp.y - 16, this.d.chance);
    if (this.type === 'boss') { sc.bossDown(this); return; }
    if (this.type === 'cannon') { sc.boom(sp.x, sp.y, 20); sc.cameras.main.shake(120, 0.01); sp.setTint(0x333333); sc.tweens.add({ targets: sp, angle: 25, alpha: 0, duration: 600, onComplete: () => { sp.destroy(); this.removed = true; } }); return; }
    sc.maybeDrop(this);
    if (this.d.hat) {
      const h = this.hatImg = sc.add.image(sp.x, sp.y - 8, this.d.hat).setDepth(9);
      sc.tweens.add({ targets: h, x: h.x - this.face * 26, y: h.y - 28, angle: 360, duration: 380, ease: 'Quad.Out', onComplete: () => sc.tweens.add({ targets: h, y: GY - 2, angle: 540, duration: 320, ease: 'Quad.In' }) });
    }
    sc.tweens.add({ targets: sp, angle: -this.face * 90, y: GY - 6, duration: 320, ease: 'Bounce.Out' });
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
const DOCKS_TEMPLATE = (() => {
  const D = GY, L1 = GY - 48, L2 = GY - 88, DECK = GY - 28, Y1 = GY - 78, NEST = GY - 118;
  const ship = (sc, x0, cannonAtBow) => {
    sc.addBlock(x0 + 40, D - 16, 32, 16, 'crates');
    sc.addBlock(x0 + 80, DECK, 700, 28, 'hull');
    const m = sc.add.graphics().setDepth(-1);
    [x0 + 240, x0 + 540].forEach(mx => {
      m.fillStyle(0x3b2a1a); m.fillRect(mx - 2, 24, 4, DECK - 24);
      m.fillStyle(0xe8dcc0, 0.85); m.fillRect(mx - 34, 34, 68, 24); m.fillRect(mx - 30, 64, 60, 18);
      m.fillStyle(0x2e3b5c); m.fillRect(mx + 2, 18, 10, 6);
    });
    sc.addLedge(x0 + 195, Y1, 95); sc.addLedge(x0 + 320, D - 92, 120); sc.addLedge(x0 + 495, Y1, 95);
    sc.addLedge(x0 + 525, NEST, 40); m.fillStyle(0x5e3b20); m.fillRect(x0 + 525, NEST, 40, 12);
    sc.addBreakable(x0 + 380, D - 92, 'mcrate'); // skill route: up the rigging
    sc.addBlock(x0 + 780, D - 16, 24, 16, 'crates');
  };
  return [
    { beat: 'opener', variants: [
      { name: 'Quiet pier', w: 420, mix: null, build: (sc, x0) => { sc.addBlock(x0 + 280, D - 16, 16, 16, 'crates'); return [['regular', x0 + 340, 'tea', D]]; } },
      { name: 'Fishing pier', w: 420, mix: null, build: (sc, x0) => { sc.addBlock(x0 + 250, D - 32, 16, 32, 'crates'); sc.addBlock(x0 + 266, D - 16, 16, 16, 'crates'); return [['regular', x0 + 350, 'nap', D]]; } },
    ] },
    { beat: 'wave1', variants: [
      // New idea: the Grenadier, met alone. Then a card game you can approach from above (drop in for a surprise) or head-on.
      // Platforms here are choices, never walls: the ground path is always open.
      { name: 'Cargo stacks', w: 600, mix: null, build: (sc, x0) => {
        sc.addLedge(x0 + 130, D - 56, 80); sc.postsUnder(x0 + 130, 80, D - 56);
        sc.addLedge(x0 + 290, D - 28, 36, 'crateledge');
        sc.addLedge(x0 + 330, D - 56, 190); sc.postsUnder(x0 + 330, 190, D - 56);
        sc.addLedge(x0 + 480, D - 96, 60); sc.postsUnder(x0 + 480, 60, D - 96, D - 56);
        sc.addBreakable(x0 + 510, D - 96, 'mcrate');
        return [['grenadier', x0 + 170, 'polish', D - 56], ['regular', x0 + 420, 'cards', D], ['regular', x0 + 442, 'cards', D]];
      } },
      { name: 'Barricade', w: 600, mix: null, build: (sc, x0) => {
        sc.addLedge(x0 + 130, D - 48, 80); sc.postsUnder(x0 + 130, 80, D - 48);
        // low crates are cover: musket balls stop on them, and you hop them in one jump
        sc.addBlock(x0 + 340, D - 16, 16, 16, 'crates'); sc.addBlock(x0 + 470, D - 16, 16, 16, 'crates');
        sc.addLedge(x0 + 380, D - 56, 150); sc.postsUnder(x0 + 380, 150, D - 56);
        sc.addLedge(x0 + 530, D - 96, 50); sc.postsUnder(x0 + 530, 50, D - 96, D - 56);
        sc.addBreakable(x0 + 555, D - 96, 'mcrate');
        return [['grenadier', x0 + 170, 'tea', D - 48], ['regular', x0 + 500, 'cards', D], ['regular', x0 + 522, 'cards', D]];
      } },
    ] },
    { beat: 'setpiece', variants: [
      // First real mix: Regulars and a Grenadier together. The deck cannon is met alone.
      { name: 'The ship (cannon at the stern)', w: 900, mix: { regular: 0.75, grenadier: 0.25 }, build: (sc, x0) => { ship(sc, x0);
        return [['regular', x0 + 170, 'tea', DECK], ['grenadier', x0 + 245, 'pamphlet', Y1], ['regular', x0 + 330, 'pigeon', DECK], ['regular', x0 + 545, 'nap', NEST], ['cannon', x0 + 760, 'sentry', DECK]];
      } },
      { name: 'The ship (cannon at the bow)', w: 900, mix: { regular: 0.75, grenadier: 0.25 }, build: (sc, x0) => { ship(sc, x0);
        return [['cannon', x0 + 300, 'sentry', DECK], ['regular', x0 + 545, 'nap', NEST], ['regular', x0 + 600, 'cards', DECK], ['regular', x0 + 622, 'cards', DECK], ['grenadier', x0 + 520, 'tea', Y1]];
      } },
    ] },
    { beat: 'twist', variants: [
      // The Boston Tea Party: tea chests hang from cargo cranes. Cut a rope and the chest drops on whoever is below.
      // The first Light Bob sneaks in from behind once things are calm (see updateTrickle).
      { name: 'Tea Party (cranes)', w: 560, lightbobIntro: true, mix: { lightbob: 0.5, regular: 0.4, grenadier: 0.1 }, build: (sc, x0) => {
        for (let i = 0; i < 3; i++) sc.addBreakable(x0 + 30 + i * 18, D, 'teacrate', true);
        sc.addLedge(x0 + 110, D - 40, 40, 'crateledge');
        sc.addHanger(x0 + 200, D - 120, D - 38); sc.addHanger(x0 + 300, D - 120, D - 38); sc.addHanger(x0 + 420, D - 120, D - 38);
        sc.addLedge(x0 + 340, D - 40, 40, 'crateledge');
        return [['regular', x0 + 200, 'tea', D], ['regular', x0 + 290, 'cards', D], ['regular', x0 + 312, 'cards', D], ['tory', x0 + 436, null, D]];
      } },
      { name: 'Tea Party (ship yard)', w: 560, lightbobIntro: true, mix: { lightbob: 0.5, regular: 0.4, grenadier: 0.1 }, build: (sc, x0) => {
        sc.addLedge(x0 + 80, D - 40, 40, 'crateledge');
        sc.addHanger(x0 + 170, D - 128, D - 40); sc.addHanger(x0 + 230, D - 128, D - 40); sc.addHanger(x0 + 380, D - 128, D - 40);
        sc.addLedge(x0 + 290, D - 52, 60, 'crateledge');
        for (let i = 0; i < 3; i++) sc.addBreakable(x0 + 470 + i * 18, D, 'teacrate', true);
        return [['regular', x0 + 160, 'cards', D], ['regular', x0 + 182, 'cards', D], ['grenadier', x0 + 230, 'polish', D], ['tory', x0 + 396, null, D]];
      } },
    ] },
    { beat: 'rest', variants: [
      // Rest beat: the Peddler sets up here, plus an optional reward.
      { name: "Peddler's jetty", w: 440, rest: true, build: (sc, x0) => {
        sc.addLedge(x0 + 70, D - 26, 46, 'awning'); sc.stall(x0 + 70, 46); sc.addLedge(x0 + 130, D - 100, 70); sc.postsUnder(x0 + 130, 70, D - 100);
        sc.bonusSnacks.push([x0 + 165, D - 112]); sc.cartX = x0 + 320; return [];
      } },
      { name: "Peddler's crates", w: 440, rest: true, build: (sc, x0) => {
        sc.addBlock(x0 + 80, D - 32, 32, 32, 'crates'); sc.addBlock(x0 + 112, D - 64, 32, 64, 'crates');
        sc.addBreakable(x0 + 128, D - 64, 'mcrate'); sc.bonusSnacks.push([x0 + 200, D - 12]); sc.cartX = x0 + 330; return [];
      } },
    ] },
    { beat: 'finale', variants: [
      { name: 'Warehouse rooftops', w: 660, mix: { regular: 0.45, grenadier: 0.25, lightbob: 0.3 }, build: (sc, x0) => {
        sc.addLedge(x0 + 40, D - 26, 46, 'awning'); sc.addBlock(x0 + 88, D - 64, 170, 64, 'brick');
        sc.addLedge(x0 + 276, D - 26, 50, 'awning'); sc.addBlock(x0 + 328, D - 80, 170, 80, 'brick');
        sc.addBlock(x0 + 520, D - 32, 32, 32, 'crates');
        return [['regular', x0 + 130, 'tea', D - 64], ['grenadier', x0 + 220, 'polish', D - 64], ['regular', x0 + 280, 'cards', D], ['regular', x0 + 302, 'cards', D],
          ['grenadier', x0 + 420, 'pigeon', D - 80], ['regular', x0 + 470, 'nap', D - 80], ['regular', x0 + 600, 'pamphlet', D]];
      } },
      { name: 'Tall warehouse', w: 660, mix: { regular: 0.45, grenadier: 0.25, lightbob: 0.3 }, build: (sc, x0) => {
        sc.addLedge(x0 + 60, D - 26, 46, 'awning'); sc.stall(x0 + 60, 46); sc.addLedge(x0 + 110, D - 56, 40); sc.postsUnder(x0 + 110, 40, D - 56, D - 26);
        sc.addBlock(x0 + 150, D - 96, 220, 96, 'brick'); sc.addLedge(x0 + 370, D - 56, 50);
        sc.addBlock(x0 + 520, D - 32, 32, 32, 'crates');
        return [['regular', x0 + 200, 'tea', D - 96], ['grenadier', x0 + 300, 'polish', D - 96], ['regular', x0 + 420, 'cards', D], ['regular', x0 + 442, 'cards', D],
          ['grenadier', x0 + 536, 'tea', D - 32], ['regular', x0 + 610, 'nap', D]];
      } },
    ] },
    { beat: 'breather', variants: [
      { name: 'Road to town', w: 300, rest: true, build: () => [] },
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
    this.bonusSnacks = []; this.hangers = []; this.lbIntroDone = false; this.lbIntroT = 0;
    this.reloadMul = 1; // lower = faster reloads; later levels / Endless will lower this
    this.over = false; this.done = false; this.lock = null; this.waveIdx = 0; this.boss = null; this.pendingSpawns = 0; this.trickleT = 7;
    this.quipsLeft = QUIP_BUDGET; this.lastQuip = -99999;
    this.enemies = []; this.players = []; this.bubbles = [];
    this.physics.world.setBounds(0, -300, this.levelW, H + 500);
    fitCam(this); this.cameras.main.scrollX = 0;
    this.drawBackground(isBoss);
    this.ground = this.add.rectangle(this.levelW / 2, GY + 30, this.levelW, 60, 0, 0);
    this.physics.add.existing(this.ground, true);
    this.add.tileSprite(0, GY, this.levelW, H - GY, 'plank').setOrigin(0).setDepth(2);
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
    RUN.players.forEach((cfg, i) => this.players.push(new Player(this, i, cfg, 50 + i * 26)));
    this.cart = null; this.militia = null; this.shopCd = 0;
    if (!isBoss) {
      // Peddler's cart (a "stop": opens a quick choice screen) and mystery crates (in-world, no pause).
      const cx = this.cartX || 2470;
      this.add.image(cx + 12, GY, 'peddler').setOrigin(0.5, 1).setDepth(2.5);
      this.add.image(cx, GY, 'cart').setOrigin(0.5, 1).setDepth(3);
      this.addLedge(cx - 21, GY - 36, 42, 'awning', false); // the cart's own awning is bouncy too
      this.cart = { x: cx, stock: SHOP.map(o => ({ ...o, sold: false })), line: Phaser.Utils.Array.GetRandom(PEDDLER_LINES) };
      this.cartPrompt = txt(this, cx, GY - 46, IS_TOUCH ? 'Tap SHOP' : RUN.players.length > 1 ? 'E / Enter: Shop' : 'E: Shop', 8, '#ffd27f').setOrigin(0.5).setDepth(30).setVisible(false);
      this.tweens.add({ targets: this.cartPrompt, y: GY - 50, yoyo: true, repeat: -1, duration: 400 });

    }
    if (RUN.companion) this.makeMilitia();
    this.bonusSnacks.forEach(([x, y], i) => { const pk = this.spawnPickup(x, y, i % 2 ? 'f_coffee' : 'f_turkey'); pk.body.setVelocity(0, 0); pk.life = 9999; });
    this.events.on('resume', () => { showTouch(true); this.shopCd = 0.6; this.players.forEach(p => p.ctrl.read()); });
    this.physics.add.collider(this.playerGroup, this.solids);
    this.physics.add.collider(this.enemyGroup, this.solids);
    const oneWay = (a, b) => { const o = a.isLedge ? b : a, l = a.isLedge ? a : b; if (o.owner && o.owner.dropT > 0) return false; return o.body.velocity.y >= 0 && o.body.bottom - o.body.deltaY() <= l.body.top + 3; };
    this.physics.add.collider(this.playerGroup, this.ledges, (a, b) => {
      const o = a.isLedge ? b : a, l = a.isLedge ? a : b;
      if (l.bounce && o.body.touching.down) { o.body.setVelocityY(-440); if (o.owner) o.owner.jumps = 1; this.puff(o.x, o.body.bottom); }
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
    if (look === 'crates') { for (let cx = x; cx < x + w; cx += 16) for (let cy = top; cy < top + h; cy += 16) this.add.image(cx + 8, cy + 8, (cx / 16 + cy / 16) % 4 ? 'crate' : 'teacrate').setDepth(3); }
    else if (look === 'hull') {
      g.fillStyle(0x5e3b20); g.fillRect(x, top, w, h); g.fillStyle(0x7a5230); for (let yy = top + 4; yy < top + h; yy += 7) g.fillRect(x, yy, w, 1);
      g.fillStyle(0xa8743f); g.fillRect(x, top, w, 3); g.fillStyle(0x2b1d14); for (let px = x + 40; px < x + w - 20; px += 90) g.fillCircle(px, top + 15, 3);
    } else if (look === 'brick') {
      g.fillStyle(0x9a4b3a); g.fillRect(x, top, w, h); g.fillStyle(0x7f3a2c); for (let yy = top + 5; yy < top + h; yy += 6) g.fillRect(x, yy, w, 1);
      g.fillStyle(0x3b2a1a); g.fillRect(x - 2, top, w + 4, 4); g.fillStyle(0x2b1d14); for (let wx = x + 12; wx < x + w - 14; wx += 34) g.fillRect(wx, top + 16, 12, 14);
      g.fillStyle(0xffd27f, 0.5); for (let wx = x + 12; wx < x + w - 14; wx += 34) g.fillRect(wx + 2, top + 18, 8, 10);
    }
    return r;
  }
  stall(x, w) { // a fishmonger's stall under a free-standing awning
    const g = this.add.graphics().setDepth(2.5), t = GY - 26;
    g.fillStyle(0x3b2a1a); g.fillRect(x + 2, t + 4, 3, GY - t - 4); g.fillRect(x + w - 5, t + 4, 3, GY - t - 4);
    g.fillStyle(0x8a5a34); g.fillRect(x + 4, GY - 12, w - 8, 12); g.fillStyle(0xa8743f); g.fillRect(x + 4, GY - 12, w - 8, 2);
    g.fillStyle(0xb8c4cc); g.fillRect(x + 10, GY - 15, 8, 3); g.fillRect(x + 22, GY - 15, 9, 3); g.fillStyle(0x8fb8d8); g.fillRect(x + 34, GY - 15, 6, 3);
  }
  postsUnder(x, w, top, bottom = GY) { const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a); g.fillRect(x + 4, top + 6, 3, bottom - top - 6); g.fillRect(x + w - 7, top + 6, 3, bottom - top - 6); }
  // A tea chest hanging from a cargo crane. Shoot (or swing at) the rope to drop it on whoever stands below.
  addHanger(x, beamY, crateBottom) {
    const g = this.add.graphics().setDepth(1.5);
    g.fillStyle(0x5e3b20); g.fillRect(x + 22, beamY - 4, 4, GY - beamY + 4); g.fillRect(x - 8, beamY - 4, 34, 4);
    g.lineStyle(1, 0x5e3b20); g.lineBetween(x + 24, beamY + 14, x + 8, beamY);
    const rope = this.add.graphics().setDepth(4);
    const crate = this.add.image(x, crateBottom - 8, 'teacrate').setDepth(4);
    const h = { x, top: beamY, bottom: crateBottom - 16, crateBottom, rope, crate, cut: false, sway: Math.random() * 6 };
    this.hangers.push(h); return h;
  }
  updateHangers() {
    const g = this.fx, t = this.time.now / 600;
    for (const h of this.hangers) {
      if (h.cut) continue;
      const off = Math.sin(t + h.sway) * 1.5;
      h.rope.clear(); h.rope.lineStyle(2, 0xc9b38a); h.rope.lineBetween(h.x, h.top, h.x + off, h.bottom);
      h.crate.x = h.x + off;
      // drop-zone marker so the chance is readable
      g.fillStyle(0x2b1d14, 0.25); g.fillEllipse(h.x, GY - 1, 22, 4);
      for (const s of this.pShots.getChildren()) {
        if (!s.active || !s.owner) continue;
        if (Math.abs(s.x - h.crate.x) < 9 && s.y > h.top && s.y < h.crateBottom - 2) { this.cutRope(h, s.owner); if (!s.spin) s.destroy(); break; }
      }
    }
  }
  cutRope(h, who) {
    if (h.cut) return; h.cut = true;
    h.rope.clear(); h.rope.lineStyle(2, 0xc9b38a); h.rope.lineBetween(h.x, h.top, h.x, h.top + 8);
    this.float(h.x, h.bottom - 4, 'SNAP!', '#ffffff');
    this.tweens.add({ targets: h.crate, x: h.x, y: GY - 8, angle: 20, duration: 260 + (GY - h.crateBottom) * 2, ease: 'Quad.In', onComplete: () => {
      const hit = this.enemies.filter(e => !e.dead && e.type !== 'boss' && Math.abs(e.spr.x - h.x) < 18 && e.spr.y > GY - 40);
      hit.forEach(e => { if (e.d.tory) e.flee(); else this.damageEnemy(e, 99, h.x, 0, who); });
      this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - h.x) < 20) { this.hitLantern(l); this.hitLantern(l); } });
      this.cameras.main.shake(90, 0.006); this.puff(h.x, GY - 6); this.puff(h.x + 8, GY - 10);
      this.float(h.x, GY - 30, hit.some(e => !e.d.tory) ? 'SPECIAL DELIVERY!' : Phaser.Utils.Array.GetRandom(['Tea overboard!', 'No taxation!']), '#ffd27f');
      this.addDollars(1, h.x, GY - 24, 0.35);
      this.tweens.add({ targets: h.crate, alpha: 0, scaleY: 0.3, y: GY - 2, duration: 300, onComplete: () => h.crate.destroy() });
    } });
  }
  ledgeUnder(b) { return this.ledges.find(l => Math.abs(l.body.top - b.bottom) < 3 && b.right > l.body.left && b.left < l.body.right); }
  addLedge(x, top, w, look = 'beam', draw = true) {
    const r = this.add.rectangle(x + w / 2, top + 3, w, 6, 0, 0); this.physics.add.existing(r, true);
    r.isLedge = true; r.bounce = look === 'awning'; this.ledges.push(r);
    if (draw) this.add.tileSprite(x, top, w, 6, look).setOrigin(0).setDepth(3);
    return r;
  }
  addBreakable(x, surface, key, tea) { const c = this.mcrates.create(x, surface - 8, key).setDepth(4); c.hp = tea ? 1 : 3; c.broken = false; c.tea = !!tea; return c; }
  buildSquare() {
    this.puddles = [];
    // Balconies on both sides (he can't climb them) + an awning in the middle to bounce over him.
    this.addLedge(6, GY - 46, 86); this.addLedge(W - 92, GY - 46, 86);
    this.addLedge(150, GY - 82, 84);
    const g = this.add.graphics().setDepth(2.5); g.fillStyle(0x3b2a1a); [[10, GY - 40], [86, GY - 40], [W - 88, GY - 40], [W - 12, GY - 40]].forEach(([x, y]) => g.fillRect(x, y, 3, 40));
    // The customs desk (phase 1). Low shots hit the desk; jump to reach his head.
    const d = this.addBlock(262, GY - 18, 62, 18, null);
    const look = this.add.container(293, GY - 9).setDepth(9);
    const dg = this.add.graphics(); dg.fillStyle(0x5e3b20); dg.fillRect(-31, -9, 62, 18); dg.fillStyle(0x8a5a34); dg.fillRect(-33, -11, 66, 4); dg.fillStyle(0xf4efe2); dg.fillRect(-20, -15, 12, 4); dg.fillRect(8, -16, 10, 5); dg.fillStyle(0xc0392b); dg.fillRect(12, -15, 3, 3);
    look.add(dg); d.look = look; this.desk = d;
  }
  buildDocks() {
    this.posts = [];
    for (const sec of this.plan) for (const p of sec.build(this, sec.x0)) this.posts.push({ x: p[1], g: [[p[0], 0, p[2], p[3]]] });
    this.posts.sort((a, b) => a.x - b.x);
    // signpost
    const sign = this.add.graphics().setDepth(1); sign.fillStyle(0x5e3b20); sign.fillRect(this.levelW - 50, GY - 34, 3, 34);
    sign.fillStyle(0xe8dcc0); sign.fillTriangle(this.levelW - 66, GY - 40, this.levelW - 18, GY - 40, this.levelW - 10, GY - 33); sign.fillRect(this.levelW - 66, GY - 40, 48, 14);
    txt(this, this.levelW - 42, GY - 33, 'TOWN SQ.', 7, '#2b1d14', { stroke: '#e8dcc0', strokeThickness: 0 }).setOrigin(0.5).setDepth(1);
  }
  drawBackground(isBoss) {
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
  makeHud() {
    this.hud = this.add.graphics().setScrollFactor(0).setDepth(290);
    this.hudTxt = RUN.players.map((p, i) => txt(this, i ? W - 6 : 6, 4, '', 8).setOrigin(i ? 1 : 0, 0).setScrollFactor(0).setDepth(291));
    this.itemIcons = RUN.players.map(() => []);
    this.throwIcons = RUN.players.map(c => Array.from({ length: TRADES[c.trade].throws }, () => this.add.image(0, 0, TRADES[c.trade].throwKey).setScrollFactor(0).setDepth(291)));
    RUN.players.forEach((p, i) => this.refreshIcons(i));
    this.moneyTxt = txt(this, W / 2, 4, '', 8, '#ffd27f').setOrigin(0.5, 0).setScrollFactor(0).setDepth(291);
    this.goTxt = txt(this, W - 16, H / 2, 'GO! →', 14, '#ffd27f').setOrigin(1, 0.5).setScrollFactor(0).setDepth(291).setVisible(false);
    if (this.stage === 'boss') this.bossTxt = txt(this, W / 2, H - 16, 'THE STAMP MAN', 7).setOrigin(0.5, 1).setScrollFactor(0).setDepth(291).setVisible(false);
  }
  refreshIcons(i) {
    this.itemIcons[i].forEach(o => o.destroy()); this.itemIcons[i] = [];
    const items = RUN.players[i].items.slice(-12), right = i === 1;
    items.forEach((k, j) => this.itemIcons[i].push(this.add.image(right ? W - 10 - j * 10 : 10 + j * 10, 57, 'i_' + k).setScrollFactor(0).setDepth(291)));
  }
  drawHud() {
    const g = this.hud; g.clear();
    this.players.forEach((p, i) => {
      const cfg = p.cfg, right = i === 1, x0 = right ? W - 6 : 6;
      this.hudTxt[i].setText(`P${i + 1} ${p.t.name.toUpperCase()}${p.downed ? ' - DOWN!' : ''}`);
      for (let h = 0; h < cfg.maxHp; h++) { g.fillStyle(h < cfg.hp ? 0xc0392b : 0x3a2a20); g.fillRect(right ? x0 - 7 - h * 8 : x0 + h * 8, 19, 6, 6); }
      const bw = 64, bx = right ? x0 - bw : x0, full = cfg.special >= 100;
      g.fillStyle(0x2b1d14); g.fillRect(bx, 28, bw, 5);
      g.fillStyle(full && Math.floor(this.time.now / 150) % 2 ? 0xffffff : 0xe0b030); g.fillRect(bx, 28, bw * cfg.special / 100, 5);
      // throw charges: bright = ready, dim with a filling bar = recharging
      for (let k = 0; k < p.t.throws; k++) {
        const ix = right ? x0 - 6 - k * 15 : x0 + 6 + k * 15, ready = k < p.throws, ic = this.throwIcons[i][k];
        g.fillStyle(ready ? 0xf4e2b8 : 0x2b1d14, ready ? 1 : 0.6); g.fillRect(ix - 6, 34, 12, 12);
        g.lineStyle(1, ready ? 0xffd27f : 0x6a5a4a); g.strokeRect(ix - 6, 34, 12, 12);
        ic.setPosition(ix, 40).setScale(1.2).setAlpha(ready ? 1 : 0.2);
        if (!ready && k === p.throws) { g.fillStyle(0xffd27f); g.fillRect(ix - 6, 47, 12 * p.throwT / (p.t.throwCd * cfg.cd), 2); }
      }
    });
    this.moneyTxt.setText(`$${Math.floor(RUN.dollars)} Continental`);
    if (this.boss && !this.boss.dead) {
      this.bossTxt.setVisible(true);
      g.fillStyle(0x2b1d14); g.fillRect(W / 2 - 101, H - 13, 202, 8);
      g.fillStyle(0xc0392b); g.fillRect(W / 2 - 100, H - 12, 200 * Math.max(0, this.boss.hp) / this.boss.maxHp, 6);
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
      const helper = this.players.find(q => !q.downed && Math.abs(q.x - p.x) < 28 && Math.abs(q.spr.y - p.spr.y) < 30);
      if (helper) { p.revive += dt; if (p.revive >= 1.2) p.reviveUp(); } else p.revive = Math.max(0, p.revive - dt);
    }
    if (!this.over && !this.done && this.players.every(p => p.downed)) {
      this.over = true; crier(this, 'Alas! The Revolution must wait...', 2200);
      this.time.delayedCall(2700, () => this.scene.start('End', { win: false }));
    }
    this.updateCamera();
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
  updateCamera() {
    const cam = this.cameras.main;
    if (this.levelW > W) {
      const live = this.players.filter(p => !p.downed), ref = live.length ? live : this.players;
      const ax = ref.reduce((s, p) => s + p.x, 0) / ref.length;
      const maxX = this.lock ? this.lockX : this.levelW - W;
      const target = Math.min(ax - W * 0.42, maxX);
      if (target > cam.scrollX) cam.scrollX = Math.min(target, cam.scrollX + 4);
      if (this.water) this.water.tilePositionX = cam.scrollX * 0.6 + this.time.now * 0.01;
    }
    for (const p of this.players) p.spr.x = Phaser.Math.Clamp(p.spr.x, cam.scrollX + 6, cam.scrollX + W - 6);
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
    const exit = this.players.find(p => !p.downed && p.x >= this.levelW - 30);
    if (!this.done && !this.over && exit) {
      this.done = true; this.players.forEach(p => { p.invuln = 99; });
      this.addDollars(2, exit.x - 20, exit.spr.y - 20);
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
      const out = sp.y > GY + 4 || sp.x < cam.scrollX - 30 || sp.x > cam.scrollX + W + 30;
      const still = Math.abs(sp.body.velocity.x) < 1 && (e.state === 'walk' || e.state === 'arrive') && (sp.x < cam.scrollX + 10 || sp.x > cam.scrollX + W - 10);
      e.stuckT = (out || still) ? (e.stuckT || 0) + dt : 0;
      const jammed = e.wantVx && Math.abs(sp.body.velocity.x) < 2 && Math.abs(sp.body.velocity.y) < 2 && e.type !== 'cannon';
      e.jamT = jammed ? (e.jamT || 0) + dt : 0;
      if (e.jamT > 3) {
        const p = this.players.find(q => !q.downed) || this.players[0], side = sp.x < p.x ? -1 : 1;
        sp.setPosition(Phaser.Math.Clamp(p.x + side * 110, cam.scrollX + 16, cam.scrollX + W - 16), 40); sp.body.setVelocity(0, 0); e.jamT = 0;
      }
      if (out && sp.y > GY + 4 || e.stuckT > 2) {
        sp.setPosition(Phaser.Math.Clamp(sp.x, cam.scrollX + 24, cam.scrollX + W - 24), GY - 40); sp.body.setVelocity(0, 0); e.stuckT = 0;
      }
    }
    // Last resort: if a locked wave or the final screen has had no reachable enemy for 5s, move on anyway.
    if (this.stage !== 'docks' || this.done) return;
    const waiting = !!this.lock && this.pendingSpawns === 0;
    const visible = this.enemies.some(e => !e.gone && e.spr.x > cam.scrollX - 10 && e.spr.x < cam.scrollX + W + 10);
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
      if (e.dead || e.type !== 'lightbob' || e.spr.x > cam.scrollX + 4) continue;
      const x = cam.scrollX + 3, y = e.spr.y;
      g.fillStyle(0xc0392b, 0.9); g.fillTriangle(x, y, x + 9, y - 6, x + 9, y + 6);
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
      const cam = this.cameras.main, busy = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && e.type !== 'cannon' && e.spr.x > cam.scrollX - 20 && e.spr.x < cam.scrollX + W + 20);
      if (!busy) { this.lbIntroDone = true; this.lbIntroT = 8; this.spawn('lightbob', -0.05); }
    }
    if (this.lbIntroT > 0) { this.lbIntroT -= this.game.loop.delta / 1000; if (this.enemies.some(e => !e.dead && e.type === 'lightbob')) return; }
    if (!this.alarm) return;
    // Rest beats: reinforcements stop, so the next wave feels like a wave.
    if (sec.rest || !sec.mix) {
      // Off-screen stragglers lose track of you, so a rest beat is actually restful.
      if (sec.rest) { const cam = this.cameras.main; this.enemies.forEach(e => { if (!e.dead && !e.gone && e.type !== 'cannon' && !e.d.tory && (e.spr.x < cam.scrollX - 40 || e.spr.x > cam.scrollX + W + 40)) { e.gone = true; e.dead = true; e.cleanup(0); } }); }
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
  spawn(type, frac, y = 60) {
    const x = Phaser.Math.Clamp(this.cameras.main.scrollX + frac * W, 12, this.levelW - 12);
    const e = new Enemy(this, type, x, y); this.enemies.push(e); return e;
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
      if (e.dead || !I(r, e.spr.getBounds())) continue;
      if (e.d.tory) { if (Math.random() < 0.4) this.say(e.spr, 'Hmph!', 0.6); continue; }
      this.damageEnemy(e, dmg, p.x, knock, p); hit = true;
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && I(r, l.getBounds())) { this.hitLantern(l); hit = true; } });
    (this.hangers || []).forEach(h => { if (!h.cut && I(r, new Phaser.Geom.Rectangle(h.x - 8, h.top, 16, h.crateBottom - h.top))) { this.cutRope(h, p); hit = true; } });
    this.eShots.getChildren().slice().forEach(s => { if ((s.kind === 'ball' || s.kind === 'paper') && I(r, s.getBounds())) { this.float(s.x, s.y, 'PING!', '#ffffff'); s.destroy(); } });
    if (hit) this.puff(cx + p.face * 6, cy);
  }
  meleeTarget(p) {
    const sp = p.spr, x0 = p.face > 0 ? sp.x - 4 : sp.x - 26;
    const r = new Phaser.Geom.Rectangle(x0, sp.y - 16, 30, 32), I = Phaser.Geom.Intersects.RectangleToRectangle;
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      if (e.dead || e.d.tory || (e.type === 'boss' && e.state === 'intro') || !I(r, e.spr.getBounds())) continue;
      const d = Math.abs(e.spr.x - sp.x); if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  meleeKill(p, e) {
    const sp = p.spr;
    this.time.delayedCall(50, () => {
      if (!sp.active || e.dead) return;
      this.damageEnemy(e, e.type === 'boss' ? 6 * p.cfg.dmg : e.hp + 99, p.x, 200, p);
      this.float(e.spr.x, e.spr.y - 14, Phaser.Utils.Array.GetRandom(p.cfg.trade === 'blacksmith' ? ['CLANG!', 'BONK!'] : ['WHACK!', 'THWAP!']), '#ffffff');
      this.puff(e.spr.x, e.spr.y);
      this.cameras.main.shake(60, 0.004);
    });
    // a swing also knocks musket balls out of the air
    const r = new Phaser.Geom.Rectangle(p.face > 0 ? sp.x - 4 : sp.x - 26, sp.y - 16, 30, 32);
    this.eShots.getChildren().slice().forEach(s => {
      if (!Phaser.Geom.Intersects.RectangleToRectangle(r, s.getBounds())) return;
      if (s.kind === 'ball' || s.kind === 'paper') { this.float(s.x, s.y, 'PING!', '#ffffff'); s.destroy(); }
      else if (s.kind === 'bomb') this.defuse(s);
    });
  }
  noise(x, r) { for (const e of this.enemies) if (!e.aware && !e.dead && Math.abs(e.spr.x - x) < r) e.alert(); }
  onAlarm() { if (!this.alarm) { this.alarm = true; this.trickleT = 4; } }
  spawnIdle(type, x, activity, surface = GY) {
    const e = new Enemy(this, type, x, surface - (type === 'cannon' ? 7 : 9)); this.enemies.push(e);
    if (type === 'tory') { e.state = 'signal'; e.face = -1; e.placeLantern(); e.aware = false; e.activity = 'pamphlet'; e.idleT = 0; }
    else e.setIdle(activity);
    return e;
  }
  updatePosts() {
    const cam = this.cameras.main;
    while (this.postIdx < this.posts.length && this.posts[this.postIdx].x < cam.scrollX + W + 90) {
      const p = this.posts[this.postIdx++];
      let cardFace = this.cardFace || 1;
      p.g.forEach(([type, dx, act, y]) => { const e = this.spawnIdle(type, p.x + dx, act || 'sentry', y); if (act === 'cards') { e.face = cardFace; cardFace = -cardFace; } });
      this.cardFace = cardFace;
    }
  }
  defuse(b) { if (!b.active) return; this.float(b.x, b.y - 8, 'Fizzle!', '#ffffff'); this.puff(b.x, b.y); b.destroy(); }
  spark(x, y) { const c = this.add.image(x, y, 'rivet').setDepth(15).setTint(0xffe08a); this.tweens.add({ targets: c, alpha: 0, scale: 0.3, duration: 120, onComplete: () => c.destroy() }); }
  // Redcoat quips are a treat: at most QUIP_BUDGET per level, spaced well apart.
  quipReady(chance = 0.35) { const now = this.time.now; if (this.quipsLeft <= 0 || now - this.lastQuip < 20000 || Math.random() > chance) return false; this.lastQuip = now; this.quipsLeft--; return true; }
  meleeCrate(p) {
    const sp = p.spr;
    return this.mcrates.getChildren().find(c => !c.broken && Math.abs(c.y - sp.y) < 22 && (p.face > 0 ? c.x - sp.x : sp.x - c.x) > -6 && Math.abs(c.x - sp.x) < 26);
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
    c.broken = true; c.body.enable = false; this.puff(c.x, c.y); this.puff(c.x + 6, c.y - 4);
    if (c.tea) {
      this.tweens.add({ targets: c, x: c.x + 30, y: c.y - 30, angle: 300, alpha: 0, duration: 600, ease: 'Quad.Out', onComplete: () => c.destroy() });
      this.float(c.x, c.y - 12, Phaser.Utils.Array.GetRandom(['Tea overboard!', 'SPLASH!', 'No taxation!']), '#ffffff');
      this.addDollars(1, c.x, c.y - 24, 0.3);
      return;
    }
    this.tweens.add({ targets: c, alpha: 0, scaleY: 0.3, y: c.y + 6, duration: 250, onComplete: () => c.destroy() });
    const r = Math.random();
    if (r < 0.25) { this.float(c.x, c.y - 12, 'Loot!', '#ffd27f'); this.spawnPickup(c.x, c.y - 6, Phaser.Utils.Array.GetRandom(itemPool())); }
    else if (r < 0.6) {
      const e = this.spawn('regular', 0.5, c.y - 12); e.spr.x = c.x; e.cool = 1.5;
      this.say(e.spr, 'wait is it teatime rn?', 1.4);
      if (this.lock) this.lock.members.push(e);
    } else { this.float(c.x, c.y - 12, "It's just tea.", '#ffffff'); this.addDollars(1, c.x, c.y - 24); }
  }
  maybeDrop(e) {
    if (e.d.tory || this.done) return;
    const chance = (e.type === 'grenadier' ? 0.03 : 0.012) * RUN.dropMul;
    if (Math.random() < chance) { this.spawnPickup(e.spr.x, e.spr.y - 8, Phaser.Utils.Array.GetRandom(itemPool())); return; }
    // snacks: food heals, coffee/tea fills the special meter
    if (Math.random() < (e.type === 'grenadier' ? 0.12 : 0.07)) {
      const hurt = this.players.some(p => !p.downed && p.cfg.hp < p.cfg.maxHp), r = Math.random();
      const key = r < (hurt ? 0.6 : 0.35) ? (Math.random() < 0.8 ? 'f_cake' : 'f_turkey') : (Math.random() < 0.6 ? 'f_coffee' : 'f_tea');
      this.spawnPickup(e.spr.x, e.spr.y - 8, key);
    }
  }
  spawnPickup(x, y, key) {
    const pk = this.pickups.create(x, y, 'i_' + key); pk.setDepth(12); pk.key = key; pk.life = 14;
    pk.body.setVelocity(Phaser.Math.Between(-30, 30), -170); pk.body.setBounce(0.3); pk.body.setDragX(120);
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
        s1.setPosition(pk.x + Math.cos(a) * 9, pk.y + Math.sin(a) * 6).setAlpha(0.5 + 0.5 * Math.sin(t / 90));
        s2.setPosition(pk.x - Math.cos(a) * 9, pk.y - Math.sin(a) * 6).setAlpha(0.5 + 0.5 * Math.cos(t / 90));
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
      this.float(p.x, p.spr.y - 16, f.label, f.hp ? '#7fe07f' : '#ffd27f');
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
  ember(x, y) { const c = this.add.image(x + Phaser.Math.Between(-4, 4), y, 'rivet').setDepth(15); this.tweens.add({ targets: c, y: y - 10, alpha: 0, duration: 400, onComplete: () => c.destroy() }); }
  teaSpill(x, y, owner) {
    const c = this.add.image(x, y, 'dust').setDepth(15).setTint(0x9b6b43).setScale(2); this.tweens.add({ targets: c, scale: 4, alpha: 0, duration: 350, onComplete: () => c.destroy() });
    this.float(x, y - 16, 'SCALDED!', '#ffb347');
    for (const e of this.enemies) if (!e.dead && !e.d.tory && Math.abs(e.spr.x - x) < 30 && Math.abs(e.spr.y - y) < 24) this.damageEnemy(e, 2 * owner.cfg.dmg, x, 30, owner, false);
  }
  makeMilitia() {
    const sp = this.physics.add.sprite(30, GY - 12, 'militia'); sp.setDepth(9); sp.body.setSize(8, 14).setOffset(2, 2);
    this.physics.add.collider(sp, this.solids);
    this.physics.add.collider(sp, this.ledges, null, (a, b) => { const o = a.isLedge ? b : a, l = a.isLedge ? a : b; return o.body.velocity.y >= 0 && o.body.bottom - o.body.deltaY() <= l.body.top + 3; });
    this.militia = { spr: sp, cd: 1.2, face: 1 };
    this.time.delayedCall(800, () => this.say(sp, 'Lesser Puddington stand up!', 1.4));
  }
  updateMilitia(dt) {
    const m = this.militia; if (!m) return;
    const lead = this.players.find(p => !p.downed) || this.players[0], sp = m.spr, b = sp.body, cam = this.cameras.main;
    const dx = lead.x - lead.face * 22 - sp.x;
    b.setVelocityX(Math.abs(dx) > 6 ? Math.sign(dx) * Math.min(140, Math.abs(dx) * 4) : 0);
    if ((b.blocked.down || b.touching.down) && (b.blocked.left || b.blocked.right || lead.spr.y < sp.y - 24)) b.setVelocityY(-380);
    if (Math.abs(lead.x - sp.x) > 120 || lead.spr.y < sp.y - 70) sp.setPosition(lead.x - lead.face * 18, lead.spr.y - 10);
    sp.x = Phaser.Math.Clamp(sp.x, cam.scrollX + 6, cam.scrollX + W - 6);
    m.cd -= dt;
    let tgt = null, best = 230;
    for (const e of this.enemies) { if (e.dead || e.d.tory) continue; const d = Math.abs(e.spr.x - sp.x); if (d < best && Math.abs(e.spr.y - sp.y) < 30 && e.spr.x > cam.scrollX && e.spr.x < cam.scrollX + W) { best = d; tgt = e; } }
    if (tgt) {
      m.face = tgt.spr.x < sp.x ? -1 : 1;
      if (m.cd <= 0) { m.cd = 1.1; this.shoot(lead, 'mball', sp.x + m.face * 8, sp.y - 2, m.face * 300, 0, { dmg: 1.5, life: 0.9 }); this.puff(sp.x + m.face * 10, sp.y - 2); }
    } else m.face = lead.face;
    sp.setFlipX(m.face < 0);
  }
  updateCart(dt) {
    if (!this.cart) return;
    this.shopCd -= dt;
    const near = !this.done && !this.over && this.players.find(p => !p.downed && Math.abs(p.x - this.cart.x) < 28 && p.spr.body.blocked.down);
    const cam = this.cameras.main, hot = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && e.spr.x > cam.scrollX && e.spr.x < cam.scrollX + W);
    this.cartPrompt.setVisible(!!near).setText(hot ? 'Not while there\'s shooting!' : IS_TOUCH ? 'Tap SHOP' : RUN.players.length > 1 ? 'E / Enter: Shop' : 'E: Shop');
    showActButton(!!near && !hot, 'SHOP');
    if (!near || hot || this.shopCd > 0) return;
    if (this.players.some(p => !p.downed && Math.abs(p.x - this.cart.x) < 28 && p.lastAct)) {
      this.players.forEach(p => { p.lastAct = false; });
      showActButton(false);
      this.scene.launch('Shop', { who: near.idx });
      this.scene.pause();
    }
  }
  ironDrop(p) {
    this.cameras.main.shake(140, 0.01); this.noise(p.x, 160);
    [-1, 1].forEach(d => { const du = this.add.image(p.x, GY - 4, 'dust').setDepth(12); this.tweens.add({ targets: du, x: p.x + d * 46, scale: 2.2, alpha: 0, duration: 300, onComplete: () => du.destroy() }); });
    for (const e of this.enemies) {
      if (e.dead || e.d.tory) continue;
      if (Math.abs(e.spr.x - p.x) < 58 && Math.abs(e.spr.y - p.spr.y) < 32) {
        this.damageEnemy(e, 2 * p.cfg.dmg, p.x, 140, p); if (!e.dead) e.stun = e.type === 'boss' ? 0.4 : 1.3;
      }
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - p.x) < 40) this.hitLantern(l); });
    this.mcrates.getChildren().forEach(c => { if (!c.broken && Math.abs(c.x - p.x) < 40) this.hitMCrate(c, 3); });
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
    s.hitSet.add(e); this.damageEnemy(e, s.dmg, s.x, s.kind === 'shoe' ? 90 : 40, s.owner);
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
      const b = e.spr.getBounds();
      if (Math.abs(b.centerX - x) < r + b.width / 2 && Math.abs(b.centerY - y) < r + b.height / 2) this.damageEnemy(e, dmg, x, 120, owner);
    }
    this.lanterns.getChildren().forEach(l => { if (!l.broken && Math.abs(l.x - x) < r + 4 && Math.abs(l.y - y) < r + 8) { this.hitLantern(l); this.hitLantern(l); } });
    this.mcrates.getChildren().forEach(c => { if (!c.broken && Math.abs(c.x - x) < r + 8 && Math.abs(c.y - y) < r + 8) this.hitMCrate(c, 3); });
    if (kind === 'bag') for (let i = 0; i < 3; i++) this.shoot(owner, 'coin', x, y - 4, Phaser.Math.Between(-120, 120), Phaser.Math.Between(-200, -120), { dmg: owner.cfg.dmg, grav: true, life: 0.9 });
  }
  burst(s) {
    const x = s.x, y = s.y, owner = s.owner, dmg = s.dmg; s.destroy();
    this.puff(x, y);
    for (let i = 0; i < 8; i++) { const a = -Math.PI * (0.1 + 0.8 * i / 7); this.shoot(owner, 'coin', x, y - 3, Math.cos(a) * 200, Math.sin(a) * 220, { dmg, grav: true, life: 1, pierce: 1 }); }
  }
  damageEnemy(e, dmg, fromX, knock, owner, proc = true) {
    if (e.dead) return;
    const sp = e.spr, oc = owner && owner.cfg;
    if (!e.aware) {
      // Surprise! The first hit on a guard who hasn't noticed you lands hard.
      if (e.type !== 'boss' && !e.d.tory) { dmg *= 3; this.float(sp.x, sp.y - 20, 'SURPRISE!', '#ffd27f'); }
      e.alert();
    }
    if (proc && oc) {
      if (oc.crit && Math.random() < oc.crit) { dmg *= 2; this.float(sp.x, sp.y - 18, 'CRIT!', '#ffd27f'); }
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
    this.float(l.x, l.y - 6, 'SMASH!', '#ffd27f');
    this.tweens.add({ targets: l, y: GY - 3, angle: 120, duration: 400, ease: 'Bounce.Out' });
    if (l.owner) l.owner.flee();
  }
  updateLanterns(dt) {
    const g = this.fx;
    for (const l of this.lanterns.getChildren()) {
      if (l.broken || this.done || (l.owner && !l.owner.aware)) continue;
      l.charge += dt / 6;
      l.setTexture(l.charge > 0.12 && (l.charge > 0.6 || Math.random() < 0.7) ? 'lanternlit' : 'lantern');
      g.fillStyle(0x2b1d14); g.fillRect(l.x - 13, l.y - 14, 26, 4);
      g.fillStyle(l.charge > 0.75 && Math.floor(this.time.now / 120) % 2 ? 0xffffff : 0xffb347); g.fillRect(l.x - 12, l.y - 13, 24 * Math.min(1, l.charge), 2);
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
    if (kind === 'ball') { s.setFlipX(false); s.setRotation(Math.atan2(vy, vx)); s.body.setSize(5, 5); s.body.setOffset(vx < 0 ? 2 : 9, 2); }
    else if (kind === 'cball') { s.body.setSize(8, 8).setOffset(3, 3); }
    else if (kind === 'bomb') { s.body.setSize(9, 9).setOffset(2.5, 4); }
    else if (kind === 'paper') { s.body.setSize(10, 8).setOffset(3, 2.5); }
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
    this.cameras.main.shake(250, 0.02); this.puff(e.spr.x - 14, GY - 4); this.puff(e.spr.x + 14, GY - 4);
    if (e.phase === 3) this.puddles.push({ x: e.spr.x + e.face * 24, t: 6 });
    [-1, 1].forEach(d => this.eshoot('wave', e.spr.x + d * 16, GY - 5, d * 190, 0, { life: 2.6 }));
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
    this.tweens.add({ targets: d.look, x: '-=60', y: '-=40', angle: -200, alpha: 0, duration: 700, ease: 'Quad.Out' });
    for (let i = 0; i < 6; i++) { const p = this.add.image(d.x, d.y - 10, 'paper').setDepth(14); this.tweens.add({ targets: p, x: d.x + Phaser.Math.Between(-90, 60), y: GY - 4, angle: Phaser.Math.Between(-400, 400), alpha: 0, duration: 1100, onComplete: () => p.destroy() }); }
    this.desk = null;
  }
  updatePuddles(dt) {
    if (!this.puddles) return;
    const g = this.fx;
    this.puddles = this.puddles.filter(p => (p.t -= dt) > 0);
    for (const p of this.puddles) { g.fillStyle(0xc0392b, Math.min(0.55, p.t / 2)); g.fillEllipse(p.x, GY - 1, 52, 7); }
  }
  inkAt(x, y) { return this.puddles && y > GY - 20 && this.puddles.some(p => Math.abs(p.x - x) < 26); }
  bossContact() {
    const b = this.boss; if (!b || b.dead || !(b.state === 'charge' || (b.state === 'air' && b.spr.body.velocity.y > 0))) return;
    const bb = b.spr.getBounds();
    for (const p of this.players) if (!p.downed && Phaser.Geom.Intersects.RectangleToRectangle(bb, p.spr.getBounds())) p.hurt(1);
  }
  bossDown(e) {
    this.done = true; this.players.forEach(p => { p.invuln = 99; }); this.puddles = [];
    this.enemies.forEach(o => { if (o !== e && !o.dead) o.die(); });
    this.eShots.clear(true, true);
    const sp = e.spr;
    this.say(sp, 'I\'m leaving a 1-star review', 2);
    this.tweens.add({ targets: e.stamp, x: sp.x + 60, y: GY - 8, angle: 400, duration: 700, ease: 'Quad.Out' });
    this.tweens.add({ targets: sp, angle: -e.face * 90, y: GY - 14, duration: 500, ease: 'Bounce.Out' });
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
        const g = this.fx, lx = s.landX !== undefined ? s.landX : s.x, ly = s.landY !== undefined ? s.landY : GY - 1;
        if (s.landed) {
          s.fuse -= dt; s.setAlpha(Math.floor(s.fuse * (s.fuse < 0.4 ? 24 : 10)) % 2 ? 0.5 : 1);
          g.fillStyle(0xc0392b, 0.25); g.fillEllipse(lx, ly, BOMB_R * 2, 8); g.lineStyle(2, 0xc0392b, 0.6 + 0.4 * (1 - s.fuse)); g.strokeEllipse(lx, ly, BOMB_R * 2, 8);
          if (s.fuse <= 0) { this.explode(s); continue; }
        } else { g.fillStyle(0xc0392b, 0.18); g.fillEllipse(lx, ly, BOMB_R * 2, 8); g.fillStyle(0x2b1d14, 0.4); g.fillEllipse(lx, ly, 14, 4); g.lineStyle(2, 0xc0392b, 0.8); g.strokeEllipse(lx, ly, BOMB_R * 2, 8); }
      }
      if (s.life <= 0 || s.x < cam.scrollX - 50 || s.x > cam.scrollX + W + 50 || s.y > H + 30) s.destroy();
    }
  }
  // --- feedback ---
  addDollars(n, x, y, chance = 1) {
    if (Math.random() > chance) return;
    RUN.dollars += n * RUN.dollarMul * (RUN.players.some(p => p.trade === 'merchant') ? 1.25 : 1);
    this.float(x, y, '+$' + n, '#ffd27f');
  }
  float(x, y, s, color) { const t = txt(this, x, y, s, 8, color).setOrigin(0.5).setDepth(160); this.tweens.add({ targets: t, y: y - 18, alpha: 0, duration: 800, onComplete: () => t.destroy() }); }
  boom(x, y, r) { const c = this.add.image(x, y, 'boom').setDepth(15).setScale(r / 12); this.tweens.add({ targets: c, scale: r / 8, alpha: 0, duration: 300, onComplete: () => c.destroy() }); }
  puff(x, y) { const c = this.add.image(x, y, 'dust').setDepth(15).setAlpha(0.9); this.tweens.add({ targets: c, scale: 2, alpha: 0, y: y - 6, duration: 350, onComplete: () => c.destroy() }); }
  say(spr, msg, dur = 0.9) {
    const t = this.add.text(spr.x, spr.y - 12, msg, { fontFamily: FONT, fontStyle: 'bold', fontSize: '10px', color: '#2b1d14', backgroundColor: '#f4efe2', padding: { x: 2, y: 1 }, resolution: 3 }).setOrigin(0.5, 1).setDepth(150);
    this.bubbles.push({ t, spr, life: dur });
  }
  updateBubbles(dt) {
    this.bubbles = this.bubbles.filter(b => {
      b.life -= dt;
      if (b.life <= 0) { b.t.destroy(); return false; }
      if (b.spr.active) { const cx = this.cameras.main.scrollX, hw = b.t.width / 2 + 2; b.t.setPosition(Phaser.Math.Clamp(b.spr.x, cx + hw, cx + W - hw), b.spr.y - b.spr.height / 2 - 3); }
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
    this.add.rectangle(W / 2, H / 2 + 4, W - 24, H - 40, 0x2b1d14).setStrokeStyle(2, 0x7a5230);
    txt(this, W / 2, 34, "THE PEDDLER'S CART", 13, '#ffd27f').setOrigin(0.5);
    txt(this, W / 2, 50, '"' + cart.line + '"', 8, '#f4efe2').setOrigin(0.5);
    this.wallet = txt(this, W / 2, 64, '', 8, '#ffd27f').setOrigin(0.5);
    this.cards = []; this.sel = 0;
    cart.stock.forEach((o, i) => {
      const x = W / 2 + (i - 1) * 118, y = 122;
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
  physics: { default: 'arcade', arcade: { gravity: { y: GRAV }, debug: false } },
  input: { gamepad: true, activePointers: 4 },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [Boot, Menu, Game, Upgrade, Shop, End],
}); };
// Wait (briefly) for the pixel font so text renders in it from the first frame.
const fontReady = document.fonts && document.fonts.load ? Promise.all(['Aa1$', '-...·→←↓↑★⤒'].map(t => document.fonts.load('700 16px "Nunito"', t))).catch(() => {}) : Promise.resolve();
Promise.race([fontReady, new Promise(r => setTimeout(r, 2500))]).then(startGame);
