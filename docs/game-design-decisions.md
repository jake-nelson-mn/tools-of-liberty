# Colonial Roguelike Shooter – Design Decisions

Working title: **Tools of Liberty**
Planning board (whiteboard): https://claude.ai/artifact/KBqJUu44D27KM62QWXtEVy
Playable prototype: https://claude.ai/artifact/3KPmJXHteuq69ZPNARFL7k

## Platform & scope
- Plays on PC and mobile (responsive layout, touch controls)
- Co-op play required: same-screen 2-player on PC first; online co-op later so phones can team up
- Claude writes the code
- Balance/difficulty tuning is deferred until the high-level design is locked; for now the build only needs to be playable enough to judge ideas.

## Distribution & business model (agreed 2026-11-25)
- **Free to play everywhere:** browser, Steam and mobile app stores, all from the same Phaser code (wrapped for Steam and phones).
- **Money: optional cosmetic purchases later.** Never power, never anything that speeds up progress. To keep that clean, real-money cosmetics are a separate shelf; **Continental Dollars stay earn-only** (they buy shop upgrades and laws, so selling them would be pay-to-progress).
- Implications to plan for: player accounts + cloud saves so purchases and progress follow you across platforms; each store's purchase rules (Apple/Google require their own in-app purchase systems on phones); privacy policy and age ratings before launch.

## Online co-op (agreed 2026-11-25)
- Online co-op is in. **Host-authoritative:** one player's game runs the real simulation; partners send their button presses and receive the game state. Partners' own movement is predicted locally so it feels responsive.
- Peer-to-peer (WebRTC) with a small matchmaking/relay server, so browser, Steam and phone players can join each other with an invite code.
- The game is being structured for this now (game logic separated from drawing; remote players are just another input source), even though online play ships later.
- **Party size:** launch with 2 players (local and online). A separate **4-player mode** comes later with its own tuning (enemy counts, boss health, camera). The code keeps player count flexible (no hard-coded 2) so 4-player doesn't need a rewrite.
- **Cross-play is required:** browser, Steam and phone players can all play together.
- **Joining is just an invite code:** no account needed to play online. Accounts stay optional and are only for cloud saves and cosmetic purchases.

## Pillars (locked)
1. **Nonstop action** – always shooting, dodging or moving; only brief breaks between levels to pick upgrades
2. **Your trade is your character** – each job plays completely differently
3. **Every run is different** – random upgrades, levels and events
4. **History played straight, but silly** – the setting is real; the jokes come from it

