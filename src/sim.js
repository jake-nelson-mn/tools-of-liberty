'use strict';
// ===== Tools of Liberty: the simulation =====
// Everything that decides what happens in a level lives here: data, dialogue, level layout, players,
// enemies, shots, pickups and timers. No Phaser and no DOM, so it runs headless (tests, and later the
// online host). It steps at a fixed 60 Hz, is driven only by per-player input bitmasks, takes all its
// randomness from one seeded generator, and snapshot()/restore() capture and rebuild the full state.
// The view (game.js) reads it to draw, and listens to sim.events for one-off effects (puffs, text, shake).
const W = 384, H = 216, GY = 188, GRAV = 900;
const TICK_HZ = 60, DT = 1 / TICK_HZ;
const MAX_PLAYERS = 4; // the data handles 1-4; the menu offers 1-2 for now

// ---------- Seeded randomness (mulberry32: one 32-bit word of state, so it snapshots as a number) ----------
function rngNext(o) {
  const a = (o.rng = (o.rng + 0x6D2B79F5) >>> 0);
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rngBetween = (o, a, b) => Math.floor(rngNext(o) * (b - a + 1) + a);
const rngPick = (o, arr) => arr[Math.floor(rngNext(o) * arr.length)];
function rngShuffle(o, arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rngNext(o) * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

// ---------- Input: one bitmask per player per tick ----------
// Keyboard, gamepad and touch fill these today; a remote player will be just another source.
// The *P bits are presses (true for the one tick the button went down).
const INPUT_BITS = { left: 1, right: 2, down: 4, attack: 8, jumpP: 16, attackP: 32, secP: 64, specP: 128, abilityP: 256, actP: 512 };
function encodeInput(o) { let m = 0; for (const k in INPUT_BITS) if (o[k]) m |= INPUT_BITS[k]; return m; }
function decodeInput(m) { const o = {}; for (const k in INPUT_BITS) o[k] = (m & INPUT_BITS[k]) !== 0; return o; }

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, k) => a + (b - a) * k;
// Inclusive rectangle test (same as Phaser.Geom.Intersects.RectangleToRectangle).
const touches = (a, b) => !(a.x + a.w < b.x || a.y + a.h < b.y || a.x > b.x + b.w || a.y > b.y + b.h);
// Strict test (same as Arcade's body overlap: edges that only touch don't count).
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
function hide(o, k, v) { Object.defineProperty(o, k, { value: v, writable: true, enumerable: false, configurable: true }); }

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
// British laws to repeal between levels. Repealed laws are gone for the run; the others stay "in effect".
const LAWS = [
  { id: 'quartering', name: 'Quartering Act', year: 1765, desc: 'Evict the Redcoat on your couch. +1 max health for all.', fn: run => run.players.forEach(p => { p.maxHp++; p.hp++; }) },
  { id: 'currency', name: 'Currency Act', year: 1764, desc: 'Print your own money! +50% Continental Dollars.', fn: run => { run.dollarMul *= 1.5; } },
  { id: 'townshend', name: 'Townshend Acts', year: 1767, desc: 'Untaxed lead. Shots pierce one more foe.', fn: run => run.players.forEach(p => { p.pierce++; }) },
  { id: 'sugar', name: 'Sugar Act', year: 1764, desc: 'Sugar rush! Move and attack faster.', fn: run => run.players.forEach(p => { p.speed *= 1.12; p.rate *= 0.88; }) },
  { id: 'stamp', name: 'Stamp Act', year: 1765, desc: 'No paperwork. Throws recharge 35% faster.', fn: run => run.players.forEach(p => { p.cd *= 0.65; }) },
  { id: 'teaact', name: 'Tea Act', year: 1773, desc: 'Tea everywhere. Foes drop items 50% more often.', fn: run => { run.dropMul *= 1.5; } },
  { id: 'mga', name: 'Massachusetts Government Act', year: 1774, desc: 'Town meetings are back! A militiaman joins you.', fn: run => { run.companion = true; } },
];
const SHOP = [
  { name: 'Hot Meal', desc: 'Heal 2 for everyone still standing.', price: 2, fn: run => run.players.forEach(c => { if (c.hp > 0) c.hp = Math.min(c.maxHp, c.hp + 2); }) },
  { name: 'Pot of Coffee', desc: 'Fills your special meter. Patriotic AND caffeinated.', price: 2, fn: run => run.players.forEach(c => { c.special = 100; }) },
  { name: 'Mystery Parcel', desc: 'A random item. No refunds.', price: 5, item: true },
];
const PEDDLER_LINES = ['Continental Dollars? Ugh. Fine.', 'Finest wares this side of the harbor!', 'No Redcoats in the shop, please.', 'Everything must go! Mostly the tea.'];

// ---------- Harbor Docks, built from a pacing template ----------
// Every level follows the same 8 beats (opener, wave 1, stop, set piece, twist, rest, finale, breather).
// Each beat has hand-made variants; a run picks one per beat. Rest beats pause reinforcements.
// posts: [type, x, activity, surfaceY]. mix: who arrives as reinforcements while you're in this section.
const DOCKS_TEMPLATE = (() => {
  const D = GY, L1 = GY - 48, L2 = GY - 88, DECK = GY - 28, Y1 = GY - 78, NEST = GY - 118;
  const ship = (sc, x0) => {
    sc.addBlock(x0 + 40, D - 16, 32, 16, 'crates');
    sc.addBlock(x0 + 80, DECK, 700, 28, 'hull');
    sc.decor.push({ k: 'masts', x0, deck: DECK, nest: NEST }); // two masts with sails + the crow's nest (drawn by the view)
    sc.addLedge(x0 + 195, Y1, 95); sc.addLedge(x0 + 320, D - 92, 120); sc.addLedge(x0 + 495, Y1, 95);
    sc.addLedge(x0 + 525, NEST, 40);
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

// ---------- A run (carries over between levels) ----------
// almanac: item keys discovered before the run started. The run keeps its own copy so the same seed
// gives the same item pool no matter what was discovered since; the view saves new discoveries.
function createRun(trades, seed, almanac = []) {
  seed = seed >>> 0;
  return {
    seed, rng: seed, almanac: almanac.slice(),
    dollars: 0, picked: [], repealed: [], dollarMul: 1, dropMul: 1, companion: false,
    players: trades.slice(0, MAX_PLAYERS).map(t => ({ trade: t, maxHp: TRADES[t].hp, hp: TRADES[t].hp, dmg: 1, rate: 1, cd: 1, meter: 1, speed: 1, special: 0,
      items: [], extraShots: 0, block: 0, burn: 0, crit: 0, tea: 0, ledger: 0, pierce: 0 })),
  };
}
function itemPool(run) { return ITEM_KEYS.filter(k => !ITEMS[k].trade || run.almanac.includes(k) || run.players.some(p => p.trade === ITEMS[k].trade)); }
// Each level gets its own seed, drawn from the run's generator.
function levelSeed(run) { return (rngNext(run) * 4294967296) >>> 0; }
function startLevel(run, stage, opts = {}) { return new Sim(Object.assign({ run, stage, seed: levelSeed(run) }, opts)); }

// Sprite frame sizes the simulation needs for hitboxes (Phaser Arcade sizes a body from its frame).
// They must match the art: Boot checks every entry against the real textures and reports mismatches.
const FRAMES = {
  blacksmith: [12, 16], merchant: [12, 16], militia: [12, 14],
  regular: [16, 15], grenadier: [12, 17], tory: [12, 15], lightbob: [14, 14], taxman: [12, 14], cannon: [22, 14], boss: [40, 44],
  rivet: [4, 3], coin: [5, 5], shoe: [7, 7], purse: [8, 8], anvil: [16, 8], bag: [11, 12], mball: [4, 4],
  ball: [16, 9], cball: [14, 14], bomb: [14, 15], paper: [16, 13], wave: [16, 9],
  lantern: [6, 7], mcrate: [16, 16], teacrate: [16, 16],
  i_f_cake: [8, 8], i_f_turkey: [8, 8], i_f_coffee: [8, 8], i_f_tea: [9, 8], i_rivets: [8, 8], i_apron: [8, 8], i_coals: [8, 8],
  i_dice: [8, 8], i_tea: [8, 8], i_ledger: [8, 8], i_wig: [8, 8], i_watch: [8, 8],
};

// ---------- Bodies and physics (a small, deterministic copy of the Phaser Arcade rules the game used) ----------
// x, y is the sprite's centre. The hitbox (bw x bh) sits at (bx, by) from the frame's top-left corner.
function makeBody(id, key, x, y, o = {}) {
  const sc = o.scale || 1, [fw, fh] = (FRAMES[key] || [8, 8]).map(v => v * sc);
  return {
    id, key, x, y, px: x, py: y, vx: 0, vy: 0, dx: 0, dy: 0,
    fw, fh, bw: o.bw !== undefined ? o.bw : fw, bh: o.bh !== undefined ? o.bh : fh, bx: o.bx || 0, by: o.by || 0,
    grav: !!o.grav, gy: 0, bounce: o.bounce || 0, dragX: 0, maxVy: o.maxVy || 0, body: true,
    onFloor: false, onCeil: false, wallL: false, wallR: false,
  };
}
const bl = o => o.x - o.fw / 2 + o.bx, bt = o => o.y - o.fh / 2 + o.by;
const br = o => bl(o) + o.bw, bb = o => bt(o) + o.bh;
const box = o => ({ x: bl(o), y: bt(o), w: o.bw, h: o.bh });           // the hitbox
const frameBox = o => ({ x: o.x - o.fw / 2, y: o.y - o.fh / 2, w: o.fw, h: o.fh }); // the whole sprite (Phaser getBounds)

function integrate(o, dt) {
  o.onFloor = o.onCeil = o.wallL = o.wallR = false;
  if (!o.body || o.static) { o.dx = o.dy = 0; return; }
  if (o.dragX) { const d = o.dragX * dt; o.vx = o.vx - d > 0 ? o.vx - d : o.vx + d < 0 ? o.vx + d : 0; }
  if (o.grav) o.vy += (GRAV + o.gy) * dt;
  if (o.maxVy && Math.abs(o.vy) > o.maxVy) o.vy = Math.sign(o.vy) * o.maxVy;
  o.dx = o.vx * dt; o.dy = o.vy * dt; o.x += o.dx; o.y += o.dy;
}
// Push a moving body out of a solid rectangle. Like Arcade: try the vertical axis first, and only
// separate on an axis if the overlap is small enough to have come from this step's movement.
const OVERLAP_BIAS = 4;
function collide(o, r, proc) {
  if (!o.body || !overlaps(box(o), r)) return false;
  if (proc && !proc()) return false;
  let sep = false, ov = 0;
  if (o.dy > 0) { ov = bb(o) - r.y; if (ov > Math.abs(o.dy) + OVERLAP_BIAS) ov = 0; }
  else if (o.dy < 0) { ov = bt(o) - (r.y + r.h); if (-ov > Math.abs(o.dy) + OVERLAP_BIAS) ov = 0; }
  if (ov !== 0) { o.y -= ov; o.vy = -o.vy * o.bounce; if (ov > 0) o.onFloor = true; else o.onCeil = true; sep = true; }
  if (overlaps(box(o), r)) {
    let ox = 0;
    if (o.dx > 0) { ox = br(o) - r.x; if (ox > Math.abs(o.dx) + OVERLAP_BIAS) ox = 0; }
    else if (o.dx < 0) { ox = bl(o) - (r.x + r.w); if (-ox > Math.abs(o.dx) + OVERLAP_BIAS) ox = 0; }
    if (ox !== 0) { o.x -= ox; o.vx = -o.vx * o.bounce; if (ox > 0) o.wallR = true; else o.wallL = true; sep = true; }
    else if (o.dx === 0 && o.dy === 0) sep = true; // resting inside it: Arcade still counts that as a collision
  }
  return sep;
}
// Ledges are one-way: you land on them from above and pass through from below.
const oneWay = (o, l) => o.vy >= 0 && bb(o) - o.dy <= l.y + 3;

// ---------- Player ----------
// Run-wide stats (hp, items, upgrades) live in run.players[idx]; this holds the in-level state.
class Player {
  constructor(sim, idx, x) {
    hide(this, 's', sim);
    const cfg = sim.run.players[idx];
    if (cfg.hp <= 0) cfg.hp = Math.ceil(cfg.maxHp / 2);
    Object.assign(this, makeBody(sim.newId(), cfg.trade, x, GY - 12, { bw: 8, bh: 14, bx: 2, by: 2, grav: true, maxVy: 700 }));
    this.idx = idx; this.trade = cfg.trade;
    this.throws = this.t.throws; this.throwT = 0; this.dropT = 0; this.pendingDash = 0;
    this.face = 1; this.cdMain = 0; this.cdSec = 0; this.cdDash = 0; this.dashT = 0; this.swingT = 0; this.invuln = 1; this.knockT = 0;
    this.dropping = false; this.downed = false; this.revive = 0; this.helpT = 0; this.jumps = 0; this.dj = false;
    this.kills = 0; this.hostile = false; this.lastAct = false;
  }
  get cfg() { return this.s.run.players[this.idx]; }
  get t() { return TRADES[this.trade]; }
  update(dt, c) {
    const t = this.t, cfg = this.cfg, s = this.s;
    this.invuln = Math.max(0, this.invuln - dt);
    if (this.downed) {
      this.vx = 0; this.helpT -= dt;
      if (this.helpT <= 0) { s.say(this, 'Help!', 0.8); this.helpT = 2.2; }
      return;
    }
    const onG = this.onFloor;
    const mx = (c.right ? 1 : 0) - (c.left ? 1 : 0);
    if (mx && this.swingT <= 0 && this.dashT <= 0) this.face = mx;
    this.cdMain -= dt; this.cdSec -= dt; this.cdDash -= dt;
    if (this.throws < t.throws) { this.throwT += dt; if (this.throwT >= t.throwCd * cfg.cd) { this.throwT = 0; this.throws++; } }
    if (onG && this.vy >= 0) { this.jumps = 0; this.dj = false; }
    const want = mx * t.speed * cfg.speed * (this.swingT > 0 && t.melee ? 0.55 : 1) * (onG && s.inkAt(this.x, this.y) ? 0.45 : 1);
    this.knockT -= dt;
    if (this.knockT > 0) { /* shoved: let the push play out */ }
    else if (this.dashT > 0) { this.dashT -= dt; this.vx = -this.face * 250; }
    else if (this.dropping) this.vx = 0;
    else if (this.dj && !onG) this.vx = lerp(this.vx, want, Math.min(1, dt * 3.5));
    else this.vx = want;
    this.dropT -= dt;
    const onLedge = onG && s.ledgeUnder(this);
    if (this.pendingDash > 0) { this.pendingDash -= dt; if (this.pendingDash <= 0) this.dash(true); }
    if (c.jumpP && c.down && onLedge) { this.dropT = 0.28; this.pendingDash = 0; this.vy = 60; }
    else if (c.jumpP && !this.dropping) {
      const boost = Math.min(1.06, cfg.speed);
      if (onG) { this.vy = -t.jump * boost; this.jumps = 1; }
      else if (this.jumps < 2) { this.vy = -t.jump2 * boost; this.jumps = 2; this.dj = true; s.puff(this.x, this.y + 8); }
    }
    if (c.abilityP) this.ability(onG);
    this.lastAct = c.actP;
    if (this.dropping && onG) { this.dropping = false; s.ironDrop(this); }
    if ((t.auto ? c.attack : c.attackP) && this.cdMain <= 0) this.main();
    if (c.secP && this.cdSec <= 0) { if (this.throws > 0) this.secondary(); else s.float(this.x, this.y - 16, 'No throws left!', '#f4efe2'); }
    if (c.specP && cfg.special >= 100) this.specialMove();
    this.swingT -= dt;
  }
  main() {
    // Metal Slug rule: up close, the basic attack becomes a one-hit melee; otherwise it fires.
    const cfg = this.cfg, s = this.s;
    this.hostile = true; s.noise(this.x, 140);
    const target = s.meleeTarget(this);
    if (target) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; s.meleeKill(this, target); return; }
    const crate = s.meleeCrate(this);
    if (crate) { this.cdMain = 0.3 * cfg.rate; this.swingT = 0.16; s.hitMCrate(crate, 3); return; }
    const pierce = 1 + cfg.pierce;
    if (cfg.trade === 'blacksmith') {
      // Hot rivets: short range, scattered, two at a time.
      this.cdMain = 0.32 * cfg.rate;
      for (let i = 0; i < 2 + cfg.extraShots; i++) s.shoot(this, 'rivet', this.x + this.face * 7, this.y, this.face * s.between(270, 300), s.between(-24, 24), { dmg: 1.5 * cfg.dmg, life: 0.56, pierce });
    } else {
      // Coins: long range, accurate.
      this.cdMain = 0.16 * cfg.rate;
      const n = 1 + cfg.extraShots;
      for (let i = 0; i < n; i++) s.shoot(this, 'coin', this.x + this.face * 7, this.y - 1, this.face * 340, (i - (n - 1) / 2) * 28 + s.between(-5, 5), { dmg: cfg.dmg, life: 0.9, pierce });
    }
  }
  secondary() {
    const cfg = this.cfg, s = this.s;
    this.hostile = true; s.noise(this.x, 140);
    this.cdSec = 0.25; this.throws--;
    if (cfg.trade === 'blacksmith') s.shoot(this, 'shoe', this.x + this.face * 6, this.y - 4, this.face * 230, -170, { dmg: 2 * cfg.dmg, grav: true, bounce: 0.75, pierce: 3, life: 1.8, spin: true });
    else s.shoot(this, 'purse', this.x + this.face * 6, this.y - 4, this.face * 170, -230, { dmg: cfg.dmg, grav: true, life: 2, burst: true, spin: true });
  }
  specialMove() {
    const cfg = this.cfg, s = this.s, cx = s.camX; cfg.special = 0;
    this.hostile = true; s.noise(this.x, 400);
    if (cfg.trade === 'blacksmith') {
      s.say(this, 'Anvil incoming!', 1);
      const xs = s.enemies.filter(e => !e.dead && !e.d.tory && e.x > cx && e.x < cx + W).slice(0, 4).map(e => e.x);
      for (let i = 1; xs.length < 3; i++) xs.push(clamp(this.x + this.face * 60 * i, cx + 10, cx + W - 10));
      xs.forEach((x, i) => s.after(i * 0.15, { k: 'shoot', owner: this.idx, kind: 'anvil', x, y: -20, vx: 0, vy: 300, o: { dmg: 14 * cfg.dmg, grav: true, life: 3, impact: 36 } }));
    } else {
      s.say(this, 'Make it rain!', 1);
      for (let i = 0; i < 14; i++) s.after(i * 0.07, { k: 'moneyBag', owner: this.idx });
    }
  }
  ability(onG) {
    if (this.cfg.trade === 'blacksmith') {
      if (!onG && !this.dropping) { this.dropping = true; this.vy = 650; this.invuln = Math.max(this.invuln, 0.3); }
    } else if (this.cdDash <= 0) {
      // on a platform, wait a beat in case this is Down + Jump (drop through)
      if (onG && this.s.ledgeUnder(this)) this.pendingDash = 0.12; else this.dash(onG);
    }
  }
  dash(onG) {
    this.dashT = 0.18; this.cdDash = 0.7; this.invuln = Math.max(this.invuln, 0.25);
    if (onG) this.vy = -120;
  }
  onKill() {
    const cfg = this.cfg; if (!cfg.ledger || this.downed) return;
    this.kills++;
    if (this.kills >= Math.max(5, 11 - cfg.ledger)) { this.kills = 0; if (cfg.hp < cfg.maxHp) { cfg.hp++; this.s.float(this.x, this.y - 14, '+1 (debt repaid)', '#7fe07f'); } }
  }
  hurt(n) {
    const s = this.s;
    if (this.downed || this.invuln > 0 || s.done) return;
    if (this.cfg.block && s.r() < this.cfg.block) { this.invuln = 0.5; s.float(this.x, this.y - 14, 'BLOCKED!', '#ffffff'); return; }
    this.cfg.hp -= n; this.invuln = 1.1; s.shake(80, 0.004); s.flash(this, 0.07);
    if (this.t.knock) { this.vx = -this.face * 110; this.vy = -130; }
    if (this.cfg.hp <= 0) this.down();
  }
  down() { this.downed = true; this.cfg.hp = 0; this.dropping = false; this.dashT = 0; this.helpT = 0.3; this.revive = 0; }
  reviveUp() { this.downed = false; this.cfg.hp = Math.ceil(this.cfg.maxHp / 2); this.invuln = 1.5; this.s.say(this, 'we\'re so back', 1); }
}

// ---------- Enemy ----------
class Enemy {
  constructor(sim, type, x, y = GY - 30) {
    hide(this, 's', sim);
    const d = EDEF[type];
    Object.assign(this, makeBody(sim.newId(), type, x, y, { bw: d.bw, bh: d.bh, bx: d.ox, by: d.oy, grav: !d.static }));
    this.type = type; this.static = !!d.static; this.flip = false;
    this.hp = this.maxHp = d.hp * (d.tory ? 1 : sim.hpScale);
    this.face = -1; this.state = type === 'boss' ? 'intro' : type === 'tory' ? 'arrive' : 'walk';
    this.t = 0; this.cool = sim.r() * 0.8; this.stun = 0; this.knockT = 0; this.wantVx = 0;
    this.dead = false; this.gone = false; this.killed = false; this.removeAt = 0;
    this.range = type === 'grenadier' ? sim.between(150, 190) : sim.between(95, 150);
    this.aware = true; this.sus = 0; this.activity = null; this.lantern = 0;
    if (type === 'tory') this.targetX = sim.camX + W * 0.74;
  }
  get d() { return EDEF[this.type]; }
  // Mirrors the hitbox offset when the sprite faces left.
  fitBody() { const d = this.d; this.flip = this.face < 0; this.bx = this.flip ? this.fw - d.ox - d.bw : d.ox; }
  update(dt, live) {
    if (this.dead) return;
    const s = this.s;
    if (this.burn > 0) {
      this.burn -= dt; this.burnT = (this.burnT || 0) - dt;
      if (this.burnT <= 0) { this.burnT = 0.5; s.ember(this.x, this.y - 6); s.damageEnemy(this, 0.5 * this.burnLv, this.x, 0, s.players[this.burnOwner], false); if (this.dead) return; }
    }
    if (!this.aware) { this.idle(dt, live); this.fitBody(); return; }
    let tgt = null, best = 1e9;
    for (const p of live) { const d = Math.abs(p.x - this.x); if (d < best) { best = d; tgt = p; } }
    this.t -= dt; this.cool -= dt; this.knockT -= dt; this.wantVx = 0;
    if (this.stun > 0) {
      this.stun -= dt; if (this.knockT <= 0) this.vx = 0;
    } else if (this.type === 'regular') this.regular(dt, tgt);
    else if (this.type === 'grenadier') this.grenadier(dt, tgt);
    else if (this.type === 'tory') this.tory(dt);
    else if (this.type === 'boss') this.boss(dt, tgt);
    else if (this.type === 'cannon') this.cannon(dt, tgt);
    else if (this.type === 'taxman') this.taxman(dt, tgt);
    else if (this.type === 'lightbob') this.lightbob(dt, tgt);
    // Walls: hop small ones, clamber up tall ones (buildings, crate stacks) while pushing into them.
    const pushing = (this.wantVx < 0 && this.wallL) || (this.wantVx > 0 && this.wallR);
    const commit = ['rush', 'ready', 'cm_ready', 'cm_hit'].includes(this.state);
    if (this.type !== 'boss' && this.type !== 'cannon' && pushing && !commit && this.stun <= 0) {
      if (this.onFloor) this.vy = -300;
      else if (this.vy > -160) this.vy = -160;
    }
    this.fitBody();
  }
  setVx(v) { this.wantVx = v; if (this.knockT <= 0) this.vx = v; }
  // Light Bob, in two parts: (1) creeps up slowly on tiptoe (you can turn and deal with him),
  // (2) once close, crouches with a bayonet glint, then RUSHES. Jump over the rush or hit him first. Afterwards he's winded.
  lightbob(dt, tgt) {
    const s = this.s;
    if (!tgt) { this.setVx(0); return; }
    const dx = tgt.x - this.x, adx = Math.abs(dx), level = Math.abs(tgt.y - this.y) < 20;
    const climb = () => { const up = bb(this) - bb(tgt); if (up > 20 && adx < 80 && this.onFloor) this.vy = -Math.min(440, Math.sqrt(2 * GRAV * (up + 16))); };
    if (this.state === 'walk' || this.state === 'sneak') {
      this.face = dx < 0 ? -1 : 1;
      // far away (or off screen): jog to catch up so he can't simply be outrun; near: tiptoe
      const far = adx > 170;
      this.state = far ? 'walk' : 'sneak';
      this.setVx(this.face * (far ? 110 : 46)); climb();
      if (!far && adx < 92 && level && this.onFloor) { this.state = 'ready'; this.t = 0.45; this.setVx(0); }
    } else if (this.state === 'ready') {
      this.setVx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 14) % 2) s.spark(this.x + this.face * 13, this.y - 1);
      if (this.t <= 0) { this.state = 'rush'; this.t = 0.55; this.hitDone = false; }
    } else if (this.state === 'rush') {
      this.setVx(this.face * 230);
      if (s.r() < 0.4) s.puff(this.x - this.face * 6, this.y + 6);
      if (!this.hitDone) for (const p of s.players) {
        const r = frameBox(this); r.w += 12; if (this.face < 0) r.x -= 12;
        if (!p.downed && touches(r, frameBox(p))) { p.hurt(2); this.hitDone = true; }
      }
      if (this.t <= 0) { this.state = 'recover'; this.t = 1.2; }
    } else if (this.state === 'recover') {
      this.setVx(0);
      if (this.t <= 0) this.state = 'sneak';
    }
  }
  taxman(dt, tgt) {
    const s = this.s;
    if (this.state === 'flee') {
      this.setVx(this.face * this.d.speed * 1.4);
      if (this.x < 4 || this.x > W - 4) { this.dead = true; this.gone = true; this.stolen = 0; this.cleanup(0); }
      return;
    }
    if (!tgt) { this.setVx(0); return; }
    const dx = tgt.x - this.x; this.face = dx < 0 ? -1 : 1;
    this.setVx(this.face * this.d.speed);
    if (Math.abs(dx) < 10 && Math.abs(tgt.y - this.y) < 16 && !tgt.downed) {
      const amt = Math.min(2, Math.floor(s.run.dollars));
      s.run.dollars -= amt; this.stolen = amt;
      s.float(this.x, this.y - 16, amt ? `-$${amt} TAXED!` : 'Nothing to tax?!', '#c0392b');
      this.state = 'flee'; this.face = this.x < W / 2 ? -1 : 1;
    }
  }
  cannon(dt, tgt) {
    const s = this.s; this.vx = 0; this.vy = 0;
    if (this.state === 'windup') {
      if (Math.floor(this.t * 12) % 2) s.spark(this.x + this.face * 12, this.y - 2);
      if (this.t <= 0) {
        s.eshoot('cball', this.x + this.face * 13, this.y - 1, this.face * 165, 0, { life: 3.2 });
        s.boom(this.x + this.face * 14, this.y - 1, 10); s.shake(80, 0.005);
        s.emit('recoil', { id: this.id, face: this.face });
        this.state = 'walk'; this.cool = 2.8;
      }
      return;
    }
    if (!tgt || this.cool > 0) return;
    const dx = tgt.x - this.x, cx = s.camX;
    if (this.x < cx + 8 || this.x > cx + W - 8) return;
    if (Math.sign(dx) === this.face && Math.abs(dx) < 300 && Math.abs(tgt.y - this.y) < 30) { this.state = 'windup'; this.t = 0.9; }
  }
  // --- before they notice you ---
  setIdle(activity) {
    const a = ACTIVITIES[activity]; this.aware = false; this.activity = activity; this.sleepy = !!a.sleepy; this.hasProp = !!a.prop;
    if (a.face) this.face = a.face;
    this.idleT = this.s.r() * 2;
  }
  idle(dt, live) {
    const s = this.s;
    this.setVx(0); this.idleT += dt;
    if (this.activity === 'nap' && Math.floor(this.idleT / 1.4) !== Math.floor((this.idleT - dt) / 1.4)) s.float(this.x + 4, this.y - 12, 'z', '#f4efe2');
    if (this.activity === 'polish' && s.r() < dt * 1.5) s.spark(this.x + this.face * 12, this.y - 2);
    // Sight: far in the direction he's facing, short behind him. Nappers see less.
    let seen = 0;
    for (const p of live) {
      if (p.t.unnoticed && !p.hostile) continue;
      const dx = p.x - this.x, front = Math.sign(dx) === this.face, adx = Math.abs(dx);
      const rng = (front ? 150 : 40) * (this.sleepy ? 0.5 : 1);
      if (adx < rng && Math.abs(p.y - this.y) < 80) seen = Math.max(seen, adx < 60 ? 3 : 1.6);
    }
    this.sus = Math.max(0, this.sus + (seen ? seen * dt : -dt));
    if (this.sus >= 1) this.alert();
  }
  alert(spread = true) {
    if (this.aware || this.dead) return;
    const s = this.s;
    this.aware = true;
    this.state = this.type === 'tory' ? 'signal' : 'walk'; this.cool = 0.6 + s.r() * 0.4;
    s.emit('alert', { id: this.id, x: this.x, y: this.y, face: this.face, activity: this.activity });
    if (s.quipReady()) s.say(this, s.pick(ALARM_QUIPS), 1);
    s.onAlarm();
    if (spread) for (const o of s.enemies) if (!o.aware && o !== this && Math.abs(o.x - this.x) < 120) s.after(0.25 + s.r() * 0.25, { k: 'alert', id: o.id });
  }
  placeLantern() {
    const s = this.s, base = bb(this);
    const l = makeBody(s.newId(), 'lantern', this.x - 16, base - 13);
    Object.assign(l, { static: true, base, charge: 0, hp: 2, owner: this.id, broken: false });
    s.lanterns.push(l); this.lantern = l.id;
  }
  offscreen() {
    const cx = this.s.camX;
    if (this.x < cx + 10) { this.face = 1; this.setVx(this.d.speed); return true; }
    if (this.x > cx + W - 10) { this.face = -1; this.setVx(-this.d.speed); return true; }
    return false;
  }
  // Shared close-range move. Returns true while it's running.
  closeMove(dt, tgt, opts) {
    const s = this.s;
    if (this.state === 'cm_ready') {
      this.setVx(0);
      if (Math.floor(this.t * 16) % 2) s.spark(this.x + this.face * 10, this.y - 2);
      if (this.t <= 0) { this.state = 'cm_hit'; this.t = 0.14; this.cmDone = false; }
      return true;
    }
    if (this.state === 'cm_hit') {
      this.setVx(this.face * 60);
      const r = { x: this.face > 0 ? this.x : this.x - opts.reach, y: this.y - 12, w: opts.reach, h: 22 };
      if (!this.cmDone) for (const p of s.players) {
        if (!p.downed && touches(r, frameBox(p))) {
          p.hurt(1); this.cmDone = true;
          if (!p.downed && p.t.knock !== false && p.t.name !== 'Blacksmith') { p.vx = this.face * opts.knock; p.vy = -140; p.knockT = 0.22; }
        }
      }
      if (this.t <= 0) { this.state = 'walk'; this.cmCool = opts.cool; }
      return true;
    }
    this.cmCool = (this.cmCool || 0) - dt;
    if (!tgt || this.cmCool > 0) return false;
    const dx = tgt.x - this.x;
    if (Math.abs(dx) < opts.range && Math.abs(tgt.y - this.y) < 18 && this.onFloor) {
      this.face = dx < 0 ? -1 : 1; this.state = 'cm_ready'; this.t = opts.tell;
      return true;
    }
    return false;
  }
  regular(dt, tgt) {
    const s = this.s;
    if (!tgt) { this.setVx(0); return; }
    // Up close he switches to a quick bayonet jab (but not mid-reload: that's still your opening).
    if (this.state !== 'reload' && this.closeMove(dt, tgt, { range: 36, tell: 0.28, reach: 30, knock: 200, cool: 1.3 })) return;
    if (this.state === 'walk' && this.offscreen()) return;
    const dx = tgt.x - this.x, adx = Math.abs(dx);
    // A musket holds one shot: aim (silent, but the muzzle sparks), fire, then a long reload where he's a sitting duck.
    if (this.state === 'walk') {
      this.face = dx < 0 ? -1 : 1;
      this.setVx(adx > this.range ? this.face * this.d.speed : adx < 45 ? -this.face * this.d.speed * 0.8 : 0);
      const cx = s.camX, seen = this.x > cx + 8 && this.x < cx + W - 8;
      if (seen && adx <= this.range + 10 && this.cool <= 0) { this.state = 'aim'; this.t = 0.75; this.setVx(0); }
    } else if (this.state === 'aim') {
      this.setVx(0); this.face = dx < 0 ? -1 : 1;
      if (Math.floor(this.t * 12) % 2) s.spark(this.x + this.face * 13, this.y - 2);
      if (this.t <= 0) {
        // Aim up or down at a target on another level (up to a steep-ish angle).
        const ady = clamp((tgt.y - this.y) / Math.max(30, adx), -0.6, 0.6);
        s.eshoot('ball', this.x + this.face * 12, this.y - 2, this.face * 215, ady * 215, { life: 2.5 });
        s.puff(this.x + this.face * 14, this.y - 2);
        this.state = 'reload'; this.t = this.reloadTime = this.d.reload * s.reloadMul * (0.85 + s.r() * 0.3);
        if (s.quipReady()) s.say(this, s.pick(RELOAD_QUIPS), 1.2);
      }
    } else if (this.state === 'reload') {
      this.setVx(0);
      if (this.t <= 0) { this.state = 'walk'; this.cool = 0.3 + s.r() * 0.4; }
    }
  }
  grenadier(dt, tgt) {
    const s = this.s;
    if (!tgt) { this.setVx(0); return; }
    // Corner a Grenadier and he shoves you away with a big, slow two-handed push.
    if (this.state !== 'windup' && this.closeMove(dt, tgt, { range: 34, tell: 0.38, reach: 30, knock: 300, cool: 1.6 })) return;
    if (this.state === 'windup') {
      this.setVx(0);
      if (Math.floor(this.t * 10) % 2) s.spark(this.x - this.face * 2, this.y - 12);
      if (this.t <= 0) {
        // Slow, high lob (lighter gravity) aimed where the target was when he started winding up.
        const T = 1.35, g = BOMB_GRAV, sy = this.y - 10, dy = this.aimY - sy, dx = this.aimX - this.x, vx = clamp(dx / T, -180, 180);
        const b = s.eshoot('bomb', this.x, sy, vx, (dy - 0.5 * g * T * T) / T, { grav: true, life: 5 });
        b.gy = g - GRAV; b.landX = this.x + vx * T; b.landY = this.aimY + 2;
        this.state = 'walk'; this.cool = 2.6 + s.r() * 1.0;
      }
      return;
    }
    if (this.offscreen()) return;
    const cx = s.camX, inView = this.x > cx + 30 && this.x < cx + W - 30;
    const dx = tgt.x - this.x, adx = Math.abs(dx); this.face = dx < 0 ? -1 : 1;
    this.setVx(adx > this.range ? this.face * this.d.speed : adx < 90 ? -this.face * this.d.speed : 0);
    if (inView && adx < 220 && this.cool <= 0) { this.state = 'windup'; this.t = 0.6; this.aimX = tgt.x; this.aimY = tgt.y + 6; }
  }
  tory(dt) {
    const s = this.s;
    if (this.state === 'arrive') {
      this.face = -1; this.setVx(-this.d.speed);
      if (this.x <= this.targetX) {
        this.setVx(0); this.state = 'signal'; this.face = -1;
        this.placeLantern();
        s.say(this, 'I need to speak to your officer', 1.4);
      }
    } else if (this.state === 'signal') { this.setVx(0); }
    else if (this.state === 'flee') {
      this.face = 1; this.setVx(this.d.speed * 2.2);
      if (this.x > s.camX + W + 30) { this.dead = true; this.cleanup(0); }
    }
  }
  flee() {
    if (this.state === 'flee') return;
    this.state = 'flee'; this.gone = true;
    this.s.say(this, this.s.pick(TORY_FLEE), 1.4);
    this.s.addDollars(this.d.cash, this.x, this.y - 16, this.d.chance);
  }
  // The Stamp Man: 1) Paperwork (behind his desk)  2) Collections (stamp slams, charges)  3) Final Notice (ink, Tax Collectors)
  boss(dt, tgt) {
    const s = this.s, onG = this.onFloor;
    this.x = clamp(this.x, 26, W - 26);
    if (this.state === 'intro') {
      if (onG) { s.shake(300, 0.015); s.say(this, 'per my last notice...', 1.4); this.state = 'p1idle'; this.t = 1.6; this.phase = 1; this.face = -1; s.setBossPhase(1); }
      return;
    }
    if (this.state === 'transition') { this.setVx(0); if (this.t <= 0) { this.state = 'walk'; this.t = 0.8; } return; }
    // phase changes
    if (this.phase === 1 && this.hp <= this.maxHp * 0.66) return this.toPhase(2);
    if (this.phase === 2 && this.hp <= this.maxHp * 0.33) return this.toPhase(3);
    if (!tgt) { this.setVx(0); return; }
    const dx = tgt.x - this.x, fast = this.phase === 3 ? 0.75 : 1;
    if (this.phase === 1) return this.paperwork(dt, tgt, dx);
    switch (this.state) {
      case 'walk': {
        // Keeps a little distance instead of crowding you into a wall.
        this.face = dx < 0 ? -1 : 1;
        this.setVx(Math.abs(dx) > 80 ? this.face * this.d.speed / fast : Math.abs(dx) < 50 ? -this.face * 30 : 0);
        if (this.t <= 0) {
          this.setVx(0);
          const r = s.r();
          if (this.phase === 3 && r < 0.25) { this.state = 'throw'; this.t = 0.5; }
          else if (r < 0.6) { this.state = 'windup'; this.t = 0.6 * fast; this.landX = clamp(tgt.x, 50, W - 50); }
          else { this.state = 'chargeup'; this.t = 0.75 * fast; }
        }
        break;
      }
      case 'windup':
        this.setVx(0);
        if (this.t <= 0) { this.vy = -440; this.vx = (this.landX - this.x) / 0.95; this.state = 'air'; this.t = 0.2; }
        break;
      case 'air':
        if (this.t <= 0 && onG) { this.vx = 0; s.bossSlam(this); this.state = 'stuck'; this.t = 1.4; s.say(this, s.pick(['it\'s stuck?? be so fr', 'hnnngh', 'not the stamp']), 1); }
        break;
      case 'stuck': // the stamp is wedged in the cobbles: punish him!
        this.setVx(0);
        if (this.t <= 0) { this.state = 'walk'; this.t = 1.0 * fast; }
        break;
      case 'chargeup':
        this.setVx(0); this.face = dx < 0 ? -1 : 1;
        if (s.r() < 0.3) s.puff(this.x - this.face * 14, GY - 3);
        if (this.t <= 0) this.state = 'charge';
        break;
      case 'charge':
        this.setVx(this.face * 240);
        if ((this.face < 0 && this.x <= 30) || (this.face > 0 && this.x >= W - 30)) { this.setVx(0); s.shake(200, 0.015); this.state = 'dazed'; this.t = 1.3; s.say(this, 'my wig. snatched.', 1); }
        break;
      case 'dazed':
        this.setVx(0);
        if (this.t <= 0) { this.state = 'walk'; this.t = 0.9 * fast; }
        break;
      case 'throw':
        this.setVx(0);
        if (this.t <= 0) { this.throwPapers(dx, 5); this.state = 'walk'; this.t = 1.2; }
        break;
    }
    if (this.phase === 3) {
      this.taxT = (this.taxT || 0) - dt;
      if (this.taxT <= 0 && s.enemies.filter(e => e.type === 'taxman' && !e.gone).length < 2) { this.taxT = 9; s.spawn('taxman', s.r() < 0.5 ? 0.02 : 0.98, GY - 20); }
    }
  }
  paperwork(dt, tgt, dx) {
    const s = this.s; this.setVx(0); this.face = -1;
    if (this.state === 'p1idle') {
      if (this.t <= 0) {
        this.p1n = (this.p1n || 0) + 1;
        if (this.p1n % 3 === 0) { this.state = 'lean'; this.t = 1.6; s.say(this, 'APPROVED!', 0.8); }
        else { this.state = 'p1throw'; this.t = 0.5; }
      }
    } else if (this.state === 'p1throw') {
      if (this.t <= 0) { this.throwPapers(dx, 3); this.state = 'p1idle'; this.t = 1.5; }
    } else if (this.state === 'lean') {
      // Leans over the desk to stamp: head in reach, takes double damage.
      if (Math.floor(this.t * 6) % 2 === 0 && this.t > 0.4 && this.t < 1.4) s.spark(this.x - 18, this.y - 6);
      if (this.t <= 0.8 && this.t + dt > 0.8) { s.shake(100, 0.006); s.eshoot('wave', 252, GY - 5, -170, 0, { life: 2.4 }); }
      if (this.t <= 0) { this.state = 'p1idle'; this.t = 1.0; }
    }
  }
  throwPapers(dx, n) {
    const s = this.s;
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2, T = 0.9 + k * 0.12, sy = this.y - 18, dy = GY - 6 - sy;
      s.eshoot('paper', this.x + this.face * 14, sy, clamp((dx + k * 45) / T, -260, 260), (dy - 0.5 * GRAV * T * T) / T, { grav: true, life: 3, spin: true });
    }
  }
  toPhase(n) {
    const s = this.s;
    this.phase = n; this.state = 'transition'; this.t = 1.4;
    s.setBossPhase(n);
    if (n === 2) { s.flipDesk(); s.say(this, 'ok paperwork era is OVER', 1.6); }
    if (n === 3) { s.say(this, 'FINAL NOTICE!', 1.4); s.emit('tint', { id: this.id, color: 0xffcccc, dur: 0.3 }); this.taxT = 1.5; }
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
    const s = this.s;
    this.dead = true; this.gone = true; this.killed = true; this.body = false; this.diedAt = s.time;
    if (this.stolen) { s.run.dollars += this.stolen; s.float(this.x, this.y - 26, `+$${this.stolen} refunded`, '#ffd27f'); this.stolen = 0; }
    else s.addDollars(this.d.cash, this.x, this.y - 16, this.d.chance);
    if (this.type === 'boss') { s.bossDown(this); return; }
    if (this.type === 'cannon') { s.boom(this.x, this.y, 20); s.shake(120, 0.01); this.removeAt = s.time + 0.6; return; }
    s.maybeDrop(this);
    if (!this.d.tory && s.quipReady(0.5)) s.say(this, s.pick(QUIPS), 1.3);
    this.cleanup(1.4);
  }
  // Fade out after `delay` seconds (0.3 s fade), then the enemy is removed.
  cleanup(delay) { const at = this.s.time + delay + 0.3; if (!this.removeAt || at < this.removeAt) this.removeAt = at; }
}

// Picks one variant per beat (opts.forceVariant = 0/1 pins them, for testing).
function planDocks(sim, force) {
  let x = 0;
  const plan = DOCKS_TEMPLATE.map((slot, si) => {
    const vi = typeof force === 'number' ? Math.min(force, slot.variants.length - 1) : sim.between(0, slot.variants.length - 1);
    const v = slot.variants[vi];
    const sec = { beat: slot.beat, si, vi, name: v.name, w: v.w, rest: !!v.rest, mix: v.mix || null, lightbobIntro: !!v.lightbobIntro, x0: x, x1: x + v.w };
    x += v.w; return sec;
  });
  return { plan, levelW: x };
}

// ---------- The simulation of one level ----------
// All state is plain data on this object (entities keep a hidden back-link `s`), so snapshot() is a deep copy.
class Sim {
  // opts: { run, stage: 'docks' | 'boss', seed, forceVariant }
  constructor(opts) {
    hide(this, 'events', []);
    if (!opts) return; // Sim.fromSnapshot fills it in
    const run = opts.run, isBoss = opts.stage === 'boss';
    this.v = 1; this.stage = isBoss ? 'boss' : 'docks'; this.seed = opts.seed >>> 0; this.rng = this.seed;
    this.tick = 0; this.time = 0; this.nextId = 0; this.timers = []; this.timerSeq = 0;
    this.run = run;
    if (!isBoss) { const p = planDocks(this, opts.forceVariant); this.plan = p.plan; this.levelW = p.levelW; } else { this.plan = null; this.levelW = W; }
    this.camX = 0; this.pcamX = 0;
    this.bonusSnacks = []; this.hangers = []; this.lbIntroDone = false; this.lbIntroT = 0;
    this.reloadMul = 1; // lower = faster reloads; later levels / Endless will lower this
    this.over = false; this.done = false; this.finished = null; this.bossId = 0; this.bossPhase = 0; this.trickleT = 7;
    this.quipsLeft = QUIP_BUDGET; this.lastQuip = -99;
    this.solids = []; this.ledges = []; this.mcrates = []; this.lanterns = []; this.decor = []; this.puddles = null;
    this.enemies = []; this.players = []; this.pShots = []; this.eShots = []; this.pickups = [];
    this.posts = null; this.postIdx = 0; this.cardFace = 1; this.alarm = false; this.quietT = 0;
    this.deskId = 0; this.cart = null; this.militia = null; this.shopCd = 0; this.shopOpen = -1;
    this.addBlock(0, GY, this.levelW, 60, null); // the ground
    if (!isBoss) this.buildDocks(); else this.buildSquare();
    const n = run.players.length; this.hpScale = 1 + 0.6 * (n - 1);
    run.players.forEach((cfg, i) => this.players.push(new Player(this, i, 50 + i * 26)));
    if (!isBoss) {
      // Peddler's cart (a "stop": opens a quick choice screen) and mystery crates (in-world, no pause).
      const cx = this.cartX || 2470;
      this.addLedge(cx - 21, GY - 36, 42, 'awning', false); // the cart's own awning is bouncy too
      this.cart = { x: cx, stock: SHOP.map((o, i) => ({ i, sold: false, item: null })), line: this.between(0, PEDDLER_LINES.length - 1), near: -1, hot: false };
    }
    if (run.companion) this.makeMilitia();
    this.bonusSnacks.forEach(([x, y], i) => { const pk = this.spawnPickup(x, y, i % 2 ? 'f_coffee' : 'f_turkey'); pk.vx = 0; pk.vy = 0; pk.life = 9999; });
    if (isBoss) {
      this.crier('Catch thy breath... the Stamp Man approacheth!', 2.6);
      this.after(3.2, { k: 'spawnBoss' });
    } else this.crier('Act I: Boston Harbor!');
  }