## Story (agreed)
- **Rule:** story never gets between the player and the fighting. Every story moment is short and skippable, and most of it is told around runs, not during them (Hades model).
- **Premise:** ordinary tradespeople from **Lesser Puddington**, a small fictional Massachusetts town, have had enough of Parliament's silly laws and the Redcoats on everyone's couches. Real history (Tea Party → Yorktown) is the backdrop.
- **Villain throughline:** **General Lord Pompington** (fictional) is behind everything – the Stamp Man works for him, he hires the Hessian colonel, final boss at Yorktown. Sends the town pompous letters between acts.
- **Real historical figures appear as cameos** – they show up in scenes and talk (not playable). They play it fairly straight; the townsfolk are the silly ones. Candidates: Paul Revere (a real silversmith – welcomes you when the Silversmith unlocks), Ben Franklin (runs the Inventor's Kite event), Samuel Adams (chairs the Town Meeting; Tea Party in Act 1), George Washington (Act 2 – winter camp ~Valley Forge, river crossing ~Delaware), Lafayette (Yorktown, Act 3).
- **How it's told:**
  1. Opening: one short comic-strip intro (first run; skippable after).
  2. Between acts: a **broadside** – one-page period newspaper with one funny headline and one picture (e.g. "HARBOR NOW 40% TEA").
  3. In runs: the **Town Crier** narrates.
  4. Town hub carries the long story: townsfolk react to runs, new conversations unlock with progress, the town visibly changes (repairs, a Liberty Pole goes up).
  5. Ending: beat Yorktown → final broadside → prompt **"Continue the war effort?"** (Endless Mode).

## Voice: two registers (agreed)
The core running joke is an **anachronistic clash** between two ways of talking.
- **Internet-speak / Gen Z slang:** Redcoats, Tories, townsfolk, patriots, the player's trades and the fictional bosses. Redcoats say things like "wtf", "lmao ok", "skill issue (mine)" when defeated; "brb reloading"; the Stamp Man says "per my last notice..." and gets his "wig. snatched."
- **Formal 18th-century English (the straight man):** British law cards, the Town Crier ("Hear ye!"), broadsides, and **every real historical figure**. Cameos quote their **actual words** from real speeches, letters and orders.
- **The signature beat:** a real figure delivers a genuine, solemn quote; the patriots react in slang ("Go off, king"); then an awkward pause as the irony lands (e.g. calling George Washington "king"). Cameo scenes are built around that rhythm: quote → slang reaction → beat of silence / reaction shot.
- **Rules:** historical quotes must be verified against primary sources (many popular Washington/Franklin "quotes" are fake). Slang is rationed so the contrast stays sharp: short reactions, never paragraphs. Profanity stays at abbreviations ("wtf") – nothing spelled out. All lines live in easy-to-edit lists so dated slang can be swapped out.

## Core loop
- **Town hub** (Lesser Puddington) between runs (see Unlocks): walk around town, check progress, spend Continental Dollars, start a run.
- **Story Mode:** 3 acts (Boston → Winter camp → Yorktown), each 2 levels + a boss. ~20 min run.
- **Endless Mode** unlocks after the first Story Mode win (see Endless). After any Story win, the game asks "Continue the war effort?" to carry the same run into Endless; once unlocked, Endless can also be started from the hub.
- Between levels: choose 1 of 3 **British Laws to repeal** (see Upgrades). Occasionally a **Town Meeting** replaces the law screen.
- Random events happen **inside levels** (see Events).
- Co-op: revive a downed partner; run ends when both players fall

## Level design (agreed, from research on Metal Slug / Contra / Gunstar Heroes)
- **Every screen should offer something new** – no long flat hallways (Gunstar Heroes is criticized for exactly that).
- **Verticality:** platforms, stacked cargo, rigging, rooftops; enemies placed above and below you. One-way ledges you can jump up through; solid blocks you climb.
- **Breakable scenery with rewards and gags** (Metal Slug-style).
- **Set pieces and choices:** each level is a short "mini war movie" of distinct sections, with occasional branching routes (Metal Slug 3-style).
- **Built from sections** so levels can later be shuffled for run variety.
- **No forced stops.** The camera never locks you in place. A level ends when you walk off its right edge (signpost marks the exit). **Exception: a short breather before a boss.**
- **Guard posts, then the alarm.** Sections are dotted with guard posts; once any guard raises the alarm, alerted reinforcements keep arriving (dropping in from above) for the rest of the level. Reinforcements ahead are Regulars/Grenadiers; anything coming from behind is a Light Bob.
- **Pacing template (agreed 2026-11-28, revised after playtest):** every Act level runs 7 beats: opener → wave 1 (the level's new idea alone, then a small group of known enemies; no reinforcements yet) → set piece (first real mix, two routes) → twist → rest (the Peddler lives here, plus an optional reward) → finale (hardest mix) → breather + exit. Each beat has 2+ hand-made variants; a run picks one per beat. During rest beats reinforcements stop and off-screen stragglers quietly give up (no announcement). Each section sets its own reinforcement mix; an enemy type only joins the mix after it has been introduced. Enemies don't fire until on screen. The Peddler won't trade while enemies are shooting on screen.
- **Platforms must earn their place:** a platform is a choice (drop in for a surprise attack, cover from musket fire, a route to a reward), never a wall on the main path. The ground path stays open; low crates double as cover.
- **New enemy introductions happen in calm moments:** e.g. the first Light Bob only sneaks in once no alerted enemies are on screen, and reinforcements wait while he's alive.
- **Tea Party = hanging tea chests:** chests hang from cargo cranes over the guards; shoot or swing at the rope (or the chest) to drop it ("SPECIAL DELIVERY!"). Kills Redcoats below, smashes Tory lanterns, makes Tories flee; a shadow marks the drop zone; crate-ledges let you line up the shot.
- **Harbor Docks v0.6.1 beats:** Quiet/Fishing pier → Cargo stacks/Barricade (Grenadier alone on a plank, then 2 card players you can drop on from above) → The ship (cannon at stern or bow) → Tea Party (cranes or ship yard) → Peddler's jetty/crates (rest + shop) → Warehouse rooftops/Tall warehouse (finale) → Road to town. ~3,880 px.
- **Old Harbor Docks layout (v0.5, superseded):** 1. quiet pier (lone tea-sipper teaches the sneak attack) → 2. cargo stacks (crate staircase, planks, guards up high, grenadier lobbing down, mystery crate on top) → 3. moored ship (board via crates; **upper route** through rigging + crow's nest lookout, mystery crate on the rigging; **lower route** along the deck with a deck cannon) → 4. Tea Party (row of tea crates to smash into the harbor for bonus dollars, Tory Signaler) → 5. warehouses (bouncy market awnings launch you to the rooftops, Peddler's cart on the street) → 6. last stretch to the TOWN SQ. sign.

## Boss design (agreed, from research on Cuphead / Metal Slug / Hollow Knight)
- **Attacks make you move.** Every attack follows telegraph → attack → opening to punish.
- **Phases change the fight**, not just health/damage: new attacks, arena changes, different weak points.
- **Weak points and punish windows** (Metal Slug-style): a boss is much easier to damage at specific moments.
- **No pinning:** arenas have escape ledges the boss can't climb; the boss keeps some distance; contact damage only during actual body attacks (charges, landing slams); every charge has a wind-up you can jump over.
- **The Stamp Man (v0.5):**
  1. **Paperwork** – behind his customs desk. Low shots hit the desk; jump (or use the balconies) to hit him. Throws stamped papers; every third action he **leans over the desk to stamp "APPROVED!"** (takes double damage, sends a shockwave along the ground). Ends at 2/3 health: he flips the desk.
  2. **Collections** – keeps his distance, then either **Stamp Slam** (red landing marker, leap, shockwaves; **stamp gets stuck** for ~1.4s = double damage) or **Charge** ("!" wind-up, charges across the square, bonks the wall and is **dazed** = double damage).
  3. **Final Notice** (1/3 health) – faster; slams leave **red ink puddles** that slow you; **Tax Collectors** run in to steal your dollars (kill one to get them refunded); paper barrages return.
  - Arena: balconies on both sides and a high beam in the middle; he can't climb.

## Enemy awareness (agreed)
- **Lore:** the British don't treat townsfolk as a threat until you give them a reason – guards are going about their day when you arrive.
- **Idle activities** (each guard does one): sipping tea, napping, polishing a musket, playing cards (in pairs, facing each other), feeding a pigeon, reading a Loyalist pamphlet. Tory Signalers wait by an unlit lantern.
- **Detection is range-based (default):** a guard sees far in the direction he's facing and only a short way behind him; nappers see half as far. **No "?" indicator** (too cluttered; final art will show busy vs. alert). A brief red **"!"** pops when he raises the alarm.
- **Noise:** attacking (any attack or special) alerts guards within earshot even if they can't see you.
- **Alarm spreads:** an alerted guard rouses nearby friends after a beat. Their props drop (tea spills, pigeon flies off, cards scatter).
- **Surprise attack:** your first hit on an unaware guard does triple damage ("SURPRISE!").
- **Alerted behavior:** guards keep their distance, step back if you rush them, hop over crates, aim up/down at players on other levels. Tory lanterns only start charging once the Tory is alerted.
- **Override hook for future trades:** a trade can be flagged "unnoticed" so guards ignore it until it attacks – e.g. a **Socialite** trade.

## Endless Mode (agreed)
- **No historical framing needed** – it doesn't count years or pretend to be accurate. Prompt is simply "Continue the war effort?"; loops are just numbered (e.g. Campaign 2, 3, 4…).
- **Harder each loop:** all three acts again with tougher, more numerous enemies (including faster Redcoat reloads).
- **Remixes:** acts mixed up (Boston in winter, Yorktown at night, docks in Fog).
- **Royal elites:** gold-trimmed versions of regular enemies with an extra trick (e.g. Royal Grenadier's bombs split).
- **Returning bosses** with new attacks (the Stamp Man now has two stamps).
- **Laws carry over** from the Story run; once the real laws run out, the Crown passes absurd made-up ones ("The Powdered Wig Mandate", "The Act Against Excessive Liberty").
- **Crown's Decrees:** each new loop starts with one random penalty (e.g. "All Redcoats now wear armored hats").
- Items stack without limit – Endless is where builds get gloriously broken.
- **Rewards:** Hall of Records in the hub (furthest loop per trade, solo and co-op); bonus Renown per loop survived; milestone cosmetics.

## Events (inside levels)
Each level has a chance to include one or two event spots built into the scenery. Walking past skips them.

**Stops – choice events with their own screen.** Walk up and press the interact button (E / Enter / D-pad up / on-screen SHOP button) to enter; the action pauses on a quick choice screen, then play resumes. In co-op, players share one wallet and take turns choosing on the same screen.
- **Peddler's cart** – its awning is bouncy like the market awnings. Sells consumables and the occasional item, for Continental Dollars. Grumbles about your worthless money but takes it anyway.
- **Tavern** (nod to Boston's Green Dragon Tavern) – a hot meal to heal; a round of drinks for a short power boost; a rumor that warns of the next level's twist.
- **Smuggler** (in an alley) – a strong item cheap, but the Tax Collector may come to take it back.

**In-world events – no pause; the player decides whether to interact.**
- **Mystery crate** – smash it: an item, a napping Redcoat (quick fight, bigger reward), or tea (dump it in the harbor for a small bonus).
- **Tea crates** – smash them into the harbor for a chance at a dollar.
- **Militia Muster** – a stretch of targets to shoot while moving, reward at the end.
- **Inventor's Kite** (stormy levels) – touch the string to gamble: big random upgrade or a zap of damage. (Ben Franklin cameo.)

**Between levels (occasional, replaces the law screen):** **Town Meeting** – vote between two rewards; in co-op both vote, a tie means everyone argues and gets nothing.

## Upgrades (per run)
**0. Snacks (common drops, not items)** – food heals, drinks fill the special meter. Johnnycake (+1 HP), Turkey Leg (+2 HP, rarer), Patriot Coffee (+40% special), Confiscated Tea (+25% special). ~7% per Redcoat (12% Grenadiers); food is more likely when someone is hurt.
- **Drops must read at a glance:** snacks sit on a plain white plate with no glow; items are bigger, glow gold, cast a pillar of light and have orbiting sparkles (rare-loot look).

**1. Items (random drops from enemies)** – Isaac-style: pick one up and your character does something different (extra projectiles, armor, lifesteal, poison…). Many are funny objects with goofy effects (e.g. a cup of tea that sometimes spills and scalds enemies).
- **Rare: target is about one item per level** (from drops, crates and the Peddler combined).
- Each trade has ~6–8 signature items that only drop while playing that trade; once discovered, the item joins the drop pool for all trades (see Almanac).
- Items are built as stackable modifiers on attacks so most combinations work automatically, plus a few hand-made named combos.
- Every item shows a one-line description on pickup (joke in the name, effect clear).
- Rarer/stronger items get lower drop odds; possibly let players switch off items later.
- In the build: Blacksmith – Spare Rivets (+1 projectile), Leather Apron (chance to block a hit), Hot Coals (burn). Merchant – Loaded Dice (crits), Cup of Tea (scalding splash), Ledger of Debts (heal per 10 kills). Shared – Powdered Wig (+1 max health), Pocket Watch (faster special).

**2. British Laws (pick 1 of 3 between levels)** – each option is a real British act the player chooses to repeal for a themed benefit. Law text stays formal and period-accurate (see Voice).
- **A repealed law never comes back in that run** – more pressure on each choice.
- **Laws you pass over stay "in effect" and can be offered again later** in the run.
- A Story run has ~8 picks, so the pool needs roughly 15 laws.
- In the build: Quartering Act (1765) → +1 max health; Currency Act (1764) → +50% Continental Dollars; Townshend Acts (1767) → shots pierce one more foe; Sugar Act (1764) → faster movement and attacks; Stamp Act (1765) → throws recharge faster; Tea Act (1773) → more item drops; Massachusetts Government Act (1774) → a militiaman companion.
- Still to add: Boston Port Act → supply crates drop during levels; Proclamation of 1763 → secret paths and bonus rooms; more.
- Idea, not decided: unrepealed laws carry a small visible penalty (e.g. Quartering Act: a Redcoat sometimes pops out of a doorway) – hold until balance.

## Unlocks & permanent progression (agreed)
- **Guild Renown (trades):** each family has a guild with a Renown bar. Every run with a trade from that family fills it (more for going further). Milestones unlock that family's trades in order (e.g. Silversmith → Candle Maker → Carpenter). First unlock comes fast (~2–3 runs); later ones take longer. Renown always moves forward, so bad runs still count.
- **The Almanac (items):** first pickup of a trade's signature item shows "Discovered!" and adds it to the shared pool and to the Almanac – a collection book with a funny entry per item.
- **Commendations (achievements):** 3–5 goals per trade (e.g. "As the Blacksmith, Iron Drop 3 Redcoats at once"). Most give a small, capped permanent boost to **every** trade, themed to the trade (Blacksmith → defense, Merchant → luck, Farmer → healing); a few unlock an alternate move instead (e.g. a second version of a special). Each also adds bonus Renown.
- **Continental Dollars:** during a run, consumables at the Peddler and Tavern. Between runs: cosmetics (hats, coats), better shops (Peddler carries more stock), new laws added to the repeal pool. **Dollars never buy raw power** – that's what Commendations are for. Target earnings ~$10–20 per level.
- **Town hub:** a small walkable town between runs. Guild halls show Renown, the General Store sells Dollar items, the Almanac lives in the print shop, the Hall of Records tracks Endless bests.

## Combat rules (from playtests)
- **Metal Slug model:** every trade's basic attack has some range. Ranged trades get more range and accuracy; tanks get short-range, scattered shots.
- **Up close, the basic attack automatically becomes a one-hit-kill melee** (bosses take heavy damage instead). The swing also knocks musket balls out of the air and puts out bombs.
- **Drop through platforms:** hold Down and press Jump while standing on a one-way platform (keyboard, gamepad, or joystick-down + jump on phones).
- **Enemies never get stuck on scenery:** they hop small obstacles and clamber up walls (buildings, crate stacks); Light Bobs jump up to platforms to reach you. Safety net: an enemy that can't move for 3s is dropped back in near the players.
- **Double jump for everyone:** the double jump peaks about where the old single jump did. It trades precision for height (looser air control after the second jump).
- **Challenging, not frustrating:** every enemy attack has a readable tell. Redcoats show a muzzle spark before firing; Grenadiers wind up (fuse sparks) before throwing; cannons spark before firing; Light Bobs stop and glint before lunging.
- **Enemy projectiles must be easy to see, especially on phones:** large, bright and glowing, pulsing slightly. **Hitboxes are smaller than the visuals**, so near-misses feel fair.
- **Difficulty target:** the first run should be beatable without upgrades, but not comfortably; not every player should clear Level 1 every time.
- **Every fighting enemy has a close-range move** so walking up and meleeing isn't a free win: Regulars do a quick bayonet jab (0.28s tell, 1 heart, knockback) – but not mid-reload, which stays the opening; Grenadiers do a slow two-handed shove (0.38s tell, 1 heart, big knockback). Hit them during the tell and you win the trade. The Blacksmith can't be knocked back. Tories and cannons are the exceptions.
- **Quips are a treat:** Redcoats get **at most 4 lines per level, total** (defeat, alarm and reload lines combined), spaced at least ~20s apart. Scripted boss and story lines don't count.

## Trades (locked)
Three families; each family has one trade per play style. Start with one trade from each family (all different styles); unlock the rest through Guild Renown.

| Family | Tank | Ranged | Area | Support |
|---|---|---|---|---|
| Artisan | **Blacksmith** | Silversmith | Candle Maker | Carpenter |
| Commerce | Dockworker | **Merchant** | Peddler | Tavern Keeper |
| Agriculture | Woodcutter | Fisherman | **Farmer** | Beekeeper |

**Bold** = starting trade. Possible 4th "Learned" family later: Printer, Apothecary, Schoolmaster. Idea for a later trade: **Socialite** (guards ignore them until they attack – see Enemy awareness).

## Starter kits
Every trade has: Main attack (ranged, becomes one-hit melee up close), Throw (a few charges that recharge one at a time), Special (charges as you fight), Movement twist, Co-op combo.

**Throw charges (agreed):** the HUD shows one icon per charge under the special bar; spent charges go dark and a small bar fills under the one recharging. On phones the THROW button shows the count. **Balancing lever:** weaker throws get more charges, stronger throws fewer.

**Blacksmith (Tank)**
- Main: hot rivets – short-ish range, a little scattered, two at a time (v0.6.2: ~25% more range, half the spread). Up close: hammer smash
- Throw: horseshoe that bounces between enemies – **3 charges, 3s recharge each** (weaker throw, more charges)
- Special: anvil drop, screen shake
- Movement: Iron Drop – slam straight down from a jump; shockwave stuns nearby enemies. Can't be knocked back
- Co-op: heats a partner's shots for fire damage

**Merchant (Ranged)**
- Main: rapid coin flicks – long range, accurate. Up close: cane whack
- Throw: heavy coin purse that bursts into a spray of coins – **2 charges, 4.5s recharge each** (stronger throw, fewer charges)
- Special: money bag barrage from the sky
- Movement: quick backstep dash while still firing
- Co-op: tosses coins to a partner to fill their special meter
- Perk: bonus Continental Dollars

**Farmer (Area)**
- Main: lobbed cabbages and pumpkins that splatter
- Throw: releases a chicken that chases the nearest Redcoat
- Special: cattle stampede across the screen
- Movement: pitchfork vault for an extra-high jump
- Co-op: splattered enemies are slowed and take bonus damage from a partner

## Enemies (locked)
- **Redcoat Regular** – a musket holds one shot: aims (muzzle sparks, no speech), fires (angled up/down toward players on other levels), then **reloads for a couple of seconds**, standing still and vulnerable. Reload speed is a difficulty lever. Occasional rate-limited reload quips ("brb reloading").
- **Grenadier** – winds up (fuse sparks), then lobs a slow, high bomb at your height. A marker shows where it will land and the blast radius; the bomb sits ~1s before exploding. Shooting or swinging at a bomb defuses it ("Fizzle!"). Very tall hat.
- **Light Bob** (in the build) – real nickname for British light infantry (famous for the 1777 bayonet raid at Paoli). Comes **from behind**, in two parts: (1) jogs to catch up when far (can't simply be outrun), then **creeps up slowly on tiptoe** when close – your chance to turn and deal with him; (2) at ~90px he crouches with a bayonet glint (0.45s tell), then **rushes** for 2 hearts. Jump the rush or hit him first; afterwards he's winded for ~1.2s. A blinking red arrow at the left screen edge warns he's coming. Introduced alone in a calm moment.
- **Deck cannon** (in the build) – stationary; sparks, then fires a big cannonball along its level. Jump it or destroy the cannon.
- **Dragoon** – cavalry charge across the screen
- **Officer** – powers up nearby troops; priority target
- **Hessian** – tough hired soldier; distracted by Merchant coins
- **Tax Collector** (in the build, Stamp Man phase 3) – runs at you, steals up to $2 and flees; kill him to get it refunded
- **Cannon Crew** – fires from the background; marks where shots land

**Tories (non-fighters)** – don't attack but help Redcoats if left alone. You stop them by wrecking their gear, not hurting them; they flee shaking a fist.
- **Tory Signaler** – lights a lantern to call reinforcements once alerted; smash it
- **Tory Supplier** – passes out powder so Redcoats fire faster; tip the cart
- **Tory Tea Server** – serves tea that heals Redcoats; spill the pot

**Bosses**
- Act 1 (Boston): **The Stamp Man** – see Boss design (works for Pompington)
- Act 2 (Winter): **Hessian colonel** on an armored sled over the ice (hired by Pompington)
- Act 3 (Yorktown): **General Lord Pompington** (fictional) and his oversized fortress

## Levels (locked)
| Act | Level 1 | Level 2 | Boss arena |
|---|---|---|---|
| 1: Boston | Harbor docks: crates, ships, tea | Streets & rooftops: Tories in windows | Town square: the Stamp Man |
| 2: Winter | Frozen forest: slick ice, icicles | River crossing: ice floes & rowboats | Frozen river: Hessian sled |
| 3: Yorktown | Siege trenches: cannon fire | Storming the redoubts (small forts) | Lord Pompington's fortress |

Variety: levels assembled from shuffled hand-made sections; random modifiers (Fog, Payday = double coins, Tea Shortage = angrier Tories).

## Tone & art (locked)
- **Look:** chunky pixel art, big bouncy Metal Slug-style animation. Earthy colonial palette so red always reads as enemy. Guard art should make "busy" vs. "alert" obvious at a glance.
- **Text must be easy to read, especially on phones:** UI text uses a clean, heavy rounded sans (Nunito ExtraBold) rather than a pixel font – pixel fonts turned "c" into "o" and "2" into "8" at small sizes. Minimum on-screen text size is bumped up for phones.
- **Humor:** no blood – beaten Redcoats keel over, hats flying, with an internet-speak parting line ("lmao ok"). See **Voice** for the two-register rule.
- **Voice:** a pompous Town Crier announces levels, bosses and upgrades ("Hear ye!") in formal period English.
- **Sound:** warm 16-bit band sound, drum-driven. Fife only for short hooks; public-domain period tunes (e.g. "Yankee Doodle") appear as brief quotes inside original tracks, never looped whole. Adaptive layers. Separate music / SFX volume sliders. Music tracks easy to swap so Jake can arrange his own.

## Production: art & music (agreed 2026-11-25)
- **Art is made outside Claude** by an artist Jake hires or partners with. Claude's job: clear handoff docs – an **art bible** (style, palette, scale, animation rules, references) and an **asset inventory** (every sprite, animation, tile set, UI piece and effect, with sizes, frame counts and file naming). The game keeps using placeholder art in the meantime, built to the same sizes so final art drops in.
- **Music: Jake has input but doesn't write it all.** Likely a composer or music library, with Jake setting direction, approving themes, and possibly writing hooks or arranging the period-tune quotes. Claude's job: a **music brief** (mood per level, adaptive layers, loop/stem specs, file formats) and a track list.
- **Scale (decided):** native screen **480×270** (scales cleanly to 1080p and 4K), **characters 32px tall**, 16px tile grid. Screen is ~15 characters wide. The prototype still uses the old 384×216 / 16px scale; converting it (with re-laid-out levels and jump heights) is the next build step. (Game logic is now separated from drawing for online co-op; see Tech.)
- **Handoff docs:** Art Bible https://claude.ai/artifact/Qa2wpAmNvbn6ktL1XQBgZ7 and Asset Inventory sheet https://claude.ai/artifact/6cPr7h1PkjzSCD9X7W21BX (every asset with size, frames, file name, priority Slice/Later, status). Review starts with a style test: Blacksmith idle+run, one Redcoat (idle, aim, defeat + flying hat), a strip of docks tiles.
- **AI art prompt pack:** https://claude.ai/artifact/GkeSK7bj8CbKpXRVRRcYKz – shared style block + per-asset prompts keyed to inventory IDs; AI output treated as concept/starting art, cleaned up in a pixel editor.
- Music brief: still to write.

## Tech
- Browser game built with Phaser 3; one build for PC and phones, played from a link. Game logic runs on a 384×216 grid, **rendered at 3× (1152×648)** so sprites and text stay crisp when scaled to the screen.
- The UI font is embedded in the page, so text never falls back to a system font.
- **Input layer:** keyboard, gamepad, on-screen buttons and gestures all feed one set of actions (move, jump, attack, throw, special, trade move, interact). Gestures are a lookup table (currently swipe down = trade move, swipe up = jump), so new gesture-based specials on mobile are a small addition.
- Same-screen co-op keys: P1 WASD + J/K/L + E (interact); P2 arrows + , . / + Enter (or a gamepad).
- Almanac discoveries and the Continental Dollar treasury are saved in the browser.
- Dialogue lines live in lists at the top of the game code (`src/sim.js`), so the slang can be updated without touching game logic.
- **Built for online co-op (v0.6.3):** the game rules run as a separate simulation (`src/sim.js`, no graphics) at a fixed 60 steps per second, driven only by each player's button presses, with all randomness from one seed per run. The same seed and the same presses always give the same game, and the whole state can be saved and restored at any moment, which is what the host will send to partners. Drawing (`src/game.js`) only reads that state. Supports 1-4 players underneath (menus offer 1-2). Plan for the networking itself: `docs/netcode-plan.md`.

## Code
- **GitHub:** https://github.com/jake-nelson-mn/tools-of-liberty (private). All code lives here; build with `python3 build.py`, test with `python3 tests/smoke.py`. Any chat in this Project can attach the repo to work on the code.
- **Working split (agreed 2026-11-29):** separate chats for Build (owns the code), Levels, Content, Story & writing, Art & music. Design chats write specs and update this doc; the Build chat implements them.

## Research
- Level design research (2026-11-27): https://claude.ai/artifact/Co7ydbYP8F8VnqznhC9gNp – proposes a fixed 8-slot pacing template per level (opener, wave 1, stop, set piece, twist, rest, finale, breather) filled from hand-made section variants; rest beats pause reinforcements; every enemy introduced alone first; on-screen-only firing. Not yet agreed by Jake.

## Status
All big design decisions are made. Still to detail (not blocking): item lists per trade, full law list (~15), Commendation lists, remaining trades' kits, balance/tuning.

## Build history
- **v0.1:** Harbor Docks + Stamp Man; Blacksmith & Merchant; Regulars, Grenadiers, Tory Signaler; upgrades; Town Crier; co-op with revives; touch controls; placeholder art. No sound.
- **v0.1.1:** fix – level could stall if an enemy got stuck off-screen.
- **v0.2 (playtest 1 feedback):** ranged basic attacks + one-hit melee up close; double jump with looser air control; slower movement; ~2× more enemies; faster enemy fire; lower HP (Blacksmith 7, Merchant 4); boss HP 110; money cut to ~$10–20 per level.
- **v0.3:** item drops (8 items, Almanac saved in browser); law-repeal screen (7 real acts); Peddler's cart stop; Mystery crates; militiaman companion.
- **v0.3.1 (playtest 2 feedback):** items ~1 per level; fair bombs (tell, slow arc, landing marker, defusable); Redcoat reloads; no camera locks; breather before the boss.
- **v0.3.2 (mobile visibility):** large glowing enemy projectiles with small hitboxes.
- **v0.4 (guards on duty):** guard posts with idle activities; sight + noise detection; alarm spreads; surprise hits; reinforcements after the alarm; "unnoticed" trade hook.
- **v0.4.1:** removed the "?" suspicion indicator.
- **v0.5 (level & boss design):** Harbor Docks rebuilt in 6 sections with platforms, one-way ledges, a boardable ship with two routes, deck cannon, tea crates, bouncy awnings and rooftops; Redcoats aim at other heights, grenadiers lob to your height; reinforcements drop in from above. New 3-phase Stamp Man (desk, lean window, stamp slam + stuck window, charge + dazed window, ink puddles, Tax Collectors); balconies and a beam so you can't be pinned; contact damage only during body attacks.
- **v0.5.1 (QoL):** 3× rendering for crisp visuals; embedded Nunito ExtraBold UI font with larger small text; menu and HUD re-spaced; fixed "March!" doing nothing after a run ended (also fixed the same stale-state bug in the law screen and the Peddler's shop on second runs).
- **v0.5.2:** throw charges with a HUD indicator (Blacksmith 3, Merchant 2; recharge one at a time; Stamp Act speeds recharge); Light Bobs replace rear reinforcements – fast bayonet ambushers with a clear tell, a punish window and an off-screen warning arrow.
- **v0.5.3 (voice pass):** all Redcoat, Tory, Stamp Man and patriot lines rewritten in internet-speak; law cards and Town Crier left formal.
- **v0.5.4:** Redcoat quip budget – max 4 per level, ~20s apart.
- **v0.5.5 (QA pass):** enemies clamber over walls and get rescued if jammed; Light Bobs jump to platforms; Down + Jump drops through platforms; bouncy Peddler's cart awning; snack drops (food heals, coffee/tea fills special).
- **v0.5.6:** items and snacks look clearly different (gold light pillar + sparkles vs. plain plate); teapot redrawn so it isn't confused with the Cup of Tea item.
- **v0.6 (level redraft):** Harbor Docks rebuilt on the 8-beat pacing template with two variants per beat (shuffled each run); rest beats pause reinforcements and clear off-screen stragglers ("The coast is clear... for now."); per-section reinforcement mixes; first Light Bob introduced alone; Redcoats and cannons only fire once on screen; Peddler moved to its own rest stop.
- **v0.6.1 (playtest fixes):** gentler wave 1 (Grenadier alone, then 2 Regulars, no reinforcements); platforms redone as choices (planks on posts, crate-ledges, low cover crates) instead of walls; first Light Bob waits for a calm moment; early shop stop removed, Peddler moved into the rest beat and blocked during firefights; no "coast is clear" announcement; Tea Party rebuilt with hanging tea chests you drop on enemies.
- **v0.6.2:** standalone awnings/planks get a stall or posts (no floating awning); Light Bob reworked into sneak-then-rush; Regular bayonet jab and Grenadier shove; Blacksmith rivets get more range and accuracy.
- **v0.6.3 (groundwork for online co-op):** game rules split from drawing; fixed 60 Hz simulation with smooth drawing in between, on any screen refresh rate; one seed drives all randomness (replays are exact); very quick key taps no longer get lost; up to 4 players supported underneath. Play is otherwise unchanged.