  // ---- randomness: everything goes through this one seeded generator ----
  r() { return rngNext(this); }
  between(a, b) { return rngBetween(this, a, b); }
  pick(arr) { return rngPick(this, arr); }
  newId() { return ++this.nextId; }

  // ---- snapshot / restore: the whole state as plain JSON-safe data (what an online host will send) ----
  snapshot() { return JSON.parse(JSON.stringify(this)); }
  restore(snap) {
    const d = JSON.parse(JSON.stringify(snap));
    for (const k of Object.keys(this)) delete this[k];
    Object.assign(this, d);
    const adopt = (C, o) => { const e = Object.assign(Object.create(C.prototype), o); hide(e, 's', this); return e; };
    this.players = d.players.map(o => adopt(Player, o));
    this.enemies = d.enemies.map(o => adopt(Enemy, o));
    this.events.length = 0;
    return this;
  }
  static fromSnapshot(snap) { return new Sim().restore(snap); }
  // A short fingerprint of the state, handy for spotting desyncs.
  hash() { const s = JSON.stringify(this); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16); }

  // ---- events for the view (one-off effects; not part of the state) ----
  emit(t, o = {}) { o.t = t; this.events.push(o); }
  drainEvents() { const e = this.events.slice(); this.events.length = 0; return e; }
  float(x, y, s, color) { this.emit('float', { x, y, s, color }); }
  say(ent, msg, dur = 0.9) { this.emit('say', { id: ent.id, x: ent.x, y: ent.y, msg, dur }); }
  puff(x, y) { this.emit('puff', { x, y }); }
  boom(x, y, r) { this.emit('boom', { x, y, r }); }
  spark(x, y) { this.emit('spark', { x, y }); }
  ember(x, y) { this.emit('ember', { x, y }); }
  shake(ms, k) { this.emit('shake', { ms, k }); }
  flash(ent, dur = 0.06, color = 0xffffff) { this.emit('flash', { id: ent.id, dur, color }); }
  crier(msg, dur = 2.2) { this.emit('crier', { msg, dur }); }

  // ---- timers: stored as data (not closures) so they survive a snapshot ----
  after(sec, task) { task.at = this.tick + Math.max(1, Math.round(sec * TICK_HZ)); task.seq = this.timerSeq++; this.timers.push(task); }
  runTimers() {
    if (!this.timers.some(t => t.at <= this.tick)) return;
    const due = this.timers.filter(t => t.at <= this.tick).sort((a, b) => a.at - b.at || a.seq - b.seq);
    this.timers = this.timers.filter(t => t.at > this.tick);
    for (const t of due) this.runTask(t);
  }
  runTask(t) {
    const p = this.players[t.owner];
    switch (t.k) {
      case 'shoot': this.shoot(p, t.kind, t.x, t.y, t.vx, t.vy, t.o); break;
      case 'moneyBag': this.shoot(p, 'bag', this.camX + 20 + this.r() * (W - 40), -10, 0, 150, { dmg: 5 * p.cfg.dmg, grav: true, life: 3, impact: 24 }); break;
      case 'meleeHit': {
        const e = this.enemy(t.e), pl = this.players[t.p];
        if (!e || e.dead) break;
        this.damageEnemy(e, e.type === 'boss' ? 6 * pl.cfg.dmg : e.hp + 99, pl.x, 200, pl);
        this.float(e.x, e.y - 14, this.pick(pl.cfg.trade === 'blacksmith' ? ['CLANG!', 'BONK!'] : ['WHACK!', 'THWAP!']), '#ffffff');
        this.puff(e.x, e.y); this.shake(60, 0.004);
        break;
      }
      case 'alert': { const e = this.enemy(t.id); if (e) e.alert(true); break; }
      case 'spawnBoss': this.bossId = this.spawn('boss', 0.9, -60).id; break;
      case 'militiaHello': if (this.militia) this.say(this.militia, 'Lesser Puddington stand up!', 1.4); break;
      case 'crier': this.crier(t.msg, t.dur); break;
      case 'finish': this.finished = { scene: t.scene, data: t.data || {} }; break;
    }
  }
  enemy(id) { return this.enemies.find(e => e.id === id); }
  get boss() { return this.bossId ? this.enemy(this.bossId) : null; }

  // ---- level building (the DOCKS_TEMPLATE build functions call these) ----
  // decor entries are drawn by the view; they don't affect play.
  addBlock(x, top, w, h, look) {
    const r = { id: this.newId(), x, y: top, w, h, on: true }; this.solids.push(r);
    if (look) this.decor.push({ k: 'block', look, x, top, w, h });
    return r;
  }
  stall(x, w) { this.decor.push({ k: 'stall', x, w }); } // a fishmonger's stall under a free-standing awning
  postsUnder(x, w, top, bottom = GY) { this.decor.push({ k: 'posts', x, w, top, bottom }); }
  // A tea chest hanging from a cargo crane. Shoot (or swing at) the rope to drop it on whoever stands below.
  addHanger(x, beamY, crateBottom) {
    this.decor.push({ k: 'crane', x, top: beamY });
    const h = { id: this.newId(), x, top: beamY, bottom: crateBottom - 16, crateBottom, cut: false, sway: this.r() * 6, fallT: -1, fallDur: 0, landed: false, landedAt: 0, by: -1 };
    this.hangers.push(h); return h;
  }
  addLedge(x, top, w, look = 'beam', draw = true) {
    const r = { x, y: top, w, h: 6, bounce: look === 'awning' }; this.ledges.push(r);
    if (draw) this.decor.push({ k: 'ledge', look, x, top, w });
    return r;
  }
  addBreakable(x, surface, key, tea) {
    const c = makeBody(this.newId(), key, x, surface - 8);
    Object.assign(c, { static: true, hp: tea ? 1 : 3, broken: false, tea: !!tea, brokenAt: 0 });
    this.mcrates.push(c); return c;
  }
  buildSquare() {
    this.puddles = [];
    // Balconies on both sides (he can't climb them) + an awning in the middle to bounce over him.
    this.addLedge(6, GY - 46, 86); this.addLedge(W - 92, GY - 46, 86);
    this.addLedge(150, GY - 82, 84);
    this.decor.push({ k: 'balconyPosts' });
    // The customs desk (phase 1). Low shots hit the desk; jump to reach his head.
    this.deskId = this.addBlock(262, GY - 18, 62, 18, null).id;
    this.decor.push({ k: 'desk', x: 293, y: GY - 9 });
  }
  buildDocks() {
    this.posts = [];
    for (const sec of this.plan) for (const p of DOCKS_TEMPLATE[sec.si].variants[sec.vi].build(this, sec.x0)) this.posts.push({ x: p[1], g: [[p[0], 0, p[2], p[3]]] });
    this.posts.sort((a, b) => a.x - b.x);
    this.decor.push({ k: 'sign', x: this.levelW });
  }
  ledgeUnder(o) { return this.ledges.find(l => Math.abs(l.y - bb(o)) < 3 && br(o) > l.x && bl(o) < l.x + l.w); }
  sectionAt(x) { return this.plan && (this.plan.find(sec => x >= sec.x0 && x < sec.x1) || this.plan[this.plan.length - 1]); }

  // ---- one fixed step: inputs[i] is player i's input bitmask for this tick ----
  step(inputs = []) {
    if (this.finished || this.shopOpen >= 0) return;
    this.tick++; this.time = this.tick * DT;
    const dt = DT;
    this.pcamX = this.camX;
    for (const o of this.movers()) { o.px = o.x; o.py = o.y; }
    this.physics(dt);
    this.runTimers();
    this.players.forEach((p, i) => p.update(dt, decodeInput(inputs[i] | 0)));
    for (const p of this.players) if (p.downed) {
      const helper = this.players.find(q => !q.downed && Math.abs(q.x - p.x) < 28 && Math.abs(q.y - p.y) < 30);
      if (helper) { p.revive += dt; if (p.revive >= 1.2) p.reviveUp(); } else p.revive = Math.max(0, p.revive - dt);
    }
    if (!this.over && !this.done && this.players.every(p => p.downed)) {
      this.over = true; this.crier('Alas! The Revolution must wait...', 2.2);
      this.after(2.7, { k: 'finish', scene: 'End', data: { win: false } });
    }
    this.updateCamera();
    const live = this.players.filter(p => !p.downed);
    this.enemies.forEach(e => e.update(dt, live));
    this.enemies = this.enemies.filter(e => !(e.removeAt && this.time >= e.removeAt));
    this.rescueStragglers(dt);
    if (this.hangers.length) this.updateHangers(dt);
    this.updateShots(dt);
    for (const pk of this.pickups) { pk.life -= dt; if (pk.life <= 0) pk.dead = true; }
    if (this.puddles) this.puddles = this.puddles.filter(p => (p.t -= dt) > 0);
    this.updateMilitia(dt);
    this.updateCart(dt);
    this.bossContact();
    if (this.stage === 'docks') this.updateLevel(dt);
    this.updateLanterns(dt);
    this.sweep();
  }
  movers() { const m = [...this.players, ...this.enemies, ...this.pShots, ...this.eShots, ...this.pickups]; if (this.militia) m.push(this.militia); return m; }
  sweep() { for (const k of ['pShots', 'eShots', 'pickups']) if (this[k].some(o => o.dead)) this[k] = this[k].filter(o => !o.dead); }

  // Move every body, then resolve collisions and overlaps in the same order the Arcade version did.
  physics(dt) {
    for (const o of this.movers()) integrate(o, dt);
    const solids = this.solids.filter(r => r.on), ledges = this.ledges;
    const m = this.militia;
    if (m) { for (const r of solids) collide(m, r); for (const l of ledges) collide(m, l, () => oneWay(m, l)); }
    for (const p of this.players) for (const r of solids) collide(p, r);
    for (const e of this.enemies) if (!e.static) for (const r of solids) collide(e, r);
    for (const p of this.players) for (const l of ledges) {
      if (collide(p, l, () => !(p.dropT > 0) && oneWay(p, l)) && l.bounce && p.onFloor) { p.vy = -440; p.jumps = 1; this.puff(p.x, bb(p)); }
    }
    for (const e of this.enemies) if (e.type !== 'boss' && !e.static) for (const l of ledges) collide(e, l, () => oneWay(e, l));
    for (const pk of this.pickups) for (const l of ledges) collide(pk, l, () => oneWay(pk, l));
    for (const s of this.eShots) if (s.kind === 'bomb') for (const l of ledges) { if (!s.dead && collide(s, l, () => oneWay(s, l))) this.eShotGround(s); }
    for (const s of this.pShots.slice()) for (const r of solids) { if (!s.dead && collide(s, r)) this.shotGround(s); }
    for (const s of this.eShots.slice()) for (const r of solids) { if (!s.dead && collide(s, r)) this.eShotGround(s); }
    const live = a => a.filter(o => !o.dead && o.body);
    for (const s of live(this.pShots)) for (const e of live(this.enemies)) { if (s.dead) break; if (overlaps(box(s), box(e))) this.shotHit(s, e); }
    for (const s of live(this.pShots)) for (const l of this.lanterns) { if (s.dead) break; if (!l.broken && overlaps(box(s), box(l))) this.shotLantern(s, l); }
    for (const s of live(this.eShots)) for (const p of this.players) { if (s.dead) break; if (overlaps(box(s), box(p))) this.eShotHit(s, p); }
    for (const pk of this.pickups) for (const r of solids) collide(pk, r);
    for (const p of this.players) for (const pk of live(this.pickups)) if (overlaps(box(p), box(pk))) this.collect(p, pk);
    for (const s of live(this.pShots)) for (const c of this.mcrates) { if (s.dead) break; if (!c.broken && overlaps(box(s), box(c))) this.shotCrate(s, c); }
    for (const s of live(this.pShots)) for (const b of this.eShots) { if (s.dead) break; if (b.kind === 'bomb' && !b.dead && overlaps(box(s), box(b))) this.defuse(b); }
  }

  updateCamera() {
    if (this.levelW > W) {
      const live = this.players.filter(p => !p.downed), ref = live.length ? live : this.players;
      const ax = ref.reduce((s, p) => s + p.x, 0) / ref.length;
      const target = Math.min(ax - W * 0.42, this.levelW - W);
      if (target > this.camX) this.camX = Math.min(target, this.camX + 4);
    }
    for (const p of this.players) p.x = clamp(p.x, this.camX + 6, this.camX + W - 6);
  }
  updateLevel(dt) {
    if (this.posts) this.updatePosts();
    this.updateTrickle(dt);
    const exit = this.players.find(p => !p.downed && p.x >= this.levelW - 30);
    if (!this.done && !this.over && exit) {
      this.done = true; this.players.forEach(p => { p.invuln = 99; });
      this.addDollars(2, exit.x - 20, exit.y - 20);
      this.crier('Onward to the town square!', 1.6);
      this.emit('fadeOut', { ms: 1800 });
      this.after(2.1, { k: 'finish', scene: 'Upgrade' });
    }
  }
  rescueStragglers(dt) {
    // Safety net: an enemy stuck off-screen, inside scenery or below the dock is put back where players can reach it.
    const cx = this.camX;
    for (const e of this.enemies) {
      if (e.dead || e.gone || e.type === 'boss' || !e.aware) continue;
      const out = e.y > GY + 4 || e.x < cx - 30 || e.x > cx + W + 30;
      const still = Math.abs(e.vx) < 1 && (e.state === 'walk' || e.state === 'arrive') && (e.x < cx + 10 || e.x > cx + W - 10);
      e.stuckT = (out || still) ? (e.stuckT || 0) + dt : 0;
      const jammed = e.wantVx && Math.abs(e.vx) < 2 && Math.abs(e.vy) < 2 && e.type !== 'cannon';
      e.jamT = jammed ? (e.jamT || 0) + dt : 0;
      if (e.jamT > 3) {
        const p = this.players.find(q => !q.downed) || this.players[0], side = e.x < p.x ? -1 : 1;
        e.x = clamp(p.x + side * 110, cx + 16, cx + W - 16); e.y = 40; e.vx = e.vy = 0; e.jamT = 0;
      }
      if (out && e.y > GY + 4 || e.stuckT > 2) {
        e.x = clamp(e.x, cx + 24, cx + W - 24); e.y = GY - 40; e.vx = e.vy = 0; e.stuckT = 0;
      }
    }
  }
  updateTrickle(dt) {
    // A steady stream of stragglers between set waves, so there's never dead air.
    if (this.done || this.over || !this.plan) return;
    const lead = Math.max(...this.players.filter(p => !p.downed).map(p => p.x).concat([0]));
    const sec = this.sectionAt(lead), cx = this.camX;
    // The first Light Bob is introduced alone, the first time you reach the twist.
    if (sec.lightbobIntro && !this.lbIntroDone) {
      const busy = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && e.type !== 'cannon' && e.x > cx - 20 && e.x < cx + W + 20);
      if (!busy) { this.lbIntroDone = true; this.lbIntroT = 8; this.spawn('lightbob', -0.05); }
    }
    if (this.lbIntroT > 0) { this.lbIntroT -= dt; if (this.enemies.some(e => !e.dead && e.type === 'lightbob')) return; }
    if (!this.alarm) return;
    // Rest beats: reinforcements stop, so the next wave feels like a wave.
    if (sec.rest || !sec.mix) {
      // Off-screen stragglers lose track of you, so a rest beat is actually restful.
      if (sec.rest) this.enemies.forEach(e => { if (!e.dead && !e.gone && e.type !== 'cannon' && !e.d.tory && (e.x < cx - 40 || e.x > cx + W + 40)) { e.gone = true; e.dead = true; e.cleanup(0); } });
      this.trickleT = Math.max(this.trickleT, 2.5); return;
    }
    this.trickleT -= dt;
    if (this.trickleT > 0) return;
    this.trickleT = 2.4 + this.r() * 1.6;
    const cap = 4 + 2 * (this.players.length - 1);
    if (this.enemies.filter(e => !e.gone).length >= cap) return;
    let r = this.r(), type = 'regular';
    for (const [k, p] of Object.entries(sec.mix)) { if (r < p) { type = k; break; } r -= p; }
    this.spawn(type, type === 'lightbob' ? -0.05 : 1.08);
  }
  spawn(type, frac, y = 60) {
    const x = clamp(this.camX + frac * W, 12, this.levelW - 12);
    const e = new Enemy(this, type, x, y); this.enemies.push(e); return e;
  }
  spawnIdle(type, x, activity, surface = GY) {
    const e = new Enemy(this, type, x, surface - (type === 'cannon' ? 7 : 9)); this.enemies.push(e);
    if (type === 'tory') { e.state = 'signal'; e.face = -1; e.placeLantern(); e.aware = false; e.activity = 'pamphlet'; e.idleT = 0; }
    else e.setIdle(activity);
    return e;
  }
  updatePosts() {
    while (this.postIdx < this.posts.length && this.posts[this.postIdx].x < this.camX + W + 90) {
      const p = this.posts[this.postIdx++];
      let cardFace = this.cardFace;
      p.g.forEach(([type, dx, act, y]) => { const e = this.spawnIdle(type, p.x + dx, act || 'sentry', y); if (act === 'cards') { e.face = cardFace; cardFace = -cardFace; } });
      this.cardFace = cardFace;
    }
  }
  noise(x, r) { for (const e of this.enemies) if (!e.aware && !e.dead && Math.abs(e.x - x) < r) e.alert(); }
  onAlarm() { if (!this.alarm) { this.alarm = true; this.trickleT = 4; } }
  // Redcoat quips are a treat: at most QUIP_BUDGET per level, spaced well apart.
  quipReady(chance = 0.35) { if (this.quipsLeft <= 0 || this.time - this.lastQuip < 20 || this.r() > chance) return false; this.lastQuip = this.time; this.quipsLeft--; return true; }

  // ---- tea chests on cranes ----
  hangerSway(h) { return Math.sin(this.time / 0.6 + h.sway) * 1.5; }
  updateHangers(dt) {
    for (const h of this.hangers) {
      if (!h.cut) {
        const cx = h.x + this.hangerSway(h);
        for (const s of this.pShots) {
          if (s.dead) continue;
          if (Math.abs(s.x - cx) < 9 && s.y > h.top && s.y < h.crateBottom - 2) { this.cutRope(h, this.players[s.owner]); if (!s.spin) s.dead = true; break; }
        }
      } else if (!h.landed && (h.fallT += dt) >= h.fallDur) this.landCrate(h);
    }
  }
  cutRope(h, who) {
    if (h.cut) return;
    h.cut = true; h.fallT = 0; h.fallDur = (260 + (GY - h.crateBottom) * 2) / 1000; h.by = who.idx; h.cutX = h.x + this.hangerSway(h);
    this.float(h.x, h.bottom - 4, 'SNAP!', '#ffffff');
  }
  landCrate(h) {
    h.landed = true; h.landedAt = this.time;
    const who = this.players[h.by];
    const hit = this.enemies.filter(e => !e.dead && e.type !== 'boss' && Math.abs(e.x - h.x) < 18 && e.y > GY - 40);
    hit.forEach(e => { if (e.d.tory) e.flee(); else this.damageEnemy(e, 99, h.x, 0, who); });
    this.lanterns.forEach(l => { if (!l.broken && Math.abs(l.x - h.x) < 20) { this.hitLantern(l); this.hitLantern(l); } });
    this.shake(90, 0.006); this.puff(h.x, GY - 6); this.puff(h.x + 8, GY - 10);
    this.float(h.x, GY - 30, hit.some(e => !e.d.tory) ? 'SPECIAL DELIVERY!' : this.pick(['Tea overboard!', 'No taxation!']), '#ffd27f');
    this.addDollars(1, h.x, GY - 24, 0.35);
  }

  // ---- player attacks ----
  shoot(owner, kind, x, y, vx, vy, o = {}) {
    const s = makeBody(this.newId(), kind, x, y, { grav: !!o.grav, bounce: o.bounce || 0 });
    s.vx = vx; s.vy = vy;
    Object.assign(s, { kind, owner: owner.idx, dmg: o.dmg || 1, pierce: o.pierce || 1, life: o.life || 1, impact: o.impact || 0, burst: !!o.burst, spin: !!o.spin, hit: [], born: this.time, dead: false });
    this.pShots.push(s); return s;
  }
  meleeBox(p) { return { x: p.face > 0 ? p.x - 4 : p.x - 26, y: p.y - 16, w: 30, h: 32 }; }
  meleeTarget(p) {
    const r = this.meleeBox(p);
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      if (e.dead || e.d.tory || (e.type === 'boss' && e.state === 'intro') || !touches(r, frameBox(e))) continue;
      const d = Math.abs(e.x - p.x); if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  meleeKill(p, e) {
    this.after(0.05, { k: 'meleeHit', p: p.idx, e: e.id });
    // a swing also knocks musket balls out of the air
    const r = this.meleeBox(p);
    for (const s of this.eShots) {
      if (s.dead || !touches(r, frameBox(s))) continue;
      if (s.kind === 'ball' || s.kind === 'paper') { this.float(s.x, s.y, 'PING!', '#ffffff'); s.dead = true; }
      else if (s.kind === 'bomb') this.defuse(s);
    }
  }
  meleeCrate(p) { return this.mcrates.find(c => !c.broken && Math.abs(c.y - p.y) < 22 && (p.face > 0 ? c.x - p.x : p.x - c.x) > -6 && Math.abs(c.x - p.x) < 26); }
  defuse(b) { if (b.dead) return; this.float(b.x, b.y - 8, 'Fizzle!', '#ffffff'); this.puff(b.x, b.y); b.dead = true; }
  shotCrate(s, c) {
    if (s.dead || c.broken) return;
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    this.hitMCrate(c, 1); s.dead = true;
  }
  hitMCrate(c, dmg) {
    if (c.broken) return;
    c.hp -= dmg; this.flash(c);
    if (c.hp > 0) return;
    c.broken = true; c.brokenAt = this.time; this.puff(c.x, c.y); this.puff(c.x + 6, c.y - 4);
    if (c.tea) {
      this.float(c.x, c.y - 12, this.pick(['Tea overboard!', 'SPLASH!', 'No taxation!']), '#ffffff');
      this.addDollars(1, c.x, c.y - 24, 0.3);
      return;
    }
    const r = this.r();
    if (r < 0.25) { this.float(c.x, c.y - 12, 'Loot!', '#ffd27f'); this.spawnPickup(c.x, c.y - 6, this.pick(itemPool(this.run))); }
    else if (r < 0.6) {
      const e = this.spawn('regular', 0.5, c.y - 12); e.x = e.px = c.x; e.cool = 1.5;
      this.say(e, 'wait is it teatime rn?', 1.4);
    } else { this.float(c.x, c.y - 12, "It's just tea.", '#ffffff'); this.addDollars(1, c.x, c.y - 24); }
  }
  maybeDrop(e) {
    if (e.d.tory || this.done) return;
    const chance = (e.type === 'grenadier' ? 0.03 : 0.012) * this.run.dropMul;
    if (this.r() < chance) { this.spawnPickup(e.x, e.y - 8, this.pick(itemPool(this.run))); return; }
    // snacks: food heals, coffee/tea fills the special meter
    if (this.r() < (e.type === 'grenadier' ? 0.12 : 0.07)) {
      const hurt = this.players.some(p => !p.downed && p.cfg.hp < p.cfg.maxHp), r = this.r();
      const key = r < (hurt ? 0.6 : 0.35) ? (this.r() < 0.8 ? 'f_cake' : 'f_turkey') : (this.r() < 0.6 ? 'f_coffee' : 'f_tea');
      this.spawnPickup(e.x, e.y - 8, key);
    }
  }
  spawnPickup(x, y, key) {
    const snack = !!SNACKS[key];
    const pk = makeBody(this.newId(), 'i_' + key, x, y, { grav: true, bounce: 0.3, scale: snack ? 1 : 1.25 });
    Object.assign(pk, { key, life: 14, snack, dragX: 120, dead: false, vx: this.between(-30, 30), vy: -170 });
    this.pickups.push(pk); return pk;
  }
  collect(p, pk) {
    if (pk.dead || p.downed) return;
    const key = pk.key; pk.dead = true;
    const f = SNACKS[key];
    if (f) {
      const c = p.cfg;
      if (f.hp) c.hp = Math.min(c.maxHp, c.hp + f.hp);
      if (f.special) c.special = Math.min(100, c.special + f.special);
      this.float(p.x, p.y - 16, f.label, f.hp ? '#7fe07f' : '#ffd27f');
      return;
    }
    this.giveItem(p, key);
  }
  giveItem(p, key) {
    ITEMS[key].fn(p.cfg); p.cfg.items.push(key);
    const isNew = !this.run.almanac.includes(key);
    if (isNew) this.run.almanac.push(key);
    this.emit('item', { idx: p.idx, key, isNew });
  }
  teaSpill(x, y, owner) {
    this.emit('teaSpill', { x, y });
    this.float(x, y - 16, 'SCALDED!', '#ffb347');
    for (const e of this.enemies) if (!e.dead && !e.d.tory && Math.abs(e.x - x) < 30 && Math.abs(e.y - y) < 24) this.damageEnemy(e, 2 * owner.cfg.dmg, x, 30, owner, false);
  }
  makeMilitia() {
    this.militia = Object.assign(makeBody(this.newId(), 'militia', 30, GY - 12, { bw: 8, bh: 14, bx: 2, by: 2, grav: true }), { cd: 1.2, face: 1 });
    this.after(0.8, { k: 'militiaHello' });
  }
  updateMilitia(dt) {
    const m = this.militia; if (!m) return;
    const lead = this.players.find(p => !p.downed) || this.players[0], cx = this.camX;
    const dx = lead.x - lead.face * 22 - m.x;
    m.vx = Math.abs(dx) > 6 ? Math.sign(dx) * Math.min(140, Math.abs(dx) * 4) : 0;
    if (m.onFloor && (m.wallL || m.wallR || lead.y < m.y - 24)) m.vy = -380;
    if (Math.abs(lead.x - m.x) > 120 || lead.y < m.y - 70) { m.x = lead.x - lead.face * 18; m.y = lead.y - 10; }
    m.x = clamp(m.x, cx + 6, cx + W - 6);
    m.cd -= dt;
    let tgt = null, best = 230;
    for (const e of this.enemies) { if (e.dead || e.d.tory) continue; const d = Math.abs(e.x - m.x); if (d < best && Math.abs(e.y - m.y) < 30 && e.x > cx && e.x < cx + W) { best = d; tgt = e; } }
    if (tgt) {
      m.face = tgt.x < m.x ? -1 : 1;
      if (m.cd <= 0) { m.cd = 1.1; this.shoot(lead, 'mball', m.x + m.face * 8, m.y - 2, m.face * 300, 0, { dmg: 1.5, life: 0.9 }); this.puff(m.x + m.face * 10, m.y - 2); }
    } else m.face = lead.face;
  }
  // ---- the Peddler's cart ----
  updateCart(dt) {
    const cart = this.cart; if (!cart) return;
    this.shopCd -= dt;
    const near = !this.done && !this.over && this.players.find(p => !p.downed && Math.abs(p.x - cart.x) < 28 && p.onFloor);
    const cx = this.camX, hot = this.enemies.some(e => !e.dead && e.aware && !e.d.tory && e.x > cx && e.x < cx + W);
    cart.near = near ? near.idx : -1; cart.hot = hot;
    if (!near || hot || this.shopCd > 0) return;
    if (this.players.some(p => !p.downed && Math.abs(p.x - cart.x) < 28 && p.lastAct)) {
      this.players.forEach(p => { p.lastAct = false; });
      this.shopOpen = near.idx; this.emit('openShop', { who: near.idx });
    }
  }
  // While the shop is open the level is paused. Returns what happened so the shop screen can show it.
  shopBuy(who, i) {
    const o = this.cart && this.cart.stock[i]; if (!o || o.sold) return { ok: false };
    const def = SHOP[o.i];
    if (this.run.dollars < def.price) return { ok: false, poor: true };
    this.run.dollars -= def.price; o.sold = true;
    if (def.item) {
      const key = this.pick(itemPool(this.run)), p = this.players[who] || this.players[0];
      this.giveItem(p, key); o.item = key;
      return { ok: true, key };
    }
    def.fn(this.run);
    return { ok: true };
  }
  closeShop() { this.shopOpen = -1; this.shopCd = 0.6; this.players.forEach(p => { p.lastAct = false; }); }

  ironDrop(p) {
    this.shake(140, 0.01); this.noise(p.x, 160);
    this.emit('dust', { x: p.x });
    for (const e of this.enemies) {
      if (e.dead || e.d.tory) continue;
      if (Math.abs(e.x - p.x) < 58 && Math.abs(e.y - p.y) < 32) {
        this.damageEnemy(e, 2 * p.cfg.dmg, p.x, 140, p); if (!e.dead) e.stun = e.type === 'boss' ? 0.4 : 1.3;
      }
    }
    this.lanterns.forEach(l => { if (!l.broken && Math.abs(l.x - p.x) < 40) this.hitLantern(l); });
    this.mcrates.forEach(c => { if (!c.broken && Math.abs(c.x - p.x) < 40) this.hitMCrate(c, 3); });
  }
  shotGround(s) {
    if (s.dead) return;
    if (s.kind === 'coin' || s.kind === 'rivet' || s.kind === 'mball') s.dead = true;
    else if (s.kind === 'purse') this.burst(s);
    else if (s.impact) this.impactShot(s);
  }
  shotHit(s, e) {
    if (s.dead || e.dead || s.hit.includes(e.id)) return;
    if (e.d.tory) { s.hit.push(e.id); if (this.r() < 0.3) this.say(e, 'Hmph!', 0.6); return; }
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    s.hit.push(e.id); this.damageEnemy(e, s.dmg, s.x, s.kind === 'shoe' ? 90 : 40, this.players[s.owner]);
    if (--s.pierce <= 0) s.dead = true;
  }
  shotLantern(s, l) {
    if (s.dead || l.broken) return;
    if (s.impact) return this.impactShot(s);
    if (s.burst) return this.burst(s);
    this.hitLantern(l); s.dead = true;
  }
  impactShot(s) {
    const x = s.x, y = s.y, r = s.impact, dmg = s.dmg, owner = this.players[s.owner], kind = s.kind; s.dead = true;
    this.boom(x, y, r);
    if (kind === 'anvil') this.shake(120, 0.012);
    for (const e of this.enemies) {
      if (e.dead || e.d.tory) continue;
      const b = frameBox(e);
      if (Math.abs(b.x + b.w / 2 - x) < r + b.w / 2 && Math.abs(b.y + b.h / 2 - y) < r + b.h / 2) this.damageEnemy(e, dmg, x, 120, owner);
    }
    this.lanterns.forEach(l => { if (!l.broken && Math.abs(l.x - x) < r + 4 && Math.abs(l.y - y) < r + 8) { this.hitLantern(l); this.hitLantern(l); } });
    this.mcrates.forEach(c => { if (!c.broken && Math.abs(c.x - x) < r + 8 && Math.abs(c.y - y) < r + 8) this.hitMCrate(c, 3); });
    if (kind === 'bag') for (let i = 0; i < 3; i++) this.shoot(owner, 'coin', x, y - 4, this.between(-120, 120), this.between(-200, -120), { dmg: owner.cfg.dmg, grav: true, life: 0.9 });
  }
  burst(s) {
    const x = s.x, y = s.y, owner = this.players[s.owner], dmg = s.dmg; s.dead = true;
    this.puff(x, y);
    for (let i = 0; i < 8; i++) { const a = -Math.PI * (0.1 + 0.8 * i / 7); this.shoot(owner, 'coin', x, y - 3, Math.cos(a) * 200, Math.sin(a) * 220, { dmg, grav: true, life: 1, pierce: 1 }); }
  }
  damageEnemy(e, dmg, fromX, knock, owner, proc = true) {
    if (e.dead) return;
    const oc = owner && owner.cfg;
    if (!e.aware) {
      // Surprise! The first hit on a guard who hasn't noticed you lands hard.
      if (e.type !== 'boss' && !e.d.tory) { dmg *= 3; this.float(e.x, e.y - 20, 'SURPRISE!', '#ffd27f'); }
      e.alert();
    }
    if (proc && oc) {
      if (oc.crit && this.r() < oc.crit) { dmg *= 2; this.float(e.x, e.y - 18, 'CRIT!', '#ffd27f'); }
      if (oc.burn) { e.burn = 2; e.burnLv = oc.burn; e.burnOwner = owner.idx; }
    }
    if (e.type === 'boss') {
      const m = e.bossDmgMul(); dmg *= m;
      if (m < 1) { this.flash(e, 0.06, 0x888888); if (m === 0) return; }
    }
    e.hp -= dmg;
    this.flash(e);
    if (e.type !== 'boss' && knock) { e.vx = Math.sign(e.x - fromX || 1) * knock; e.knockT = 0.15; }
    if (owner && !owner.downed) owner.cfg.special = Math.min(100, owner.cfg.special + Math.min(dmg, 4) * owner.t.meter * owner.cfg.meter);
    if (e.hp <= 0) { e.die(); if (owner) owner.onKill(); }
    else if (proc && oc && oc.tea && this.r() < oc.tea) this.teaSpill(e.x, e.y, owner);
  }
  hitLantern(l) {
    if (l.broken) return;
    l.hp--; this.flash(l);
    if (l.hp > 0) return;
    l.broken = true; l.brokenAt = this.time;
    this.float(l.x, l.y - 6, 'SMASH!', '#ffd27f');
    const owner = this.enemy(l.owner); if (owner) owner.flee();
  }
  updateLanterns(dt) {
    for (const l of this.lanterns) {
      const owner = this.enemy(l.owner);
      if (l.broken || this.done || (owner && !owner.aware)) continue;
      l.charge += dt / 6;
      if (l.charge >= 1) {
        l.charge = 0;
        if (owner) this.say(owner, 'over here besties!', 1.2);
        this.spawn('regular', 1.08); this.spawn('regular', 1.2);
      }
    }
  }
  // ---- enemy attacks ----
  eshoot(kind, x, y, vx, vy, o = {}) {
    const hb = { ball: { bw: 5, bh: 5, bx: vx < 0 ? 2 : 9, by: 2 }, cball: { bw: 8, bh: 8, bx: 3, by: 3 }, bomb: { bw: 9, bh: 9, bx: 2.5, by: 4 }, paper: { bw: 10, bh: 8, bx: 3, by: 2.5 } }[kind] || {};
    const s = makeBody(this.newId(), kind, x, y, Object.assign({ grav: !!o.grav }, hb));
    s.vx = vx; s.vy = vy;
    Object.assign(s, { kind, life: o.life || 3, spin: !!o.spin, landed: false, fuse: 0, born: this.time, dead: false });
    this.eShots.push(s); return s;
  }
  eShotGround(s) {
    if (s.dead) return;
    if (s.kind === 'bomb') { if (!s.landed) { s.landed = true; s.fuse = 1.0; s.vx = s.vy = 0; s.grav = false; s.landX = s.x; s.landY = bb(s); } }
    else if (s.kind !== 'wave') { this.puff(s.x, s.y); s.dead = true; }
  }
  eShotHit(s, p) {
    if (s.dead || p.downed || p.invuln > 0) return;
    if (s.kind === 'bomb') return this.explode(s);
    p.hurt(1); if (s.kind !== 'wave') s.dead = true;
  }
  explode(s) {
    const x = s.x, y = s.y; s.dead = true; this.boom(x, y, BOMB_R); this.shake(90, 0.006);
    for (const p of this.players) if (!p.downed && Math.abs(p.x - x) < BOMB_R && Math.abs(p.y - y) < BOMB_R) p.hurt(1);
  }
  updateShots(dt) {
    const cx = this.camX;
    for (const grp of [this.pShots, this.eShots]) for (const s of grp) {
      if (s.dead) continue;
      s.life -= dt;
      if (s.kind === 'bomb' && s.landed) { s.fuse -= dt; if (s.fuse <= 0) { this.explode(s); continue; } }
      if (s.life <= 0 || s.x < cx - 50 || s.x > cx + W + 50 || s.y > H + 30) s.dead = true;
    }
  }
  // ---- the Stamp Man ----
  bossSlam(e) {
    this.shake(250, 0.02); this.puff(e.x - 14, GY - 4); this.puff(e.x + 14, GY - 4);
    if (e.phase === 3) this.puddles.push({ x: e.x + e.face * 24, t: 6 });
    [-1, 1].forEach(d => this.eshoot('wave', e.x + d * 16, GY - 5, d * 190, 0, { life: 2.6 }));
  }
  setBossPhase(n) {
    this.bossPhase = n;
    if (n > 1) this.crier(['', '', "He's coming over the desk!", 'FINAL NOTICE! Mind the ink!'][n], 1.6);
  }
  flipDesk() {
    const d = this.solids.find(r => r.id === this.deskId); if (!d) return;
    d.on = false; this.deskId = 0;
    this.shake(250, 0.015); this.emit('deskFlip', { x: d.x + d.w / 2, y: d.y + d.h / 2 });
  }
  inkAt(x, y) { return !!this.puddles && y > GY - 20 && this.puddles.some(p => Math.abs(p.x - x) < 26); }
  bossContact() {
    const b = this.boss; if (!b || b.dead || !(b.state === 'charge' || (b.state === 'air' && b.vy > 0))) return;
    const bb_ = frameBox(b);
    for (const p of this.players) if (!p.downed && touches(bb_, frameBox(p))) p.hurt(1);
  }
  bossDown(e) {
    this.done = true; this.players.forEach(p => { p.invuln = 99; }); this.puddles = [];
    this.enemies.forEach(o => { if (o !== e && !o.dead) o.die(); });
    this.eShots.forEach(s => { s.dead = true; });
    this.say(e, 'I\'m leaving a 1-star review', 2);
    this.shake(400, 0.02);
    this.after(1.4, { k: 'crier', msg: 'The Stamp Man is... stamped out!', dur: 2 });
    this.after(4, { k: 'finish', scene: 'End', data: { win: true } });
  }
  addDollars(n, x, y, chance = 1) {
    if (this.r() > chance) return;
    this.run.dollars += n * this.run.dollarMul * (this.run.players.some(p => p.trade === 'merchant') ? 1.25 : 1);
    this.float(x, y, '+$' + n, '#ffd27f');
  }
}

if (typeof module === 'object' && module.exports) {
  module.exports = { Sim, Player, Enemy, createRun, startLevel, levelSeed, itemPool, encodeInput, decodeInput, INPUT_BITS, rngNext, rngShuffle, rngPick,
    TRADES, TRADE_KEYS, EDEF, ITEMS, ITEM_KEYS, LAWS, SHOP, SNACKS, FRAMES, W, H, GY, DT, TICK_HZ, MAX_PLAYERS };
}
