# The night

Last Light's night is a 28-minute cycle of dawn, day, dusk and night. At dusk the dark pours out of the Deep, the woods past the line, and lies on the ground everywhere except inside a light. Shades gather at every lantern's edge and wait there. Every value on this page is an estimate for the playtest unless it says measured.

The code lives in `src/night/`. The forest edge runs it at every hour, on the wall clock, so the live world reaches its night whenever its room opened. The scene `night` plays it on the forest edge with a stand-in lantern at the spawn.

## The clock

The clock reads the Landscape's day clock, so the room, every page and a headless run read the same phase at the same tick. The night's plugin sets the clock's day length to the cycle in every scene with a Landscape, and places it on the wall clock, as the list below says. The following table lists the phases in order from the cycle's start:

| Phase | Seconds | What happens                                                                   |
| ----- | ------- | ------------------------------------------------------------------------------ |
| Dawn  | 180     | The dark withdraws from the Pine out to the line.                              |
| Day   | 870     | The land inside the line is lit; past the line the Deep is dark at noon.       |
| Dusk  | 150     | The warning, and the pour: the dark comes in from the line to the Pine.        |
| Night | 480     | The dark lies on the ground except inside each light. The bell's window opens. |

Dawn, day and dusk together last 20 minutes and the night 8, the design page's day and night, about Valheim's 30.

- **The bell's window:** the night's first 120 s, which the clock reads as `isBellOpen`. A home's bell rings at any hour and brings [its own dusk](#the-bells-own-dusk). The window times the world-clock nights alone: the bench's and the Play tools'.
- **The night's number:** the night's entity counts each night as it falls, so a bell says which night it was rung on.
- **Reading it:** `readNightClock(world)` from `src/night/clock.ts` returns the phase, the seconds in and left, and whether the bell's window is open. `createNightClockProps(second)` gives a Landscape the props that run its clock as the cycle, opening at `second`, for a shot or a playtest of one phase.
- **The wall clock:** a Landscape given no clock props opens where the wall clock stands in the cycle, the cycles counted from the Unix epoch, so every room and page agree and a restarted room opens on the hour the world had reached. `keepNightClock` in `src/night/clock.ts` sets it on the first step from `readUnixSeconds`, and moves it back to the wall when the room's Unix clock jumps, as after a suspend.

## The dark

The dark is one function of the clock and the lights: `readLightDistance` in `src/night/dark.ts`, positive in the light. The room's rules read it, and the dark a page draws is a picture of it. Only a lantern's light is light here: a claim's lantern and the lantern every character carries, whose 3 m pool moves with its carrier, as [the lantern's page](lantern.md#the-carried-lantern) says. Any other lamp, such as a campfire or a lamp on a wall, lights the picture and changes nothing in the rules.

- **The line:** 240 m from the Pine on the forest edge, the lantern's own line in `src/lantern/claims.ts`, so a lantern may stand anywhere the day holds. The Pine stands at (60, 90), as [the lantern's page](lantern.md#where-a-lantern-may-stand) says.
- **The pour:** the day's circle round the Pine shrinks from the line to nothing over the dusk, about 5 m a second, and grows back over the dawn.
- **A light:** a lit lantern's circle, 16 m at level 1, growing about 0.6 m a level to 20 m from 8.
- **A bell's column:** a circle of dark 20 m past its lantern's light, inside which the day holds no land at any hour while [the bell's own dusk](#the-bells-own-dusk) lasts, until a few seconds past its night's end. Every light inside it still lights its own circle.

A page draws the world's dark as the engine's light mask with a hard edge: a rim on the lit side, a band of thicker dark and a curtain of dark air on the line. By day the day's circle fills the line, so the mask's dark is the Deep alone, and the page draws it past the line. It keeps a share of the sun that falls depth by depth, as [the Deep's page](deep.md#crossing-the-line) says, with a misty air on the ground, so the line reads from both sides; [the scene page](../scene/forest-edge.md) says how it looks. The Deep's day gives way to the night's dark in the first quarter of the pour. Past the line the moon's share comes in once the sun is down, and at night it rises depth by depth, as the Deep's page says.

A first bell's column draws apart from it, as its own mesh: the mask only adds lit circles, so by day it still lights the ground inside the column, and the pool's rim does not draw there, where the claim's ring of stones marks the light's line. The mask spans every light a lantern inside the line can cast, with a dark border past it. The sky's light follows the day clock, on the sun's and the moon's paths and the day looks that [the forest edge's page](../scene/forest-edge.md#the-hours-through-the-cycle) describes. The mask is a placeholder for the look.

## The shades

No creature waits at a lit lantern's rim by night: a lantern's creatures come only from its bell, as [the siege](#the-siege) says. The shades of the Deep keep their own rules, as [the Deep](deep.md) says.

| Value                                | Number                |
| ------------------------------------ | --------------------- |
| A common's and a thrower's run       | 3.2 m/s               |
| A home night's hunter's run          | 2.5 m/s               |
| A home night's flame-biter's run     | 4.5 m/s               |
| A heavy's                            | 2.4 m/s               |
| A runner's                           | 4.8 m/s               |
| A player's backward walk, to compare | 2.25 m/s              |
| A player's jog and sprint            | 3.75 m/s and 6.25 m/s |

Each kind moves at one speed, `ashenSpeeds` in `src/night/table.ts`, in the dark and in any light alike. A player who jogs gets away from every creature but the runner, and one who only backs away is caught by every one. A sprint outruns them all. The Deep's own creatures run slower, as [the Deep's chase](deep.md#the-deeps-shades) says. The Deep's run at `creatureSpeedShare` of the speeds they were built at, and a guard's patrol and a creature leaving a ward walk at `creatureWalkShare`. A shade walks by the engine's chase in `ChaseMode.Route`, round the trunks, rocks and banks to its target, and comes out of the dark only on floor a route joins to its lantern.

The common shade draws as the Ashen, a burnt keeper on the people rig, built by `scripts/creatures/ashen.py` from its own body, `packages/assets/avatars/ashen-common-body.vrm`, a long burnt coat in the mesh, with its own skin, `ashen-common-skin.webp`. Its skull carries thin dark seams in its char, its eyes burn as small points inside dark sockets, and a split burns at its sternum, a look and no weak spot. Its body's char is a grey-brown, darker toward the split, and its face is lighter than its skull, so the brow and the cheekbones show round the eyes. Its head is the weak spot, at 2x, in a zone that follows the head through each pose the room reads, as `src/weapons/cores.ts` lays it. Every glow on it is held through the hour's exposure, so it burns alike by day and by night.

The common's skin is the generated body's colour map, charred by `scripts/creatures/char.py` from each texel's place on the body at rest:

- The bare skin of the head, the neck, the chest's opening and the hands is ash grey, split into plates by dark cracks, and some cracks burn ember orange up the neck, down the cheeks and over the hands. The face is paler over the brow and the cheekbones, with a dark seam of a mouth and sunk cheeks and sockets, its painted eyes left burning in them.
- The coat is scorched in blotches and crazed, and its hem and cuffs are charred and smoulder in broken stretches.
- Embers smoulder along its outline in drifting patches, brighter and tighter to the edge at range, so a far one reads as burning and not as a coat round a lamp. Its face keeps a faint light of its own, more at range and less in its sockets, so the head reads as a face at 10 m. Both are `ashenPaintedFire`'s `outline` and `face`, on the common alone.

Every Ashen's chest crack but a near common's is a split with light in it, its values in one table, `ashenGlow` in `src/creatures/ashenGlow.ts`. The common draws it beyond 12 m off the camera, and nearer only until its own map has loaded:

- A split runs about 25 cm down the sternum, its side arms rooted apart on it, with two longer forks, up toward the collarbone and down toward the belly. It is widest and hottest at the heart, a molten pool about 2 cm wide with a yellow-orange thread round it, and each branch narrows and cools along its length, orange to ember red at its tips.
- At rest only the split within 11 cm of the heart burns. The notice's flash and the wind-up spread the light over the whole crack, its long forks and up the neck's vein, so the spread is an event. A line that does not burn keeps no charred rim, so no dark band runs down the body.
- The char beside the burning split glows deep red in drifting patches, widest at the heart.
- Its light lands on what faces it near by, the coat's edges beside it, the chin and the brow, as a point light at the heart would, and on the palms. The chest's own face turns edge-on to it, so the torso keeps its char.
- One instanced draw lifts a round orange glow off the chest, about one and a half times the burning split, depth-tested, so it shows no Ashen the body does not. It sheds no sparks.
- From 6 m to 10 m off the camera the glow fades out and the look turns to the torso's glow: the whole crack burns and its spill washes the torso, so a far Ashen is found by its lit chest and never read as a carried lantern.
- The same draw carries the eyes at any distance they face the camera, an 18 mm warm point each, carried from its socket on the head's bones and never brighter than the split's core. Each stands set back in its socket, the file's `eyeSockets`, so the brow cuts it as the head bows. The body darkens the socket and throws a small warm ring inside it. The eyes burn at three quarters of their light at rest, so the face reads at 3 m, and full from the notice's heat. The runner, the thrower and the heavy keep 9 mm eyes at a third of their light at rest.
- It breathes, about a third of its light over 2.5 s, and heat pulses out from the heart along each branch every 1.6 s, the tips swinging by about two fifths of their light and the heart by a tenth, with a faster flicker over it. Each creature keeps its own beat, from its seed and the shared clock, so nothing is sent.
- Its head's glows, the tell's cue, stay under the night's lowest bloom threshold, so Low shows what High shows. The chest's heart, a look, passes it at the breath's peak.

The common draws its chest from a map of its own, `ashen-common-crack.png`, in place of the split. `scripts/creatures/crack.py` grows it as a jagged fissure, a trunk from the throat to the belly with seven uneven branches, and keeps it on the chest's skin, off the coat's lapels. The shader stands the map on the chest by each fragment's rest position, so it bends with the body. At rest the fissure burns out from the heart over about half its network, hottest at the sternum. The notice opens it wider and burns it to its tips, with the char of its lip glowing beside it. Its hands and eye sockets glow from the skin's paint. Its levels are `ashenPaintedFire` in `src/creatures/ashenGlow.ts`. From 6 m to 12 m its spill washes the torso at about a third of the split's wash, `far` there, so the seam carries the range.

From 12 m to 22 m off the camera the common hands its chest back to the split and the whole torso wash, since the map's averaged glow read as a carried lamp at 25 m. A far common looks as the other kinds do, and a common whose map has not loaded keeps the split. Its eyes burn twice as bright and stand 5 cm toward the camera where they hold their pixel floor, so the brow does not cut them. From the same distance they stand apart on the face, up to 2.4 times their spacing, which keeps them inside the face, and less as the head turns from the view. So their middles keep up to 5 pixels between them, and they burn in `eyeFar`, hotter than the chest's orange, so they read as two eyes over its glow. Past 20 m a head is about five pixels wide and the pair blurs into one mark, so their brighter light eases back from 18 m to 30 m and the mark stays dim rather than a lamp.

The common's coat hangs from its hem in 13 torn strips, with a tear between each two that runs 12 cm to 30 cm up. Each creature's strips hang its own way: turned, uneven in width, some blunt and some pointed, and one in four torn well short. Before simplifying the mesh, `ashen.py` traces both legs up from the boots and marks the coat in the vertex colour's green on both detail levels. The shader cuts only the marked cloth, using each fragment's rest position and `hem` in `ashenPaintedFire`. Both shins stay whole under the tears. The torn ends smoulder in drifting stretches, hottest at the strips' ends and cooling up each tear, about three times as bright and 1.7 times as wide by 10 m out, and dim up close, where a lantern already lights the coat, `hemEmbers`. So a row of commons at the edge of a lantern's light reads as ragged burning figures and not as dark posts. A flame-biter has the same torn, smouldering hem.

The Ashen plays the animation pack's zombie run at every speed over 1.5 m/s, `stalkFrom` in `src/weapons/ashenModel.ts`, at its rate against the speed its planted feet sweep, the file's `gaitSpeeds`. That rate is about 1.03 at its 3.2 m/s run and 0.81 at a home night's 2.5 m/s, `nightCommonSpeed`. Every kind plays its moving clip at 0.8 to 1.25 of its pace at its speed, which `test/creatures/ashenKinds.test.ts` holds, so a kind's speed and its clip are chosen together. The flame-biter runs the common's stalk at 1.45 of its pace at its 4.5 m/s, `flameBiterSpeed` in `src/night/table.ts`, a hurried run at the lantern the play check judges. Its throw releases on the 0.5 s wind-up.

The thrower, the heavy and the runner draw as Ashen on the common's rig, `ashen.py --kind thrower`, `--kind heavy` and `--kind runner`, each read from its shape. The heavy has a body and a skin of its own, as the common does. The thrower and the runner are built on the first common body, `ashen-common.vrm`, and share its skin, `ashen-skin.webp`. `--preview <png> --poses <clip>:<frame>,...` renders a kind's stills beside the build, as the script's head says:

- **The thrower** is the common's body drawn in and stooped lower, its head 0.2 m under the common's, with a sack at its left hip. Its throw cocks the arm over 0.3 s and holds it, aimed, while the brand charges, then releases at 1.2 s. It runs the common's zombie run, at about 0.91 of its pace at its size, its brand held up over its head.
- **The heavy** is a body of its own, `packages/assets/avatars/ashen-heavy-body.vrm`, a figure of burnt logs with the logs in the mesh, drawn 1.45 times the common's size to 2.6 m. It walks under 1.85 m/s and runs the zombie run at its 2.4 m/s, each with its steps fitted to its size by the keeper's fit tool, `scripts/creatures/fit-specs.json`, so its run plays at about 0.86 of its pace. A watch fort's guardian is the heavy drawn 1.6 times larger, its clips' speeds scaled with it, as [the guardians](landmarks.md#the-guardians) say. Its blow lifts both fists over its 1.2 s wind-up and sweeps them across its front, on a player and on the ward alike.
- **The runner** is the common's body drawn in and leaning into its jog from the hips, which it plays at every run, at about 0.96 of its pace at 4.8 m/s, its head up to look ahead, with no hung head. Its split burns bright green and it trails sparks, so a player can pick it out of a pack even beside a flame-biter. [The runner](#the-runner) says how it reads.

The common Ashen, the thrower and the runner wear their models, and the engine judges each on its model's fitted shapes, posed from the room's records of its clips. The head, the weak spot at 2x, rides the `Head` bone, and every other shape is the body at 1x, as `src/weapons/ashenModel.ts`, `src/weapons/throwerModel.ts` and `src/weapons/runnerModel.ts` register them. The runner is a common to the night's rules, so its herd tells it apart by the model it wears, `ashen-runner`. The thrower stands at its draw scale, 1.13, on its transform, which its shapes follow. The heavy's head is its weak spot at 2x, in a zone the room sets each step from its pose and each moment of its blow, fitted to its clips, as `src/weapons/cores.ts`'s `heavyHeads` lay them.

The watcher's kind, model, and hit zones remain in the code. Nothing spawns it.

Each creature's capsule is the body a shot and its own walk meet, the same at every quality level. The common's radius stays the navmesh's 0.35 m walker, so the bulk of a night walks the same gaps:

| Creature | Height | Radius |
| -------- | ------ | ------ |
| Common   | 1.75 m | 0.35 m |
| Thrower  | 1.98 m | 0.4 m  |
| Heavy    | 2.6 m  | 1.12 m |

A shot meets each kind as follows:

- **The common, the thrower and the runner:** their model's fitted shapes, as above.
- **The heavy:** the head alone, in its pose's zone, as above; the capsule holds the rest.
- **The warden:** its skull, and its antlers, forearms and hands where they stand outside its capsule, over each gait's stride or frame by frame through its blow, flinches, notice and kneel, as [the warden](landmarks.md#the-warden) says.

The zone a shot meets first names the hit, and the head takes it for twice the damage, as [the weapons page](weapons.md) says.

## The siege

A lantern's bell calls the night to that lantern alone. The siege's code lives in `src/night/siege.ts`, its table in `src/night/table.ts` and the players' orders in `src/night/orders.ts`.

### The home night

A home's bell calls the night into the home's column: the creatures come for the players and the lantern, and the defenders fight them inside the column. For the shared plaza fight, see [the Pine's siege](pine.md).

#### The arena

The column's wall stands `arenaPastRim`, 20 m, past the lantern's light, `src/night/arena.ts`. From the bell to the night's end, a defender who walks into the wall from inside, within 3 m of it, is held at it, at the coming line before the wall rises, so nobody leaves their own night by running from the bell. From the bell, a player off the night's list is held outside it, and one inside the wall as it rings is stood outside at once. While the wall rises, nobody stands within 2 m of its line, `arenaRiseClear`, so it never rises through a player: a defender is held 2 m inside it, and a player off the list 2 m outside it.

The hold takes the part of the move that crosses the wall out of the move itself. `steerArena` runs before the characters' move: where a character's next step would cross the wall, it pushes the character for that one step with the step's part along the wall kept and the part across it ending on the wall. So a player pressed into the wall slides along it, with no placement and no pull back. The hold and the list stand on entities every page holds, so a page predicts the hold as the room makes it. An ask to join from up to 3 m past a rung night's wall, where the hold stands a player off its list, is refused `not-now`.

Where two keep-outs meet, the push trims the step against each wall in turn, up to three passes, and a step that still crosses one stands still. The push is the characters' own move, so it meets every solid as a walk does.

A character found on the wrong side of the wall after the move, such as one a blow knocked across it, is placed back by `holdArena`, the one teleport left:

- **A defender** goes to the nearest point inside a night they defend and 2 m clear of the line of each one that rises: on a wall, or where two walls cross.
- **Anyone else** goes to the nearest point clear of every arena that holds them, outside each that keeps them out and 2 m clear of each rising line: on a wall, or where two walls cross. So a stranger between two overlapping nights goes out once, never from one into the other.
- **The landing** is dry ground with no solid where the character would stand, a capsule's test lifted 0.3 m over the ground. The character lands on the ground's height there, never at the height of the surface it left.
- **The search:** `listLandings` in `src/night/landing.ts` tries the nearest point on each of the 8 lines nearest the character that bound it, and where two of them cross, at most 8 points. Then it tries up to 32 points of a 0.5 m lattice within 3 m of those. Last it tries one slice of that lattice over the whole legal area, at most 64 points: a defender's nights, or 8 m past each wall that holds a stranger. Each tick takes the next slice, so every point is tried within about 19 s round a level-1 home at the room's 20 ticks a second, while the walker's areas hold. The slices' side is set so each holds at most 64 points, so each slice is tried whole, and several large nights take a longer period. Only a region of more than 64 areas, which no arena layout makes, pages through a slice 64 points at a time. The budget is each character's each tick. A character with no clear spot stays where it stands.

A defender's step is held inside their home arena alone: of the nights they defend, the arena whose wall they stand least far past, within 3 m, or the one they stand deepest inside. A defender on two lists is held in the nearer night, never in both, and never held out of a neighbour's arena that overlaps their home's. While another night they defend rises, its line holds their step 2 m clear on the side they stand, as the placement holds them. Where no point is legal in every night they defend, as between two rising walls too close to clear both, a defender lands inside their home alone.

A defender more than 3 m past the wall, such as one a respawn stood at home, is out of the night: the downs leave them out, and they may give up, `isInArenaHold` in `src/night/siege.ts`. Every page draws the wall as the column's smoke from its rise until the night's end draws it back, on a bell's own dusk and on the world's night alike, as [the bell's own dusk](#the-bells-own-dusk) says.

#### The waves

A home night's wave comes as a stream, so a player meets a few creatures at a time and more as they fall. The stream's rules are in `src/night/stream.ts` and its numbers in `src/night/table.ts`:

- **The call:** the night's strip reads "Wave 1 in 0:09" before the first wave, with "Protect your lantern" under it, `NightLead` in `src/hud/NightStrip.tsx`, and "Wave 2 next" over the cleared row's count before each after it. That line keeps away through [the first night's card](#the-card-before-the-first-night)'s lead. A creature's call sounds from its side's mouth at the wall as its side's first creature comes out, a flame threat that opens a side included. No horn sounds. Over the 5 s before it opens, the wall glows at each lane: the glow rises over 3 s, `laneWarnSeconds`, and holds whole for the last 2 s, `laneGlowLeadSeconds`. A dusk bell's lead runs to the world's nightfall where that is later, so the strip's count meets the wave. The room sends every page each side it opens, `SideOpenedEvent` on the siege, with its first creature's lane mouth, so two sides opened on one tick call twice and a page that skipped frames still calls each. A page that joins after a side's first creature came out hears no call for that side.
- **The wave cleared:** between two waves the HUD says "Wave 2 cleared" in large letters under the strip, and "Next wave in 8", `WaveCleared` in `src/hud/NightStrip.tsx`.
- **The opening:** a wave opens with 2 creatures at once at every party size, then one more each 4 s for a solo, `stream`. The night to level 2 spaces them twice as far, one each 8 s, its row's `releaseScale`. A group's first night, its rise to level 2, is eased further: its first wave opens with 1 creature, and each of that wave's releases comes 12 s after the last, `firstNightRow` in `src/night/table.ts`. Its later waves keep the row's counts and its 8 s. A repeat of level 2 fights the row as it stands. A party's pace is 4 s over S(n) = 1 + 0.75 (n - 1), so four come every 1.23 s and eight every 0.64 s, `readStreamPace`.
- **The sides:** a side's creatures come in runs of 3, then 2 and 3 in turn, the opening's 2 among the first run, `readStreamSide`. On one lane a side is a quarter turn round the post, and on more it is half the way to the next lane, each wave turning the other way. A creature's call sounds from each new side as its first creature comes out.
- **The flame threats:** a wave's flame-biters, runners, casters and heavies come from the side after the newest hunter's, `readReleaseSide`, so a wave opens its sides in turn. The first comes once 0.6 of the wave's hunters are out, `stream.threatFrom`, and the others are spaced through the hunters still to come, `isThreatDue`. A due threat takes a heavy first, then a caster, a flame-biter and a runner, `pickThreat` in `src/night/siege.ts`. While any is still to come, the hunters leave one place of the cap free for it, so a due threat never waits on a kill. A runner comes out within 4 m of the wall where it can, `runnerSpawnDepth`, so it runs the arena's whole width. Where light or ground leaves that band no point, it comes out farther in, down to where a hunter can, `readHomeSpawnBands`.
- **The gap after a flame-biter:** the flame threat after a flame-biter waits at least 14 s after it, `stream.threatGapSeconds`, divided by S(n) as the cadence is, `isGapAfter`. Two casters keep their pair, and runners after runners their pace. On the night to level 3 this puts the runner 14 s after the flame-biter in place of 8. On the bench's half-second trace, the practiced bot's flame-biter shows a median 6.5 s from its first row to its last, 11.5 s at the 75th percentile. So it is mostly gone before the runner's first row.
- **Alive at once:** the stream holds at the cap, and the creature it held comes out as soon as one falls. The cap counts heads, a heavy as one: 8, 14, 20 and 26 for one to four defenders, then 32, 36, 40 and 44 to eight, `homeAlive` and `readHomeAliveCap`. The nights to levels 2, 3 and 4 keep fewer, a solo at most 3, then 5 and 5, `readNightAliveCap`. The night's knob `soloAlive` tries a solo's cap from 8 to 10, and `isAliveCut` off keeps every night at the cap by heads.
- **The clock:** a creature the room's births held keeps the stream's clock however late it came, and one the cap held comes out the moment a place frees, the next one a pace after it, as [the opening](#the-waves) sets the pace, `readNextRelease`. The record notes the cap's hold, `isCapHeld`.
- **The births:** the room brings out at most 2 creatures a tick over every night, `spawnsPerStep`, so homes streaming on their own clocks never meet on one step. A birth past that comes out on a later tick and is never dropped.
- **The gap:** the next wave opens 10 s after a wave's last creature falls, `homeGapSeconds`, and each wave comes down a new lane bearing.
- **Held:** the night is held 5 s after its last wave's last creature falls, `heldSettleSeconds`, and no wave is called in that time. A settle a slowed room stretches runs to its end, the tank's clock paused, as [the lantern's tank](lantern.md#the-tank) says.
- **The spawn:** a wave's creatures come out at the wall and inward to 9 m past the light, down their lanes. If samples are blocked, the next try continues inward on those bearings. One lane on the night to level 2 and two from the night to level 3, with one more for every two defenders past two, up to four, `readHomeLanes`.
- **The last one:** once a wave's last creature has been the one alive with none to come for 5 s, `lastCreatureMarkSeconds`, its defenders' strips mark it, `isLastMarked` in `src/hud/NightStrip.tsx`. Nothing moves it. The siege's record keeps the moment, `lastAtSeconds`, the creature, `last`, and where it stands, `lastX`, `lastY` and `lastZ`, so a page too far to hold it still marks it, and a page marks no other. It also keeps the wave's creatures standing, `alive`, and the stream's next release, `releaseAtSeconds`, replicated and never saved. A killed body still falling is not counted as standing. The strip's count of creatures left reads `alive`, so one past a page's interest still counts.
- **The bell's lead:** before the first wave, a creature already out waits at the rim and strikes nobody in the light, as on the ward night.
- **The wave's time limit:** each wave gets a generous limit on the game's clock as it opens, `readWaveLimitSeconds` in `src/night/stream.ts`. It stays hidden for the longer of 240 s and the wave's planned stream plus 120 s, then the night's strip counts the last 2 minutes down, red under 30 s, `waveLimit`. Half a second past 0:00 the night is lost unless the wave's last creature is down, a body still falling counted as down. The half second lets a hit on the last tick, or a shot still in flight, clear the wave. The lost night's card reads "Time ran out in wave 2 of 4". No limit runs between waves. The knob `isWaveLimit` off lets a wave run until it is cleared, as a bench room does unless `BENCH_WAVE_LIMIT=1`.
- **No dawn:** no dawn ends a home night, and its own column holds at its night's middle while it runs. A night still running 40 minutes after its bell ends interrupted, `nightBackstopSeconds`, a backstop for a room that stalls.
- **The tank:** the bell stops its lantern's tank clock, `pauseFuelClock`, until the night's end, so no lantern runs dry during a night, as [the lantern's tank](lantern.md#the-tank) says with the caps on the time it credits.
- **The pace:** each kind keeps its one speed everywhere, as [the shades](#the-shades) says. The night knobs' `commonSpeed` sets a common's own for a bench case, and none sets it in play.

#### The creatures at home

- **The hunter:** a common comes for the nearest defender it can reach, anywhere in the arena and inside the light, and bites there. On its player it hunts on [the commons' beat](#the-commons-beat), as a common does by day: it waits on a place round the player, takes its turn, brakes in to its plant and may feint. It never drains at the rim.
- **The hunter's give-up:** where for 4 s it neither comes 0.5 m nearer its player, nor moves 1.5 m itself along a route that reaches the player, nor waits on its place, it turns on the lantern. A player off the floor or on floor no route joins, as below a ledge or on a building, is read from the navmesh's islands. For 6 s it strikes the lantern, 1% of the full flame every 2.8 s, a common's blow, `hunterLanternBlow`. A player who outruns it keeps it on the chase. Deep creatures that stall return to their dens. See [giving up in the Deep](deep.md#the-deeps-shades).
- **The flame-biter:** a common marked `isFlameBiter` on its `SiegeShadeTrait`, with the common's health and model, running at 4.5 m/s, and green skin, coat and fire, as [the colours](#the-tell-and-the-notice) say. It runs past every player to the lantern and stops within 2 m of the post, its 1.4 m reach and 0.6 m of slack. There it bites the flame for 1 point every 1.7 s, each bite after the common's 1 s wind-up, until it is killed, `flameBiter` in `src/night/table.ts`. The point is fixed for every roster. It never turns on a player, and a flinch holds its next bite. Its bite plays the common's blow clip as a bite on a player does, standing through the wind-up, coiling over its last 0.4 s and striking after it, `readShadeClipSeconds` in `src/night/siegeBlowClips.ts`. Its next wind-up starts 0.7 s after a bite, so its strike plays on to its end into that wind-up's quiet start, after a bite in the same run at the post, `wardRunAtSeconds` on `SiegeShadeTrait`. It shows no red, since it winds up at no player.
- **The runner:** a common marked `isRunner` on its `SiegeShadeTrait`, at 4.8 m/s, over the keeper's jog and under the sprint, and two-thirds of the common's health, 20 on the first nights: two body shots or one to the head of the start revolver. It runs straight to the lantern and plants within 2 m of the post, its 1.4 m reach and its chase's 0.6 m slack, `runnerPlantSlack` in `src/night/siege.ts`. It stands there for its 1.5 s fuse, and the night's other creatures give way to it, then it bursts for 33 points of the flame, a third of a solo's and the same for every roster, `runner` in `src/night/table.ts`. A kill in its fuse bursts for nothing, and it never turns on a player. Its look is under [the runner](#the-runner).
    - **Planting.** A runner starts its fuse when its body clears every planted runner and anchors where it stands. An arriving runner waits for space while the crowd parts it from those anchors. See [who gives way in a crowd](https://wiki.spawnite.com/engine/behaviours/chase/#who-gives-way-in-a-crowd).
    - **A shove.** If a shove pushes two planted runners together, a stationary runner keeps its anchor. If both moved, the older fuse keeps the anchor. The other runner waits for a clear spot before starting a fresh fuse. An overlapping anchor due to burst on the shove's step waits one step for the crowd to separate the runners. A burst also waits if its spot overlaps the origin of a ring still showing. Another runner can use the same spot once the ring clears.
- **The thrower:** it hunts the defenders anywhere in the arena and throws its brand at one in range and sight, as on the ward night, and never drains the flame. With no defender to hunt, it waits 10 m past the rim, `tendWardThrower` in `src/night/siege.ts`.
- **The heavy:** it walks to the rim and strikes the flame, as on the ward night. It turns on a defender within 6 m wherever the defender stands, the light included.

#### The embers at home

Every kill's embers lie where the body fell, within 0.45 m of it. A defender who walks over one heals the flame 3% of the full flame at once, up to the full, `emberHealShare`. It adds nothing to the pot, which is authored, as [the pot](#the-pot) says. When a wave ends, every ember still lying flies to the lantern and heals it the same 3% each. Nothing is carried and nothing banks.

#### The downs

A defender who goes down on a home night lies in the arena until a teammate's touch or the wave's end gets them up, `src/night/downs.ts`. After the last wave they lie through its 5 s settle, and the night's end gets them up. While the night is fought, Give up is refused `in-night` and the bleed-out never stands them at home. Solo, a defender gets up by themselves once a night, 5 s after going down, at half health, `soloGetUp`. The night is lost when every defender the arena holds is down at once and no solo get-up is still to come. The downed screen says which of these applies.

Solo, the wait for the get-up costs the flame 2% of its base each 1.8 s, so two pulses in the 5 s, 4% of the base flame in all. The base is the flame before the boost's step, so a boosted night pays the same points. The drain stops on the step the defender stands, and a flame it puts out loses the night to the flame. A wave's end stands the solo up and keeps the get-up, and the settle after the last wave drains nothing. A group's downs drain nothing. The drain is the down's whole cost: while the solo lies for the get-up, the hunters hold round the body and strike nothing, the lantern included, `tendHunter` in `src/night/siege.ts`. The flame-biters, runners and heavies keep their own blows on the flame.

After the solo get-up, no hit lands on the defender's health through the get-up's 1.83 s clip, which takes no move, and for 1.5 s of control past it, 3.33 s in all, `src/night/grace.ts`. A round leaving their gun ends it at once, while a dry fire, a reload, aiming or moving does not. A shot the room holds for a tick ahead is taken before that tick's step, so a blow in that tick lands and every blow before it meets the grace. A shot that arrives late is taken as it arrives, and ends the grace there. The grace keeps only health: the creatures keep the defender as their target, and the lantern takes its blows as ever. A teammate's touch and a wave's end give none.

The night's end, held, lost or ended unfinished, gets every defender still down in the arena up at the get-up's half health. The room tries 2 m from the lantern's post on the side they lay, then the clear ground nearest it that the tick's search finds. With none, they get up where they lay. So nobody waits out a knockout after the night.

The light does not heal a player in a rung night. From the first wave's count to the night's end, no player inside the column heals from the lantern's light or any other, so a defender's health comes back from [the heals](deep.md#the-heals) and the get-up alone, `healInLight` in `src/deep/healing.ts`. The room's knob `lightHeal` in `src/night/table.ts` gives the bench the two other forms: the heal in the count and the gaps alone, and the heal as by day.

#### The card before the first night

A player's first night, the night to level 2, opens with a card over the dark's arrival, drawn by `NightCard` in `src/hud/NightCard.tsx`. It names the night "The Long Night", the one name every line reads from `src/night/name.ts`. Four lines come in, each once the one before it has had time to be read. They say that the dark and the Ashen have come, that the Ashen want the lantern's flame and the player shoots them, that their embers feed the flame, and that the lantern reaches level 2 if the flame burns until the night lifts. The card goes out at 19.2 s, and the first wave opens at 19.5 s, `nightCardBeats` in `src/night/nightCard.ts`. From the bell to the first wave, the lead's line and the lessons' line keep away, while the strip counts down to the wave. A helper at another group's home reads "this home" and "its lantern", and a night that raises no lantern of the player's, such as a replay, ends its last line at "until the night lifts". The words live in `src/hud/nightCardState.ts`.

Every listed player who has not seen it meets it together, on the night's own clock. The room holds the first wave for it while one of them has not, and marks it seen on each listed player as the wave opens. A player who saw it, in any world, meets the lead's own line, and a lost first night's retry keeps the bell's 9 s once everyone listed saw it. No key skips it. While it shows, the lessons' line waits. Its mark rides in the player's lessons record.

#### The lessons

One line at a time says what the player needs the first time its moment comes, in the top's news row, [one line at a time](../ui/style.md#the-top-of-the-screen). Each line says what to do first, with its keys drawn in it, and at most one short reason after. A line the player could not act on at its moment is no lesson. It draws on no plate, held by a dark halo so it reads on night sky and bright leaves alike, `.ll-lesson` in `src/styles.css`. It shows for 2 s and half a second more for each of its words, from 6 s to 12 s, `lessonPace` in `src/hud/LessonLine.tsx`. The flame-biter's warning takes the row's turn for at least 8.5 s and draws larger and lower on screen, as below. Each shows once for a player, in every world. A page closed before the room has a line's mark shows that line once more:

| Lesson                  | Its words                                                                                                                            | Its moment                                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Walk                    | "Walk with WASD. Hold Shift to sprint."                                                                                              | Before the player's group has a home lantern, outside the player's own night                                                                                                                                     |
| Aim and shoot           | "Hold RMB to aim, LMB to shoot.", led by the key of the hotbar's first gun while a tool is in hand, or a tap on it on a touch screen | The player's own night's lead and its waves                                                                                                                                                                      |
| A hunter's tell         | "Sidestep when a hunter glows."                                                                                                      | The first wind-up within 4 m                                                                                                                                                                                     |
| Runners                 | "Shoot runners before they reach the lantern."                                                                                       | The first the player meets on their own night                                                                                                                                                                    |
| Throwers                | "Dodge the fire, then shoot the thrower."                                                                                            | The first the player meets on their own night                                                                                                                                                                    |
| Heavies                 | "Keep your distance from the heavy."                                                                                                 | The first the player meets on their own night                                                                                                                                                                    |
| Flame-biters            | "Shoot the biter in the green coat before it reaches the lantern."                                                                   | Up to 4 s before the first scheduled flame-biter spawns, or as soon as one stands where its release could not be forecast                                                                                        |
| Embers                  | "Walk over embers to restore the lantern's flame."                                                                                   | The first ember a kill drops on the player's own night                                                                                                                                                           |
| The combat mark         | What it opens and bars                                                                                                               | The player's first mark, as [the PvP page](pvp.md#the-combat-mark) says                                                                                                                                          |
| A lantern's light heals | "Stand in a lantern's light to heal."                                                                                                | Hurt by day outside every light, within 30 m of a lit lantern's light. It ends once the player heals or steps in                                                                                                 |
| The quick key heals     | "Press Q to heal"                                                                                                                    | Hurt with a heal in the bag and none in hand                                                                                                                                                                     |
| Crouch                  | "Hold C to crouch for better aim."                                                                                                   | A gun in hand within 60 m of a guarded site, with no own night                                                                                                                                                   |
| The Deep                | What the Deep is, and how a camp is cleared                                                                                          | The first crossing into the Deep, on [its title](deep.md#on-the-page)                                                                                                                                            |
| Other rounds            | "Hold R to load your charcoal rounds.", named for the kind in the bag                                                                | Charcoal or heart-charcoal rounds for the gun in hand in the bag                                                                                                                                                 |
| The bank                | "Open your bag Tab and press Bank all. Banked embers are safe if you're knocked out."                                                | Embers carried in a light that banks, by day, by a player who has banked none of their own. A night's pay into the purse is no deposit. It ends once the embers are banked, spent or the player leaves the light |
| The take-down           | "Press Y, then LMB a piece to take it down. You get its cost back."                                                                  | The first wall of the player's home, a friend's included, by day                                                                                                                                                 |
| The home returns        | "Your home returns at dawn. Chests keep everything."                                                                                 | The first bell of the player's home with walls                                                                                                                                                                   |
| Iron, heart-charcoal    | What the kiln opens                                                                                                                  | In a light at level 4 and 7, where each opens                                                                                                                                                                    |

The quick key's line, "Press Q to heal", stands over the quick item's card in place of this line, on a touch screen on this line, as [quick use](deep.md#quick-use) says, and ends early once the player takes a heal in hand or stands whole.

A moment that comes under another line waits for it, and how long depends on the line:

- **A prompt to act,** such as the tell, lapses with its moment and is told at its next, since a line read late asks for what has passed.
- **An introduction,** a kind's line or the mark's, says a fact that holds whenever it is read, so it waits from its moment until it shows, however long the line ahead or a window holds it. A creature met on the player's night queues its kind's line. The first ember also waits until its line can show. Both can show after the night if a result card held them.
- **The flame-biter's warning,** "Shoot the biter in the green coat before it reaches the lantern.", comes up to 4 s ahead, `biterWarnLeadSeconds` in `src/hud/lessonMoments.ts`. It projects stream releases on the replicated siege clock (`isBiterDueWithin` in `src/night/stream.ts`). Incomplete interest, a full alive cap, or a later spawn retry can shift that estimate, and encountering a held flame-biter still warns if the player has not been taught yet. It stays on screen for at least 8.5 s, as [the lessons](#the-lessons) say, as larger text lower on screen (`.ll-biter-line` in `src/styles.css`).
- **The flame-biter's warning** breaks into the line on screen, since the first flame-biter reaches the lantern within seconds. The line it broke into shows again after it, for the time it had left, however long a window holds the warning. The warning goes once no biter is coming in the wave or standing on the night, on screen, held or waiting, so a window that held it never shows it late.
- **The next line,** each time the line is free, is the flame-biter's warning where it waits. Next comes the first ember's line, which falls with the first kill. A runner's warning met before it still goes first, since the ember can be the runner's. Otherwise it is the first prompt waiting, else the first introduction. A line on screen keeps its time unless the flame-biter's warning breaks into it.
- **A lesson the player's record holds** leaves the queue, though its moment was met before the record came.

No line shows under an open window, the menu or a result card, or behind the knockout screen, and one cut short by a window runs the rest of its time after.

A kind the game adds to its shade kinds fails the game's typecheck until its role is chosen in `src/hud/lessonMoments.ts`, a hunter, a count of the table, or neither. A column the table's rows gain fails it too, until the column has a line as a count of creatures, which is then an introduction, or is named in that file as counting none, as `releaseScale` is.

`src/hud/lessonMoments.ts` reads the moments, `src/hud/LessonLine.tsx` the words and the line. As a line starts, the page sends `lessons.see`, again every 5 s while the link loses it, and the room keeps the mark in `LessonsSeenTrait` on the player, which that player's page alone reads. `lessonsSave` keeps the marks in the player's own record, in every world. A record saved before it holds none, so a returning player meets each line once, at its next moment.

#### The first night and the loss

[The lessons](#the-lessons) teach the first night's lines, and any later own night teaches those a player has not met.

A lost night's card names what ended it and its wave, "The flame went out in wave 3 of 4" or every defender down, `readCause` in `src/hud/resultCard.ts`. It never names the last blow. Under it one fix names the kind that took [the largest share of the flame](#the-bites), in the game's words, such as "Runners reached it 3 times. Shoot them first." A runner's burst is the cause only where the burst alone took what flame was left. A home whose lantern went with flame left names no cause and no fix. A loss to the downs names the downs' fix, "Stay near each other, so one can revive another." A solo loses to the downs only after its one get-up. Its card reads "You went down again after getting up", and its fix reads "Back away from the crowd before it reaches you."

A lost night's plate has one action, Continue on Space. A fixture's loss names it "Fixture lantern". At its post, the plate shows the bound Interact key on keyboard or Lantern on touch to open [the lantern's window](#the-window) after Continue. The next Start is in that window. After a lost night to level 4 or higher the card names the rest's clock, "Bell rests 4:59", and the home's strip keeps it, from anywhere, once the card goes.

`State: ready for night N` in the Play tools stands a home ready for each home night, as [the playtest page](playtest.md) says.

### The Pine's siege

[The Pine's mechanics](pine.md) describe the bell, the three stages, the Warden and the boundaries of the fight. The plaza light marks the ember bank. Defenders and creatures can fight inside it.

#### The ward's edge

- **The edge:** from the bell to the night's end, a crisp line of the lantern's amber lies on the ground along the rim, spilling inward, with a low haze of the same light over it that clears the grass tips, `WardRim.tsx`. It breathes slowly and dims round any body's feet, so a creature or a player on the rim stands dark over it. It lies on the terrain's own height, so a rock or a log on the rim hides it rather than lifting it.
- **The cost:** one instanced draw for the edges of every ward in view, with no light slot and no ray. The edge is drawn, never lit, and holds its colour through the hour's exposure, so every quality level shows the same. The look is a play check, not yet judged.

#### The embers and the flare

The Pine's defenders bank embers to restore the flame. For a home fight, see [the embers at home](#the-embers-at-home). The room reads the Pine's settings from `NightKnobs` in `src/night/knobs.ts`.

- **Creature drops.** A Pine common drops one ember, a thrower drops two and a heavy drops three. Each ember arcs toward reachable ground 4 to 8 m past the light's rim, along the bearing from the Pine to the body. The Warden's tree strike scatters its embers near the trunk. See `src/night/embers.ts` for the landing search.
- **Lifetime.** Pine embers stay for 45 seconds after landing. They flash by brightness for the last 10 seconds. `EmberDropTrait` stores the time each ember lands, starts flashing and goes out.
- **The run.** A defender in [the Pine's fight](pine.md) walks within 1.5 m of a drop to pick it up. A player can carry 3 embers from one fight. Leaving the room loses them. A knockout drops them with a fresh 45 s.
- **The bank.** The light around the Pine's trunk banks its embers. Each restores 8 flame up to full.
- **The flare:** two a night, thrown from [quick use](deep.md#quick-use) by a player on the night's list, a helper included, in its home's light. It flinches each of the night's creatures within 6 m of the rim for 3 s.
- **A death in the fight:** a player who bleeds out or gives up in the Pine's fight stands at the Pine 10 s later, at 50 health, and neither a touch nor a second Give up changes those 10 s, as [the Pine's page](pine.md#a-death-at-the-pine) says, `src/deep/wardDeath.ts`. The knocked-out panel says so and hides Give up. A revive clears the mark. A home night's downs are [the downs](#the-downs)'.

A page draws every ember in two instanced draws, `EmberDrops.tsx`: a dark coal in a hot halo that faces the camera for a lying drop, and three soft glows at the hip, with no coal, for a pocket. It draws the drops lying, each arc from a kill, the pockets at each carrier's pack and each bank's flight into the lantern. Every pocket shows to every player. Both glows hold through the frame's exposure as the Deep's coal does, and light nothing. Four sounds play from `src/night/emberSounds.ts`: a landing, a pickup, a bank and a drop going out. The night's strip shows the embers the local player carries.

The top's night row shows the local player's own lantern's night, or any where the player's group runs none, and names it by what a player meets, never by the word siege. While a night the player holds is fought, their group's or one they help defend, the row holds the night's strip in the bar's place, whose time and level hide until it ends. A neighbour's night shown to a bystander stands under the bar instead, `NightStrip` in `src/hud/NightStrip.tsx`. [The look's page](../ui/style.md#the-nights-strip) draws it.

In a wave it reads the seal and the lantern's bar first, then "Wave 2 / 4" and the creatures left, never fewer than 1 while the wave stands. Between two it reads "Wave 3 next", and the news row shows the wave cleared with the seconds to the next, and "The last wave is down" in the settle after the last. At the last kill, the victory bell sounds and "Night defended" stands over live play for the players on the night's list. The plate opens when the 5 s settle ends and the dark starts to draw back. The flares, the defenders and who may join stay off it.

- **The bar** pulses once at each bite for the night's own players and turns red under a third of the flame, with the creatures left. Red is the lantern's alone on the strip.
- **The marks,** for the night's defenders alone: each runner in the wave carries a green diamond over it, and the wave's last creature a red one, each pinned to the screen's edge with its distance while off it, `CreatureMarks` on the engine's `WorldMarker`. On every night until the flame-biter's line has shown, and through the rest of the night it shows, each flame-biter carries the runner's green diamond too, `readMarksBiters`. Where a flame-biter stands last, its diamond turns red, as any last creature's does. A later night, a retry of a lost night on which the line showed and a returning player's night leave flame-biters to their green. A play check's start over, which clears the lessons taught, marks them again from the next night, `readAfterRecord` in `src/hud/biterNight.ts`.
- **During a wave** a defender's chat key steps back to 40%.
- **By day** the top bar shows the seal and "Level 4" from anywhere, and at home the bell's state on its right, as [the lantern's bell](lantern.md#start-the-night) says.

Once a night ends, each of its defenders gets one card, a player on its list or, for the Pine, in its dark, and a bystander gets none. The card stands in the engine's `Modal` over the blurred screen until the player presses Space, `ResultCard` in `src/hud/DayTrack.tsx` and `ResultCardView` in `src/hud/ResultCardView.tsx`. The modal frees the cursor, and its dialog holds the focus on the card's own action, so Space never makes the character jump. A plate reveals in stages, as the next paragraph says. A card with no reveal ignores presses in its first 0.8 s, so a jump cannot skip it unread, and so does a lost plate under reduced motion. It hides the live HUD, as [the rules every card keeps](../ui/style.md#the-rules-every-card-keeps) say, so on a phone its own buttons take the taps. It yields to a window, the map or the game's menu opened over it, to the knockout screen and to the loading cover, and comes back when they close or lift. Meanwhile the day's track keeps its own line. A key pressed in another dialog over it is that dialog's.

A held home night's plate opens automatically after the settle on both a keyboard and a touch screen. If another night or the Pine has the player in a fight, the plate waits. A lost night opens its plate as soon as it ends.

A held plate lands one beat at a time, `plateBeatTimes` in `src/hud/plateBeats.ts`, an estimate the play check tunes. The plate reveals from the top down, in the order its parts stand. The title stands alone for 0.4 s. Then the level lands hardest, its seal stamped down with a ring of warm light. The four totals follow 0.18 s apart, then the player's pay, then each row of the list 0.32 s after the last, a player alone's three numbers likewise. Each number counts up from nothing as it lands. The other items of the player's package, such as a first hold's sulfur, show their counts whole with the pay. Each thing the level unlocked then pops in, and Continue comes once the last has settled. Eight rows and nine unlocks take about 6.5 s, and a player alone about 3.4 s.

Each beat sounds as it lands, `src/hud/plateSounds.ts`: a dry knock for a row, a little higher each row, a lower one for a total, the embers taken for the pay, one bell for the level, softer for a level held again, and a glass tink for each unlock. A lost plate shows its seal with its title and lands its totals, cost and rows with a quiet knock, counting nothing. Every part holds its place from the first frame, so nothing around it moves. A part still to come waits a little above its place, never below it, so it lengthens nothing and no scroll bar comes or goes. A number keeps the width of its value while it counts. One fresh press of Space, a click or a tap on the plate shows it whole at once, and rings the level if it has not landed yet, and the next press continues. A Space held into the plate, and its repeats, press nothing. Reduced motion shows the plate whole at once.

Continue or Space closes a held plate, and it stays closed. G, or the Result button on a touch screen, opens the most recent held plate again, whole and with no reveal, even after its night has gone. Starting another night at that lantern retires it.

A home night held or lost shows the plate in the card's place, `ResultPlateView` in `src/hud/ResultPlateView.tsx`, once its settlement wrote its result. From the top, it holds these parts:

- The title and the seal, with the old and the new level on a held rise.
- The four totals: waves held, creatures downed, the lowest flame and the night's time.
- "You win" on a held night: everything the night paid the player as one package, the embers of their share of the pot and of any first hold's find counted as one, then each other item, each with its own picture. Then the card's rows of the stake. A lost night puts its rows of what it cost and the bell's rest there.
- Beside it, the night's list: one row a listed player, ranked by creatures downed, then damage, then the list's order, with rank, name, creatures, damage, embers picked up, revives and the embers from the pot. The player's own row reads "You" and is lit, and a crown marks the leader of damage, embers picked up and revives, as [the board](#the-board) ranks them. A lost night pays no row. A player alone reads their own three numbers in its place, as [the standings](#the-standings) say.
- "Unlocked": the cards of what the raised level gives, as the ladder's rows list them. A player alone reads up to nine with their details, three across. Beside a list of players, or past nine, each card is its name alone, four across or five past eight of them. A replay and a lost night open none. Then Continue on Space.

The plate fits 1920 by 1080, 1280 by 720 and 3440 by 1440 whole, with eight players and ten unlocks, so it never scrolls there during the reveal or after it. A smaller screen, such as a phone or a window under about 710 px high, scrolls the middle between the totals and Continue.

An unfinished night and the Pine's event keep the card.

Its title is "Night defended", "Night lost" or "The night ended unfinished". A held night is warm with sparks at the seal, and a lost one cold and grey with the seal smoking and a plain button. Its ledger matches the lantern's window to the unit, as [the look's page](../ui/style.md#the-rules-every-card-keeps) says. A held rise leads with the level, then "The night's pot" and "The stake", a replay with "Half the night's pot", then "Stake back", and an unfinished end with "Stake back" alone. The stake's rows show to each player who put some in, each with their own part. A helper reads "Your quarter of the pot" in place of the pot's row, and on a loss "Your quarter of the pot, n embers, is lost." [The first night and the loss](#the-first-night-and-the-loss) gives a lost night's lines.

A held night whose drop paid the player adds that find to the package, such as the first night's sulfur, and names it in the package's label, such as "The night's pot and first hold's find". The room notes each paid drop on its night's siege, `NightFindsTrait` in `src/night/pay.ts`, and the night's pay carries it to that player's page alone while the result stands, on a seat taken after the settlement too. A level paid before shows none.

The settlement writes the plate's numbers on the night's sealed roster, `NightResultTrait` in `src/night/result.ts`. They reach the listed players' pages alone: the roster's audience holds the night's listed players in the room, kept as a player joins or rejoins, so a page off the list never receives another player's stats. A creature counts for the player whose hit downed it, the hit the engine's `DiedEvent` names, so a wound by another player earlier takes nothing. A creature no listed player downed counts in the night's total alone. Each row names its player as the night's start met them, so a listed player who leaves before a hit keeps a name. Damage, flame restored, revives and each column's leader come from the board's tally, and the night's record keeps its lowest flame as a share of the full flame.

A held or lost night writes its result, and an unfinished night writes none. The result is not saved, so a restart in the seconds between a night's end and its plate loses the plate, while its pay stands. The result may reach a page a step after its pay, and the page holds its plate until it does.

The room sends each player on the list their own part as the night settles, `NightPayTrait` in `src/night/pay.ts`: the role, rise or replay, the share of the pot, and what they staked and got back. Only that player's page receives it. One function, `readNightShare`, gives the card its figures and the settlement its payments, so a restart, a change of group or a lantern gone changes neither.

A page that never saw a night fought shows its card only where it first sees the night ended within 4 s of its end, `lateCardSeconds` in `src/hud/resultCard.ts`. It waits for its player, the night's list, its lantern and group or, for the Pine, its character's place, even where they arrive later. A night whose lantern went while it ran names the home the page saw it at.

A card the player has seen comes back first, after a window or the menu. Otherwise, while no night of the player's own runs, one it defends or its group's in its bell's lead, the track's night's card opens, else the newest night the player defended. A new night rung at a night's lantern takes that night's card down, open or waiting. A waiting card otherwise stays until the player continues past it, even once the room has removed its night's record. The words live in `src/hud/resultCard.ts` as data, so a change to what a night pays changes a line there. Nothing of the night's board stays on screen after the card: the plate holds it, as [the standings](#the-standings) say.

### The bites

The room counts the flame's bites on the night's record by kind, `bites` on `SiegeTrait` in `src/night/siege.ts`, so every page reads them. Each kind holds its count and its share of the full flame, each bite's share taken at the full flame of its moment, so a wave fought by more defenders weighs no more than an earlier one. A new kind adds a key:

- **The runner:** each burst counts one, with its whole 33 points, even where less was left.
- **The flame-biter:** each bite counts one, under `flame-biter`, and a loss it took most of names "Flame-biters bit it 48 times. Shoot the biters in green coats."
- **The hunter and the heavy:** each blow on the lantern or the ward counts one. Every heavy-bodied creature counts as a heavy.

Only a standing creature bites, so one killed on the tick its blow falls due drains nothing, and a night already out takes no more. The strip's bar pulses at each rise of its own night's count, never on a page that joins mid-night, and the result card's fix names the kind with the largest share.

### The bell

A home starts a night at any hour from [its lantern's window](#the-window), and every start brings [its own dusk](#the-bells-own-dusk), so a night is the same whatever the world's clock stands at. No key and no single press starts one, and a start while the home's night is fought is refused `fought`. The bell hangs on the home alone and rings as the night starts. The picks' code is `src/night/ringing.ts`, and the orders' `src/night/orders.ts`.

The home picks one of two nights:

- **The rise:** the night to the level above the group's, paid with [what its list put in](#the-deposit). The night to level 2 stakes nothing. A rise is always standard.
- **The repeat:** a night of the group's own level, from level 2, which stakes nothing and pays half its pot, rounded down.

Before anyone picks, the home sets up the next rise, the one it works toward, even where the day's rise is held and Start names when it comes free, and at level 12 the repeat, `readFirstPick`. Any member changes it with `pickNight`, and every member's window shows it. The pick is the room's, on the home's card, and a start, or a restart, forgets it. A lost night's settlement sets its pick back on the card, its rise or repeat, difficulty and boost, as far as the home may still pick each, `restorePick` in `src/night/list.ts`. So the window opens the retry on the lost night's choices, and Start's own checks still decide.

The rises to levels 2 and 3 start with no wait, so a new home's first nights run back to back (`isEarlyNight` in `src/night/ringing.ts`). A repeat below level 4 holds once each world day, counted from the last repeat alone, since a repeat stakes nothing and pays its pot.

From the night to level 4, a home holds one night each world day, a rise or a repeat, and the day ends at the world's nightfall, the start of the cycle's night on the wall clock (`readNextNightfallSeconds` in `src/night/clock.ts`). So a night held in the morning and one held just before dark both free the next at the same nightfall, and one held in the night frees it at the next night's fall. A night of level 3, a rise or a repeat, counts too, so the night to level 4 after it waits for nightfall. A lost night uses none, though a loss on the night to level 4 or higher [rests the bell](#the-window). The group keeps the last rise's and the last repeat's moments, `riseHeldAtSeconds` and `replayHeldAtSeconds`, and the later one counts (`readHoldFreeAtSeconds`).

A start of a night its day has used up is refused `already-rung`. Until then the lantern's window and the tracker's start step read "The bell answers again at nightfall: one night a day from level 4", from `readNextNightLine` in `src/night/nextNight.ts`, with no clock: the day's track counts down to nightfall. A repeat below level 4 that waits reads "One repeat a day: the next can start at nightfall", from `readNextRepeatLine`, and the top bar reads "Next repeat at nightfall".

#### The deposit

Each member puts embers and materials into the lantern for the next level, from the bag and the bank, with `putIn`, and takes their own back with `takeBack`. A put names where its embers come from: the carried stack or the bank a drag named, or either, the carried first, for a press. Embers taken back go to the bank, or to the bag for a marked player. The lantern's group holds them in the order they came, `LanternDepositTrait` in `src/night/setup.ts`. The rules on the order are `src/night/deposit.ts`:

- **Who counts:** a put counts while its player would be on the list a start now would fix. A member who steps out of the ring, or leaves the room, keeps theirs in the lantern, uncounted.
- **How much:** the lantern takes no more of a material than the next level still lacks. Where a member comes back into the ring and the total passes the need, the latest puts go back first.
- **Who may:** the home's members inside the ring, and a helper on the home's card inside the circle. A helper puts in embers alone, carried or banked, toward the night's need and its own head of the boost, in a spot of their own. A helper's other materials are refused `not-needed`.
- **A helper's deposit** goes back whole when a member takes them off the card, a full ring trims them, they step out of the circle or leave the room, the home closes its night, or a restart forgets the card. Stepping out takes them off the card, at the same circle a put counts in, and they may ask again from inside. A helper stands on one card: an ask at another home takes them off the first, which gives theirs back. `returnLeavers` and `dropStrayHelpers` in `src/night/setup.ts` and `src/night/list.ts` hold the rule.
- **A start** spends exactly the need, from its list's puts, and gives everyone else theirs back. A repeat spends only its boost, from its list's latest puts, keeps the rest for the rise, and gives everyone else theirs back.
- **A player who leaves the home** gets theirs back, owed where they are away.
- **What a page reads:** each member's page alone holds the home's pick, its members' spots and the puts, `NightBillTrait`. Each helper on the card holds the same bill on `HelperBillTrait`, so its window opens on the home's night. No other page does.

The deposit is its own world save, `lanternDeposits`, one record a group, so it travels with a packed lantern and a restart keeps it. A put and a take are refused `not-now` while the night is fought, `too-far` outside the ring, and `not-yours` to anyone but a member or a helper on the card. A put is also refused `full` where eight stand in the ring before the player, `not-needed` and `too-few`, and a take `none-in` and `bag-full`.

#### The difficulties

The bell rings at one of three difficulties, `NightDifficulty` in `src/night/difficulty.ts`. Hard and extreme are replays of the group's own level:

| Difficulty | Hunters, runners and flame-biters | Opens on a night once          |
| ---------- | --------------------------------- | ------------------------------ |
| Standard   | the table's                       | always                         |
| Hard       | 1.25 times                        | that night is held at standard |
| Extreme    | 1.5 times                         | that night is held at hard     |

A wave's hunters, runners and flame-biters take the step, rounded up, `composeNight` in `src/night/table.ts`, and the casters and heavies keep the night's count. Each night pays an authored pot at each difficulty, so a harder night pays more, as [the pot](#the-pot) says. Every night from level 2 up to the group's level counts as held at standard, since the group rose through it. The group keeps the hardest held on each night, `heldDifficulties`. Every hold notes its difficulty, a rise's and a replay's alike. A difficulty not yet open is refused `not-open`.

#### The boost

From the night to level 4, `boostFromLevel`, the home also picks a boost, one slider of three steps, `src/night/boost.ts`. The window shows no boost on the nights before it, which teach the bell with a plain card. Any member picks it in the window, it rides the pick to the start, and one boost covers every player on the list:

| Step | In the window    | Full flame | A player's hit on the night's creatures | Price a head, of the pot each player wins |
| ---- | ---------------- | ---------- | --------------------------------------- | ----------------------------------------- |
| 0    | No boost         | as it is   | as it is                                | none                                      |
| 1    | Bigger flame     | +20%       | as it is                                | 10%                                       |
| 2    | Flame and damage | +20%       | +15%                                    | 25%                                       |
| 3    | More of both     | +40%       | +30%                                    | 45%                                       |

Every number is an estimate the night bench sets. The boost works as follows:

- **The price** is a head's share of the pot each player wins on that night, a repeat's half pot included, rounded up, `readBoostHeadPrice`. The night's bill is that price times the players on the list, helpers included. So the night to level 5 costs 6, 15 or 26 embers a head.
- **The bill:** the lantern takes the boost's embers beside the rise's stake, from what the list put in, and a repeat takes the boost alone. The window shows the boost as a need of its own beside the rise's, counting the embers in past the stake. A start short of either is refused `short`, and the window names the embers missing. A boost on a night below level 4 is refused `not-open`.
- **The flame step** multiplies the night's full flame at the start, and the siege's record keeps the step, `boost` on `SiegeTrait`. It is a bigger buffer: a runner's burst takes its fixed points, and a hunter's blow and an ember's heal stay their share of the flame before the boost, `readBaseFlame` in `src/night/siegeFlame.ts`. **The damage step** multiplies a player's hit on a creature of that siege, `readBoostHitScale` in `src/night/roster.ts`, which `src/rules/hitRule.ts` calls beside a helper's scale.
- **Each step's card** names what it adds as shares of the step's own numbers, one line each, such as "+20% flame" and "+15% damage", `readBoostEffects`, in type one step under the card's price. "each" stands beside a price or a pay only where more than one player is on the list. The Boost label's row reads "Spent win or lose" on every pick, and a pick changes no card's size, so choosing one moves nothing below the row.
- **Spent win or lose:** a held and a lost night spend it, and an interrupted night gives it back with the stake, to the players who put it in. The night's record keeps the boost's embers, so a restart spends or returns them once.

#### The window

The home lantern's window is the one place a night is set up, paid for and started, `src/lantern/LanternWindow.tsx`. It shows every member the same: the bag, the next level's needs and each player's spot, the fuel, and tonight. What it shows is plain data, `readLanternWindow` in `src/lantern/windowState.ts`, and the room judges every press again. It is provisional until the UI review.

- **The bag** is drawn as its own screen draws it, with [the bank's cell](gathering.md#embers-carried-and-banked) over it, so the carried stacks and the banked count stand apart. A click on a stack or on the bank, a drag of either onto a spot, or a click on a spot's empty place opens the amount picker on all the lantern still needs, and the picker says where the embers come from. A carried ember stack dragged onto the bank banks. The picker names the material and the amount, and Put in sends that amount. A right click takes the player's own back. With none to put, the window says why and sends nothing.
- **The fuel** feeds the same way: a press on an empty cell opens the picker on the embers up to it, with the hours they add, and Feed burns them. Backspace or a click outside closes the picker and spends nothing.
- **Tonight** shows whether the bell will ring a rise or a replay of the current level. It shows that level's hard and extreme holds, the three difficulties, [the boost](#the-boost), who fights, and what a hold pays or a loss returns. A loss leads with what it takes, a tenth of the stake and the picked boost whole, then says who gets the rest back: in a party each giver until everything is in, then the reader's own share. A rise's hard and extreme cards carry the lock alone, since no hold opens them, and a replay's name the hold that does, such as "Hold Hard first".
- **Who fights** is one chip a player, four across: a check for one a start now lists, a dashed chip for one outside the ring, and the helpers' mark for a helper. Where the members and helpers pass eight chips, the members show as two counts, such as "5 inside" and "2 outside". A hover on a chip says the same in words.
- **One short line a fact:** the window fits 1920 by 1080, 1280 by 720 and 3440 by 1440 with no scroll, from a rise still short to a home of eight. No line repeats what the layout shows. A count, a check, a lock or a picture says it where it can, and a screen reader hears the words.
- **A helper's window:** a helper on the home's card opens the same window at the home's lantern, `isHelperOf` in `src/lantern/windowState.ts`. It shows their own spot, which takes embers alone, and Tonight to read: no pick, no open or closed, no taking a helper off, no feeding. Start reads "Only the home's members start the night". Each member's window shows a listed helper's spot after the members inside the ring.
- **Start** is a hold of 1.5 s, on Space or the button, by any member inside the ring. At its end the window sends `start` with the pick it showed, and the room checks once. Where anything is missing it starts nothing, spends nothing and says what. Materials read as amounts: "Put in" where the player holds all that is due, and else what they are "short" of, in red. The window shows at most two lines, the bell's rest and the day's held night first, since no act clears them. The room's reasons are `changed`, `short`, `no-spark`, `resting`, `already-rung`, `not-open`, `no-lantern`, `too-far`, `not-yours`, `first-bandages`, `waiting` or `no-room`. Another member's press during the hold does not cancel it.
- **The start takes the window down** for every member, since the dusk falls at once.

A member away from the lantern reads the night their home sets up in one line under the time, `src/hud/AwayStrip.tsx`, while anyone of the home stands in the ring and the lantern holds something toward the rise, or toward a replay's boost. It names the one kind missing, such as "Tonight needs 127 more blackwood", or a replay's boost embers alone, and reads "Tonight needs more materials" while two or more kinds are short. A spark is no material, so it stays named, as in "Tonight needs a spark and more materials". Once all is in, it reads "Tonight is ready: ring the bell". A member outside the ring reads "Tonight is ready: come home". The full counts stand in the lantern's window.

A lost night keeps a tenth of the stake, of each material rounded up, `src/night/rest.ts`. The rest goes back to who put it in, in proportion. Each share rounds down, what is left over goes one at a time to the largest fraction, and a tie goes to the earliest put, `shareReturn` in `src/night/deposit.ts`. From the night to level 4, a lost night also rests the bell for 5 minutes from its end, `restSeconds`, while the lantern draws its flame and light at 40% of their strength. The group keeps the rest's end, `restEndsAtSeconds`, so a room's restart keeps the rest. The rest stops the bell alone: the light, the claim, the map's light and the home's respawn stay on. A start while it rests is refused `resting`, and the window names the time left. Continue on the lost night's result opens the window where the player stands at the lantern, on the lost night's choices. The nights to levels 2 and 3 have no rest.

Before the bell, the home sets whether its night is open to helpers, and it is closed until a member opens it. Any member of the home sends `openNight` from the lantern's window, and the choice stands on the home's card, `NightCardTrait` in `src/night/list.ts`. The card is an entity beside the lantern that the pages near it hold and no save keeps, so a restart forgets its helpers and closes the night. Closing the night takes every helper off the card. A fixture lantern has no group, so anyone may set its card.

The `start` command carries the pick, and the siege's record keeps its difficulty beside the night's open or closed, as `access`, `SiegeAccess` in `src/night/siegeStage.ts`, so every page shows both.

See [what the bell does to the home](home.md#the-nights-sweep).

### The night's arrival

A rung home night arrives in beats, each on the seconds since the bell by the room's clock, so the room and every page meet each beat at the same moment. `arrival` in `src/night/arrival.ts` holds every span, and the rules and the views read it. The beats that change the scene stand by 6 s, so the 3 s before the first wave's call hold only the roots dimming and the lane's warning:

| Beat       | Seconds after the bell | What happens                                                                                                              |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| The drain  | 0.2 to 3               | Inside a column that brings its own dusk, the view's light mixes from the day's hour to night from the bell's strike      |
| The ground | 1 to 4.5               | The night's ground spreads out from the lantern, a front of embers at its edge                                            |
| The wall   | 2.5 to 5               | The column's wall rises out of the ground, its head slow to set out, its face churning and its folds glowing as it climbs |
| The home   | 3.5 to 6               | The home's pieces burn away, out from the lantern, as [the night's sweep](home.md#the-nights-sweep) says                  |
| The settle | 5 to 7                 | The ground's roots dim from their spreading glow to a faint rest, 25% of it                                               |

- **The drain:** the view's light falls by the same ratio for each equal step of the beat's eased share, `drainContrast` in `arrival`, so it darkens early and eases into the night. The sky's sun disc and its halo fade ahead of the light, out by 85% of the view's night weight, about 1.7 s after a noon bell (an estimate, scaled from the 2.7 s of the longer drain before), and come back as the night draws back.
- **The ground:** dark soil with groups of needles, grit and stones, damp hollows, and roots of warm light running out from the lantern, darkening from the post toward the light's line. Two fields are baked once a page by `src/night/groundLook.ts` and drawn by `src/night/groundMaterial.ts`: a tiling detail of the soil's height, slopes and litter, and a root field centred on the lantern. A slow pulse runs out along the roots at rest, and their rest is faint so a drop's orange embers read on it. Another look is one more entry in `groundLooks`, drawn by the same material.
- **The wall's glow:** the wall's folds glow in one named colour, `columnGlowColour` in `src/night/columnLook.ts`, while it climbs, and at each lane's bearing before that lane's wave opens, as the call's warning, timed as [the call](#the-waves) says. A low seam burns along its foot as it stands, so the wall's line reads against the night's sky from inside the arena. Where a lane's glow, a fold's and the seam meet, the glow's luminance stops at the night's lowest bloom threshold, `columnGlowCeiling`, so Low draws the cue as High does.
- **The departure:** over the column's draw back the night leaves in the arrival's reverse, shorter, as `departure` in `src/night/arrival.ts` orders it. The home starts back at the night's end and stands by the draw back's middle. The wall and its seam go at once: the wall sinks into the ground at its full rim over the first 6%, 0.3 s of the 5 s, since it is opaque and cannot fade. The ground draws in last. A night that ends mid-arrival stops each beat where it stood and departs from there, and its wall's rise does not sound.
- **The sound:** a low boom under the bell's strike, a swell under the drain that sinks to a quiet bed before the first wave, the wall's rise and its fall, all from the lantern, as [the night's sounds](#the-nights-sounds) list them.
- **The cost:** the ground costs four texture reads a pixel, the roots, the soil, its broad read and its marks, where the day's ash read four noises, and the wall's glow is one term in its material. No beat adds a light, a pass or a system that runs through the fight.

### The bell's own dusk

Every bell rung at a home, at noon, in the pour or late in the world's night, brings its own dusk round its lantern at once, decided on the design page for the first bell and since for every bell. So a player's night is the same whatever the world's clock stands at.

- **Its clock:** the siege's own, from the bell: the night's 8 minutes, then the 180 s dawn, whatever the world's hour, the world's dawn included. While a home night runs, its clock holds at the night's middle, and its dawn runs from the night's end, `readOwnDuskSeconds` in `src/night/siegeClock.ts`. The siege keeps the moment in `duskAtSeconds`, and `readFirstDuskClock` in `src/night/clock.ts` reads its clock from it. A world night that falls during it changes nothing on it.
- **Its column:** the dark round its lantern, 20 m past the lantern's light, as [the dark](#the-dark) says, `firstDuskReach` in `src/night/firstDusk.ts`. Once its night ends, held, lost or ended unfinished, it draws back to the lantern's light and goes within 5 s, `columnLeaveSeconds`, and a view inside it takes the world's light back over the same seconds. The column sinks into the ground at its full rim over the draw back's first 0.3 s, as [the night's arrival](#the-nights-arrival) orders it.
- **Its siege:** settled, it goes 5 s after its end. A lost night stands on its lantern until then. A ring refused meanwhile leaves it standing, and an accepted one replaces it.
- **Its night:** its waves, its flame, its flares and its settlement are a world night's.
- **On every page:** its siege is every page's whatever the distance, and each page draws its column as a body of dark smoke, `src/night/columnLook.ts`. Its wall and head are one opaque surface, the same at every quality level. Where a character stands, its wall stands at the column's reach, and only over their heads do its billows push out and swell it into a wider head. The rules' dark keeps the reach. Translucent puffs ride up its wall from 10 m over the ground, roll over its head and peel off downwind. They fade in over 6 s once the wall stands, from 5 s after the bell, `arrival.puffs` in `src/night/arrival.ts`, so none flickers in as the head climbs. A skirt of translucent mist under 0.8 m lies at its foot: neither hides anyone. A page whose column code fails to load stops on the game's failure screen, which offers a reload, since it cannot draw the column every other page draws.
- **Inside it:** a page whose camera stands inside it reads its clock for the sky and the look, and a lantern and a carried lamp read the clock where they stand, through `readNightClockAt` in `src/night/firstDusk.ts`. The sky and the look read the clock from past its 120 s twilight, so the day drains to a whole night from the bell while the wall rises with the sky still in view. Where the world's night or another column stands over the same place, they read the darker of the clocks, the one further into its night, as `readDarkerClock` in `src/night/clock.ts` judges. So a column drawing back at its dawn never brightens a world night.

### The first night's gate

A group's first start, at level 1, waits until the starter's bag holds 2 bandages, the first hour's third step, since the light heals nobody in the night's column, as [the downs](#the-downs) say. Before then the start is refused `first-bandages`, `isBellGated` in `src/lantern/bell.ts`, and the window reads "Close, then make 2 bandages in Crafting", since a bandage is made anywhere and Tab moves focus inside the window. It names the screen, not a key, since a touch player opens Crafting from the Bag button. While a night waits to settle or its column draws back, it reads "The last night is still ending".

The gate holds only until the group's bell has called a night, held or lost. `hasRung` in the group's record, `src/group/group.ts`, marks it as the bell calls one, and the group's save keeps it, `groupSave` in `src/group/save.ts`. After that no step locks it, so a lost first night starts again with an empty bag. No creature rises at the planting: the first night's lessons teach the embers.

### The night it calls

The first wave waits at least 9 s from the bell, `bellLeadSeconds` in `src/night/table.ts`, and for the nightfall unless the bell brings its own dusk. A first night waits 19.5 s while a listed player has not seen [its card](#the-card-before-the-first-night), `readBellLead` in `src/night/nightCard.ts`. The bell fixes the night's list, `readStartList` in `src/night/list.ts`, and nobody joins or leaves it after. It holds the member who starts it, then every other member of the home whose character stands inside the circle, the light and `arenaPastRim` past it, then on an open night each helper on the card still inside it, in the order they asked.

A member outside the circle is off the list, and so is a bystander, so a bell rung in a crowd calls the home's night, not the crowd's. Every page holds the list. Only a player on it strikes a siege creature, and one who disconnects or leaves keeps the place.

The list holds at most 8, `rosterCap` in `src/night/table.ts` (K-2). A helper's ask is refused `full` once the members inside the circle and the helpers on the card who stand inside it reach 8. A member who steps into the circle after that comes ahead of every helper. The latest helper past 8 then comes off the card, `trimHelpers` in `src/night/list.ts`.

On an open night, a helper inside the circle asks to join before the bell, `enrol` on N or the phone's Ask to join, and goes on the card. The ask is refused `first-night` until the home's group has rung its first bell, `closed` where the home has not opened the night, `too-far` outside the circle, and `not-now` once its bell rang. A start that waits on the room's bound fixes nothing, so the card takes asks and changes while it waits. A member of the home asks for nothing. Any member may take a helper off the card from the lantern's window, `dismiss`, and a helper taken off is refused `removed` until the bell. Who was taken off stays on the room, `NightCardRoomTrait`, and no page holds it. The bell clears the card. A fixture's lantern has no group, so everyone on its night's list is a member.

A listed player whose character the room removed and made again from the bell on comes back at the lantern, `returnListed` in `src/night/returns.ts`. The character lands on clear dry ground, 1 m or more from every other player's character and 2 m from the post where it can, by the arena's own search over the whole circle. Where none is clear yet, it stays as it stands and the next step searches on. While a wave runs it lies down until the wave ends or a revive, and in the bell's lead and the gaps it stands. A character the room held through a short drop is the same one and stays where it stood. The rule is provisional until a play check.

A helper's hits on the night's creatures are scaled so the weapon's sustained fire is at most the reference gun's of the night's level (N2-25). The reference is the long gun the ladder opened a level before the night, or the start revolver before the first, `readReferenceGun` in `src/weapons/ladderGuns.ts`. That is the revolver on the nights to levels 1 to 3, the first rifle on 4, the straight-pull rifle on 5 and 6, the blackwood rifle on 7 to 9 and the heartwood rifle on 10 to 12.

The scale is the reference's quick fire over the weapon's quick fire times its round's multiplier, never above 1. So a level-11 helper's heavy refit deals about 66 a second at a level-4 night, the first rifle's quick fire. The table of each gun's fire on both hands, measured, is in `src/weapons/sustainedFire.ts`. The HUD's status block tells a helper "Your fire is held to level n".

The composer plans each wave from the night's level and its defenders, `n`, the length of the list the bell fixed (N2-22). A rising night's level is the one it raises the lantern to, and a replay's is the group's own, its row in the table below. A player on the list counts in every wave, idle, down or away, so standing idle never shrinks a wave:

- **Shades:** each wave's are the solo table's times S(n) = 1 + 0.75 (n - 1), rounded up, so 1.75 times for two and 5.5 for seven.
- **Lanes:** the directions a wave comes from: one for one or two defenders, then one more for every two, up to four. A home night's are [its own](#the-waves).
- **Elites:** the table's casters and breakers are the night's for one defender. They grow like the shades, rounded up, and on a night that has any, the composer plans at least one of each kind it has for every lane. A night's casters spread over the waves from the first that brings them, wave 3 in depth 1 and wave 2 after, and its breakers over its last waves, one a wave for a solo. The earlier waves take what does not divide evenly.
- **Alive at once.** [A home night's waves](#the-waves) set its cap. [The Pine's stages](pine.md) stream up to 32 creatures at once.

A shade's own health, blow and tell never change with the crowd.

The rise's cost and its spark are the ladder's rows, `ladder` in `src/lantern/ladder.ts`, as [a rise's cost](gathering.md#a-rises-cost) lists them: a spark at the rises to 4, 7 and 10, and the Heart's at 12. Each cost is an estimate the economy run tunes. A replay stakes nothing.

| Night to level | Waves, shades for one defender          | Casters        | Breakers | Rise's cost                                   | Spark | Drop                  |
| -------------- | --------------------------------------- | -------------- | -------- | --------------------------------------------- | ----- | --------------------- |
| 2              | 5, 6, 8, and 3, 6, 8 on the first night | none           | none     | none                                          | none  | 2 ember, 32 sulfur    |
| 3              | 5, 6, 7                                 | none           | none     | 40 ember, 80 wood                             | none  | 5 ember               |
| 4              | 14, 17, 20                              | none           | none     | 45 ember, 96 sulfur                           | 1     | 7 ember               |
| 5              | 11, 13, 15, 17                          | 1, from wave 3 | none     | 120 ember, 120 blackwood                      | none  | 16 blackwood, 2 ember |
| 6              | 12, 14, 16, 18                          | 1, from wave 2 | none     | 150 ember, 160 blackwood, 8 iron              | none  | 24 blackwood, 3 ember |
| 7              | 12, 14, 16, 18                          | 2, from wave 2 | 1        | 180 ember, 200 blackwood, 15 iron             | 2     | 16 heartwood, 3 ember |
| 8              | 12, 15, 17, 19                          | 2, from wave 2 | 1        | 350 ember, 200 heartwood, 15 iron             | none  | 16 heartwood, 4 ember |
| 9              | 10, 12, 14, 16, 18                      | 2, from wave 2 | 1        | 400 ember, 280 heartwood, 20 iron             | none  | 24 heartwood, 4 ember |
| 10             | 11, 13, 15, 17, 19                      | 2, from wave 2 | 2        | 450 ember, 320 heartwood, 25 iron             | 3     | 24 heartwood, 5 ember |
| 11             | 12, 14, 16, 18, 20                      | 3, from wave 2 | 2        | 700 ember, 360 heartwood, 25 iron, 160 sulfur | none  | 32 heartwood, 5 ember |
| 12             | 13, 16, 18, 20, 21                      | 3, from wave 2 | 2        | 600 ember, 480 heartwood, 30 iron, 240 sulfur | 4     | 32 heartwood, 6 ember |

Each rung night from level 2 brings one new kind, in the order the design sets. The flame-biter first comes on the night to level 2, and the runner a night later. The night to level 4 keeps both and brings no caster, since the caster at the flame first comes a night after it. The night to level 6 mixes the kinds met so far, and the heavy first comes on the night to level 7. Every night keeps the kinds met before it, and no night sends fewer creatures than the night before it. The table gives each wave's flame-biters, `flameBiters`, and its runners, `runners`.

| Night to level | Flame-biters  | Runners       |
| -------------- | ------------- | ------------- |
| 2              | 0, 1, 1       | none          |
| 3              | 0, 1, 1       | 0, 1, 1       |
| 4              | 0, 1, 1       | 2, 3, 3       |
| 5              | 1, 0, 1, 1    | 0, 1, 1, 1    |
| 6 to 8         | 1, 1, 0, 1    | 1, 1, 1, 2    |
| 9, 10 and 12   | 1, 1, 0, 1, 1 | 1, 1, 1, 2, 2 |
| 11             | 1, 1, 0, 1, 1 | 2, 3, 3, 3, 3 |

The rows from level 5 are provisional until a person plays them. A solo wave on those nights is 10 to 21 hunters, toward the design's about 20 a wave.

The night to level 2 is the teaching night, so it sits under the design's "about 20 a wave". As a group's first night its first wave of 3 brings no flame-biter and releases one each 12 s, and its later waves one each 8 s, as [the waves](#the-waves) say. A repeat's first wave holds 5 at 8 s. A solo meets at most 3 at once, a party's cap by heads cut by the same share, `alive`, `readNightAliveCap`. So a newcomer meets the stream before its crowd. `home-l2-novice` held the row before the first night's ease 30 of 30 with [the bots'](#the-home-nights-bots) size-aware aim and 8 of 30 with the fixed one, at 1.13 downs a night, a measure of the old first wave and not of the eased one. This row is provisional until a person plays it. `test/night/firstNight.extended.test.ts` checks the night headless, and `test/night/firstSession.extended.test.ts` plays the whole first session on a page.

The nights to levels 3 and 4 keep a solo to 5 at once, a party's cap cut by the same share, so the step from night 2's 3 is a ramp. On night 3, with the hunters at 2.5 m/s, the novice holds 27 of 30 with the size-aware aim and the practiced bot 30 of 30. Night 4 was read with the hunters at 3.2 m/s, and there the novice holds 0 of 30 with both aims. With the size-aware aim it holds the crowd, at 0.47 downs a night, and on 22 of 30 a runner's burst puts the flame out. A novice that shoots the runner first does no better. The Night 4 trials found no lever on the runner, its health, fuse or count, that brings the novice into the band. The practiced bot holds night 4 29 and 26 of 30. Both rows are provisional until a person plays them.

A home night's creatures come out at [its wall](#the-waves). The Pine's come down [its roads](pine.md). Both streams use the space available under their alive caps. Each kind takes the lanes in a turn of its own, so a night's casters come one down each lane before any lane gets a second, and its breakers the same, whatever shades come between them. A creature comes out only on floor a route joins to the lantern, or to a building of the lantern's that closes the way, never inside a trunk or on a shelf below a bank. Where its lane holds none, it turns up to a radian either way, and a siege whose lanes hold none waits half a second before it tries again.

Players' lamps never hold a creature back: where the dark leaves its rays no point to use, it comes out on the same try at the point farthest from every player among those only players' lights refuse. A lantern's light, its ward and the day still refuse a point. A wave falls when its last creature does, and the next comes after the gap in [the home's waves](#the-waves) or [the Pine's stages](pine.md).

A creature walks a route round the forest to its lantern or its defender. Its role follows [the home night's rules](#the-creatures-at-home) or [the Pine's fight](pine.md). The night's spawns make eight route searches a step at most, across every lantern.

### The room's bound

A room uses `aliveBound` as its admission budget across all sieges. The default is 125 creatures: four nights of four defenders at their full cap fit at once, 104 places, or three beside the Pine's 32. Each home night keeps its wave sizes once its bell rings. The room counts the following reservations.

- **A home night:** its [alive cap](#the-waves) for the night's level and the defenders sealed at the bell. A solo night holds 3 places at level 2, 5 at levels 3 and 4, and 8 at levels 5 through 12.
- **The Pine:** 32 places from its bell through the gather and fight. Homes can use those places while the Pine is idle.
- **The new night:** the same cap for its called level and the list the bell would seal. A replay uses the home's current level. Extreme sends more creatures over a wave and uses the same cap.

A start whose night would pass the bound leaves its home waiting, with no error and nothing spent. Every start after a waiting one waits behind it, so the waits start first come first served, and a small night never passes a large one. The knobs' ranges keep the Pine's largest share and the largest night by heads under the lowest bound, so no setting leaves a ring waiting for a place that can never free.

The Pine's first wave opens as its gather ends, whatever the room holds, `openDuePineWave` in `src/pine/event.ts`. Where the running home nights and the Pine's share then pass the bound, every running home night's alive cap is cut by one factor, `readCutCaps` in `src/night/admission.ts`. The factor is the places left beside the Pine over the places the homes hold, and each cut cap rounds down, never under one. For example, at a bound of 125 the Pine's 32 leave 93 places, so homes holding 125 keep 0.744 of each cap, and a night of four keeps 19 of its 26.

- **By attrition:** no creature goes. A wave already out keeps its creatures, and its stream holds the next release until its count is under the new cap.
- **To the night's end:** a cut night keeps its cap through its later waves, and a later event's cut never raises it. The Play tools' stand-in places, `boundFill`, are never cut, and come off the room first.
- **Past the bound:** the floor of one, and creatures already out over a cut cap, can leave the room past the bound until kills bring it down.

From the first wave to the event's end the fight holds the bells, `isPineHoldingBells` in `src/night/pineHold.ts`. A home's ring queues even where its night would fit, no place is offered, and an offer standing as the wave opens lapses with its turn kept and no miss. A bell the clock holds stamped waits, and its night starts at the event's end. The lantern window and the line under the compass read "The Pine's fight holds the bells. 2nd in line after.", and the map reads "2nd after the Pine". The full fight lasts up to 900 game seconds from its first wave.

A wait stands on an entity at its lantern. The pages near it hold `BellWaitTrait`: its lantern, how many rings wait before it, which the room counts over every wait, and the place offered to it. The wait is the home's: it keeps no ringer, difficulty or bag, and its turn, `BellTurnTrait`, stays on the room. The room also sends the wait with each member's own night bill. The lantern window and the line under the compass show the member their place and the time they have to start. For example, "2nd in line. Then 60 s to start."

When a place frees, the room offers it to the wait at the head of the queue for `bellOfferSeconds`, 60 s, a guess the play check tunes (chosen by the dispatcher, 2026-11-24). Nothing of the night is fixed while it waits: a member's start on the offered place starts the night as any does, so its list, its stake and its difficulty are read at that press, with everyone it lists in the circle. The queue's rule is `stepBellQueue`, and a start's answer `readRingAnswer`, both in `src/night/admission.ts`. While the place is offered:

- The window reads "Your turn: 0:42" over Start. If the reader still needs something to ring, the clock stays visible over that requirement.
- Every member reads "Your turn" with the seconds left under the day's track. A member outside the circle sees an instruction to return. Inside the circle, a result card yields to the offer. The valley map shows the same countdown.
- The lantern strikes the bell's toll twice, heard to 70 m, `src/sound/BellOfferSound.tsx`, on the bell cue's file and level.

An offer that lapses with no start puts the wait behind every wait then standing, and it keeps that place. While the home waits again, its members see "Your turn passed." with their new place. A lone wait is offered again at once if its night still fits. At worst a full room leaves a place idle for 60 s each time the head wait does not start.

A press on an offer returns `no-room` if the night no longer fits. This can happen if the group adds defenders or the Pine rings. The offer keeps its deadline and the press spends nothing. A press before an offer is refused `waiting`, whatever its difficulty or bag.

A wait goes once its lantern is out, a night of it runs, or no member of its home is in the room. The window's Stop waiting button sends `stopWaiting`, which takes the wait back and touches nothing where the night already started. The home may still put in, take back and change its pick, since the start on the offer reads them. A room's restart forgets every wait.

The capacity bench's bells and the Play tools' ring past the bound, since the bench fills a room beyond it to measure the room. The Pine's fight holds both, as it holds a player's ring: the Play tools' home ring and neighbour help answer `pine-holds-bells`, and the bench's own rings wait unless `BENCH_RING_IN_PINE=1`.

- **The births:** the room brings out at most 2 creatures a tick over every night, `spawnsPerStep`, as [the waves](#the-waves) say.
- **The embers:** a room keeps at most 360 ember drops lying or in flight at once over every night, and past that the oldest goes out first. Each runner reads only its own nights' drops, filed once a step.

The knobs are on the bench's seam, `NightKnobsTrait` in `src/night/knobs.ts`, each checked inside its range in `src/night/table.ts`:

| Knob                      | Start | Range                   |
| ------------------------- | ----- | ----------------------- |
| `aliveBound`              | 125   | 100 – 200               |
| `isWaveLimit`             | on    | on or off               |
| `deepBodyBound`           | 260   | 100 – 260, whole bodies |
| `deepSleepReach`          | 90 m  | 80 – 90 m               |
| `pineCap`                 | 32    | 16 – 52                 |
| `soloAlive`               | 8     | 8 – 10                  |
| `stream.opening`          | 2     | 1 – 8                   |
| `stream.cadenceSeconds`   | 4     | 0.5 – 30                |
| `stream.threatGapSeconds` | 14    | 0 – 60                  |

`pineCap` accepts settings up to 52. Its effective live cap and reservation round up to whole creatures and stop at 32.

A lost night puts no lantern out, so the night's lit land, its kept lights, the wards, the healing light, the Deep's quarries, the map and the claim lights each read a lantern's own light. A reader that asks about every lantern's siege walks the siege records once at the head of its pass: `readFoughtWards` reads the fought lanterns so, and the bells walk the sieges once to find the lanterns with none. On 100 lanterns and 100 sieges `test/night/putOut.test.ts` checks an average of at most 1,300 siege record visits per tick.

### The creatures

The design's three kinds are the code's: a common is the shade, a thrower the caster and a heavy the breaker. Every number below is the night's table's, `src/night/table.ts`, which the rules and the tests read. A character has the engine's 100 health and no armour.

| Kind    | Health by tier       | Blow                        | Wind-up and rest     | Speed                                  |
| ------- | -------------------- | --------------------------- | -------------------- | -------------------------------------- |
| Common  | 30, 60, 150, 375     | 10, a bite                  | 0.9 to 1 s and 1.8 s | 3.2 m/s, a home night's hunter 2.5 m/s |
| Thrower | 40, 180, 450, 1,125  | 20, a brand from up to 25 m | 1.2 s and 4 s        | 3.2 m/s                                |
| Heavy   | 180, 360, 900, 2,250 | 30, a claw                  | 1.2 s and 1.2 s      | 2.4 m/s                                |

A home night's tier is its level's: levels 2 to 6, 7 and 8, 9 to 11, and 12. The Deep's tier is its depth. A full-health player survives 9 common blows, 4 brands and 3 heavy blows in every tier, which `test/night/table.test.ts` holds over the table. One multiplier on every blow in tiers 3 and 4, `blowLever`, stands at 1, with 1.25 and 1.5 as its steps for the sitting.

Every kind winds up before a blow, glowing red, as [the tell](#the-tell-and-the-notice) says, and its clip's wind-up stretches over its kind's. Each blow is an engine cast from `src/night/claw.ts` in `abilities()`, with no crit: the common's `commonBite`, or `commonBiteDeep` at tiers 3 and 4, and the heavy's `heavyClaw`, melee blows, and the thrower's `throwerBrand`, a projectile. A melee blow lands at the release on what still stands in its reach of the creature's body and in sight. A claw reaches 0.8 m from the creature's side. The brand's aim is fixed as its wind-up starts, `ProjectileAim.CastStart`, and it flies straight at 20 m/s at where its target stood, so a player who moves after the wind-up starts dodges it. The thrower stands through its wind-up and 0.9 s of follow-through, `isThrowing` in `src/night/shades.ts`, so it never throws on the run.

A common plants 1.6 m from the player's middle and turns to face the player as its tell starts. It keeps that way through the tell, and walks on along it at its run to keep its 1.6 m, then stands for the tell's last 0.4 s, its coil, `commonPlant` in `src/night/table.ts`. Its bite is judged at the release. It reaches 2.8 m between the two middles and strikes 60 degrees across the way the common faces. So a player who only backs away at the 2.25 m/s backward walk is bitten. One who steps aside at the tell, or turns and jogs, is missed, as `test/night/swingLands.test.ts` plays each.

On the release it lunges on along its way, to where its strike meets the player's body, `biteStandOff`, and about 1.6 m at most toward a player it missed (`lungeAt` in `src/night/claw.ts`). Its clip coils over the last 0.4 s and plays its strike over the lunge. Its red and its voice run through the whole tell, `readShadeTellSeconds` in `src/night/siegeBlowClips.ts`. A siege creature counts what it would strike as in reach only where its blow can see it.

A knocked-out defender is no target, as [the Deep's rules](deep.md#the-knockout) say.

### The tell and the notice

A creature's tell is its wind-up's red. From the wind-up's first frame its eyes and its head round them burn red, at a third of full and rising to full at the release, and its eyes swell to 1.8 times. The tell's red sits at the head and eyes, where the shoulder camera keeps it in view at a common's stand-off, and the creature plays its blow's clip through it. Every page reads it from the engine's cast, so a page that joins mid-tell draws it. The page of the player it is aimed at counts it on that page's own clock, so the red goes out on the last tick a step out of reach still dodges the blow, and the strike plays straight on from there without waiting for the room. A flinch, the leash home and a flare cancel the cast, and the red goes out at once. Any hit in a common's tell cancels its bite and pushes it 0.6 m back on the room (`flinchShades` in `src/creatures/flinch.ts`).

A flame-biter stops on a body hit on its way to the lantern, at home and at the Pine. A common without that role keeps walking through an ordinary body hit, even before it notices a player. For 0.2 s it moves at 40% of its chosen pace, then regains the rest evenly over 0.2 s. It loses 0.18 s of travel at a steady pace. Further hits before 0.8 s knock it and light its embers without extending the slow. A head hit, a broken bite or one hit taking at least half its full health still stops it. A kill goes straight to its death.

A common cries out at most once in 1.8 s. Of several hurt together, the nearest in earshot whose voice is ready cries out alone. Its breath fades to silence at 20 m. A new common stirs with a short rush of air audible to 40 m, at most one in 0.8 s across the wave. Joining a night, coming back into view and restoring a room play no arrival. The flame-biter shares the common's breath and hurt cry and keeps its own entrance.

A thrower's throw breaks on a head hit, or on a body hit of at least a quarter of its health, at any moment of its wind-up. The break holds it 0.3 s, or 0.6 s on a body hit of half its health or a head hit of a quarter, as the flinch's shares weigh a head hit (`readFlinchSeconds` in `src/creatures/shadeHits.ts`). It also braces the thrower: its next wind-up goes through every hit but a kill. The brace ends when that wind-up ends, by its release or by its own drop. Any other hit in a wind-up leaves the throw going and holds the thrower nowhere. A kill stops any throw, since the engine ends a dead caster's cast. Outside a wind-up a thrower flinches by the same shares. `readHitReaction` in `src/creatures/shadeHits.ts` holds each kind's row.

A Deep shade's notice is the same red as a flash: as it turns to hunt a player, its eyes and head flare at once and fall back over 0.6 s. It plays once a hunt, from `ShadeNoticeTrait` in `src/night/shades.ts`, on every page that holds the shade when it notices, never on its way home. A page that first sees the shade after the notice ran plays none.

The body plays its kind's notice clip once. It throws its head up, then snaps it forward and down at the player as it readies to run. The body and the shot judge sample the same room clock. An established page sees the body near the start of the clip. A page that first sees it in progress joins the body at that frame and starts the flash and voice when it sees the notice. The recorded common, runner and thrower blend the notice with their gait over 0.1 s. The Warden switches into and out of the notice at the boundaries of its keyed shot zones. The room holds the creature on its spot for `deepNoticeHoldSeconds` in `src/deep/population.ts`, 0.4 s for each kind. It turns to face the player at its turn rate and then chases. A hit ends the hold at once, so the creature flinches or runs. A new target mid-chase holds no second time. A hit's clip plays over the notice's, and a blow ends it.

The red, its rise, the notice's 0.6 s and its 0.4 s hold are the game's first values, estimates for the Deep's play check. The red stays under the lowest bloom threshold of the night's looks, so it reads alike at every quality level, a cue under the art rule's parity.

The Ashen's tell differs, because its light is fire and it draws no eyes' card: its eyes are points set in its sockets. Its skull's crack brightens in the crack's orange rather than turning red, and its eyes brighten to full on the notice and the wind-up, the common's from three quarters of it and the other kinds' from a third. Its chest's split spreads over its whole crack and swells by up to 1.8 times, its core held to 1.6 so it stays orange. Aimed at the page's own player, its eyes draw over that player's body in the tell's red, since red eyes always mean a blow at the player. Its head's glows stay under the lowest bloom threshold, so the cue keeps its parity; the chest's swell, a look, passes it. Its hue is open, and it shares the amber row's coal, so the look loop judges whether the two meanings clash.

Each colour on a creature and on the player's screen means one thing:

| Colour                                                                                                                                                                                                     | Where                                                                         | Means                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Red, `(1, 0.045, 0.0015)`                                                                                                                                                                                  | A creature's eyes and head                                                    | A blow is coming, or it noticed you                |
| Red, `#e13838` and `#f96150`                                                                                                                                                                               | The engine's hurt flash and the arc toward the blow                           | A blow struck you                                  |
| Red-orange, 1.5 times                                                                                                                                                                                      | The hit marker's kill state at the crosshair                                  | Your hit killed                                    |
| Gold, `(1, 0.62, 0.12)`                                                                                                                                                                                    | The hit's embers on a weak spot, a creature's head                            | Your hit struck a weak spot                        |
| Orange ember, `(1, 0.32, 0.0015)`                                                                                                                                                                          | A creature's tears and its death's edge                                       | It is hurt, or dying                               |
| Cold blue-white, `#d6e6ff`                                                                                                                                                                                 | A creature's scar at rest                                                     | The light it stole                                 |
| Amber, `#ffcc96` and `#ff6a20`, the ward's `#ffa85a`                                                                                                                                                       | A lantern's and a lamp's light, an ember coal, and a ward's edge              | Safety, and the coal to pick up                    |
| Ashen fire, `(0.8, 0.13, 0)` round `(1.1, 0.33, 0.004)` with `(1.35, 0.7, 0.008)` at its heart, ember red `(0.55, 0.06, 0)` at its tips and `(0.75, 0.06, 0)` on the char beside it, eyes `(1, 0.7, 0.06)` | The Ashen's skull and chest crack, and its eyes on the tell                   | It is an Ashen, brighter as it notices or winds up |
| Runner green, `(0.3, 1, 0.02)` at the Ashen fire's light                                                                                                                                                   | The runner's skull, chest and eyes, its trail, and its burst's flash and ring | It is a runner, which bursts at the lantern        |
| The same green, `lanternHue`                                                                                                                                                                               | A flame-biter's skin, coat, eyes and fire                                     | It wants the lantern and bites it                  |

Green marks a creature that wants the lantern. A flame-biter wears the common's torn coat. Its skin and cloth are dark green. Its eyes, split, hands and the torn edges of its coat burn green. The green channel takes the strength of the common's red, so the green reads brighter. The body keeps its colour as it dies. A hit still flashes gold on a weak spot. The runner glows more brightly and trails sparks. `readLanternMark` in `src/creatures/ShadeHerd.tsx` marks the flame-biter in the first component of `shadeState`. The body and glow card read that mark in `src/creatures/ashenMaterials.ts` and `src/creatures/ashenGlow.ts`.

The tell's red and the hurt flash are one meaning on two sides of a blow, so a creature's red eyes and head, or a red flash on the player's own screen, always mean a blow at the player. The Ashen's chest burns a dimmer ember red at rest, a look and not the tell. The shape tells the two apart from the kill marker: a creature's eyes and head against four ticks at the crosshair.

### The thrower's brand

Through the wind-up the brand charges in the thrower's hand, drawn with the brand's own view in flight: its red core and a drawn halo round it. The flight's dark smoke stays off the hand, where it hid the glows. The charge stands 0.3 m off the palm toward the camera, so the hand never hides it, and short of any cover on that line, so a hand behind a trunk or a wall keeps it hidden. It grows from a quarter of the brand in flight at the wind-up's start to nine tenths at the release, so the throw reads as the same thing leaving the hand. Its core and halo are a pure ember orange, drawn and never left to the bloom, so every quality level shows the same.

At the release the brand leaves the hand as the engine's projectile, which every page draws with `SpellLook` and the same smoke, core, halo and wake, and bursts in red embers and shreds of shadow where it lands. A hit that breaks the throw puts the brand out in the hand, with no burst. A hit the throw goes on through flares the brand to 1.5 times its size and 2.5 times its light, back over 0.15 s, so the player sees the shot did not stop it. `brandCharge` in `src/creatures/casterCues.ts` holds the sizes and the light.

At 20 m the thrower stands a few pixels tall from the default camera, too small for the flare alone, so the shrugged hit is heard too. The thrower gasps its wind-up again in place of its hurt cry, which a hit that breaks the throw keeps. The room breaks a throw a step after it judges the shot, so every page plays the thrower's answer from the room's verdict, `ThrowHitEvent` in `src/creatures/flinch.ts`, and never from the cast it draws. The verdict names the cast its throw went on, so a brand the thrower starts in that cast's place does not flare. A break outranks a shrug in the same frame, and a kill sends no verdict: its death answers it.

A brand that hits a player stops the player's sprint for 0.6 s, and no other brand stops it again within 2 s. The sprint picks up again by itself while Shift stays held. `brandSprintStop` in `src/movement/sprint.ts` holds the two times.

### The runner

- **Its glow:** two green points stand clear of the brow as the runner approaches. The pull fades again at range so they stay small. The eyes and split pale at their hottest points, which take more of the Deep's night grade than the green at their edges, `readHuedFire` in `src/creatures/ashenGlow.ts`. The body burns at 2.6 times the common's light near and 4.5 times at range. The chest glow takes 1.2 times the usual size and 1.45 times the light, `glowLight` and `card` in `src/creatures/kinds.ts`. The split burns 23 cm along the cracks at rest and 32 cm at full heat. The coat and palms take 50% of the usual spill at rest and 80% at full heat. An edge of green along the shoulders, back and limbs broadens from 8 to 24 m. The split lights the ground and nearby bodies through the scene's light pool. It throws 8 candela on the run, rising to 18 over the fuse, `readRunnerCandela` in `src/creatures/runnerSwell.ts`. The split, edge and trail show even when no light slot is free.
- **Its trail:** green fire and sparks stream off its upper back as it runs, the brand's wake recut as short bright tongues added to the frame and larger sparks, `runnerTrail` in `src/effects/effectFiles.ts`. It gives off most per metre run and a little where it stands, so a sprinting runner draws a line of fire behind it. It is a cue, so every quality level draws it alike. `src/creatures/runnerTrail.ts` holds what the herd does with it.
- **Its swell:** planted at the lantern for its fuse, from the moment the room sets its `burstAtSeconds`, it rises into its swell, a crouch over its chest, and holds it, and its trail goes out. Its 0.3 s rise fades in and out over 0.05 s, so it covers the body whole while the loops under it change to the crouch, `readRiseFade` in `src/weapons/ashenRecords.ts`. Its heat rises over the fuse, so its green burns brighter and the glow off its chest grows to 2.8 times its size, `src/creatures/runnerSwell.ts`. A rising tone climbs about an octave from the plant to the burst: the common's strain in five overlapping plays, each higher and louder, `src/creatures/runnerSwellTone.ts`. Each plays as the fuse reaches it, read on the room's clock, so a room that stops holds the tone. A page that sees the plant late starts at the step in force and plays none once the fuse ran.
- **Its burst:** each page plays it from the room's `RunnerBurstEvent`, a cosmetic event on the siege, where the runner stood, `src/creatures/RunnerBursts.tsx`. Every page hears every siege's bursts, and plays one within 60 m of its camera, the creatures' own reach, `burstSeenReach` in `src/room.ts`. A runner the room takes whole goes at once where the page last read no more than 0.25 s left on its fuse. Any other holds the pose it last drew for the quarter second it lingers. A page catching up skips a burst if its ring's room time has passed or a ring it drew nearby is still showing. A page far behind or with its tab hidden may also drop the event. The flame's drop reaches the page either way. A runner the room takes with no event, as at dawn or as a night its burst ends takes the rest, goes with no burst.
- **Its flash and ring:** a green flash, `runnerFlash`, four times a hit's size and held two and a half times as long, opens it. Green embers pour up from its chest with its body's shreds, and a ring of green sparks spreads flat just over the grass, `playRunnerBurst` in `src/effects/shadeBursts.ts`. Its slowest spark goes 2.75 m, past the post from the farthest a runner plants, 2 m out. A runner pushed beyond its planting range plays a farther ring. Each page measures its burst's place against the post of the siege the event names, `runnerRings` in `src/effects/effectFiles.ts`. The largest ring's slowest, shortest-lived sparks go 21 m, past the test's cautious count of a night's runners packed in a line, and a runner pushed past that may see it end short of the post. A runner killed before its burst dies as a common does, its death's edge and embers green, with no ring.
- **Its call:** it calls as it first shows on its run, so a player hears it before seeing it, as [the voices](#the-voices) say. A page that catches up on it, as the page joins or the runner comes into view, or first sees it planted, plays no call.

[The scene's lineup](../scene/forest-edge.md) stands the runner for its stills and runs it for its cost profile.

### The voices

The common Ashen, the thrower and the heavy each have six voices: a breath now and then, a call as it notices a player, its wind-up, its blow, a cry when a hit hurts it and a death cry. A watcher says nothing. Each voice is a burnt man's, a file of the library's `creatures/` pack: the common Ashen's `ashen-` files, the thrower's lighter and higher `thrower-` files and the heavy's lower `heavy-` files. The runner says the common's, pitched up by 1.15, but for its call, the thrower's shriek pitched up by 1.35, shorter and higher than every other kind's call, and heard to 60 m. The pack's recipes say how each was made. Each plays once through the engine's one-shot on the effects bus.

Every voice but the death cry comes from the creature's mouth and follows the creature while it sounds, so a player hears where a running creature is now. It follows the creature's place as the engine streams it, so for the third of a second a hit's stagger throws the body up to 0.75 m out and back, the voice stays where the creature stands. The death cry plays from the point where the creature fell, since the creature is gone by the time its death is heard. `src/creatures/shadeVoices.ts` holds each file, its level and how far it carries.

Every page plays a voice from what it already reads of the creature, as the herd draws it. The call plays with the notice's flash, once a hunt, and the wind-up's with the first frame of the tell the page sees. The blow's plays as the room lands the blow, struck or missed, so a cancelled wind-up sounds no blow. The death cry plays on every page within its reach, beside the shooter's own kill sound.

A creature has one mouth, so it says one voice at a time. The voices rank from the lightest: breath, call, wind-up, the thrower's shrug, hurt, blow and death. A voice as weighty as the one the creature says, or weightier, cuts that one off and takes its place, and a lighter one is dropped. So a thrower's shrug starts its gasp over rather than sounding over its wind-up. A hit that staggers a creature stops its voice, and a hurt or a death stops it even when the cap drops the cry itself. A creature the room takes with no death, such as a runner at its burst, takes its voice with it.

A herd draws a hundred creatures, so a page sounds at most six voices at once, the nearest first, and drops a new one while six still sound, unless its own creature's voice gives the place up. At most three of them are breaths and two are one kind's one voice, so a pack that notices together calls as two. A voice the engine ends early, such as one whose creature ran past its reach, gives its place back. The six are the game's own count, and the engine's concurrency holds each creature to one voice. Each level, reach and cap is provisional, for the Deep's play check.

### The night's sounds

A ward night and a home night's arrival are heard on every page, from the siege's records every page holds. `src/sound/wardNight.ts` reads the cues each record owes frame by frame and `src/sound/WardNightSounds.tsx` plays them. `src/sound/arrivalSounds.tsx` reads and plays the arrival's. A page plays only what changes while it watches: a page that joins mid-night hears no bell, wave or warning that came before, and the Pine's event sounds none of them. Each file is CC0, by its row in the library's catalog:

| Cue           | When                                                                    | Where                                   | File, pitch                                          |
| ------------- | ----------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------- |
| The bell      | A new siege reaches the page after its welcome, within 10 s of its bell | The lantern, heard to 70 m              | `dark-forest/night-warning.mp3` at 1.5               |
| The offer     | A place is offered to a home's waiting ring, once for each offer        | The lantern, heard to 70 m              | `dark-forest/night-warning.mp3` at 1.5, struck twice |
| A wave        | The wave's first creature comes out                                     | Its side's mouth, 20 m past the rim     | `creatures/ashen-roar.mp3` at 0.85                   |
| A side        | The first creature of the stream's next side comes out                  | That side's mouth, 20 m past the rim    | `creatures/ashen-roar.mp3` at 0.95, quieter          |
| A blow        | A heavy's blow on the ward lands                                        | The rim, between the post and the heavy | `creatures/brute-slam.mp3` at 0.75                   |
| The low flame | The flame falls under a quarter of full                                 | The lantern, heard to 45 m              | `dark-forest/lantern-gutter.mp3` at 0.55             |
| Held          | The last creature of the last wave falls                                | Everywhere, on the interface bus        | `dark-forest/night-warning.mp3` at 2, struck twice   |
| Lost          | The night is lost                                                       | Everywhere, on the interface bus        | `dark-forest/nightfall-toll.mp3` at 0.75             |
| The strike    | A home night's bell, under the bell's toll                              | The lantern, heard to 90 m              | `holdfast/thunder.mp3` at 0.55                       |
| The swell     | From the drain to the ground's settle, sinking to a bed                 | The lantern, one loop, to 90 m          | `music/dread-drone.mp3`                              |
| The rise      | The wall sets out of the ground                                         | The lantern, heard to 90 m              | `dark-forest/deep-entry.mp3` at 0.7                  |
| The fall      | A home night ends and its wall sinks                                    | The lantern, heard to 90 m              | `dark-forest/deep-entry.mp3` at 0.6                  |

Every page strikes the bell when the room's siege reaches it, the ringer's included, one round trip after the press. So a refused ring strikes no bell, and the night's refusal line tells the player why. The nights the room's welcome brings, at a join, a rejoin or a resync, were there before the page and strike none, as the engine's `WelcomesTrait` counts them. A thrown flare sounds nothing. The low flame warns again only once the flame has risen past 40% of full. A held or lost night is heard by the players on its list and its lantern's group, as its result card shows it.

Each cue counts in a voice limit of its own, `src/sound/wardCues.ts`: two bells, four lane mouths, two low flames and one end at once, and three heavies' blows at most one each 0.12 s. A blow the page's clock passed more than 0.5 s ago, such as after a stalled frame, sounds nothing.

Every level is measured by `ffmpeg`'s `ebur128` read of each file at its pitch. No cue's loudest 400 ms as played is over the revolver's whole shot, about -23.6 LUFS. The levels are provisional, for the play check.

### The commons' beat

Every common that bites a player keeps one beat, whoever hunts with it, so a crowd stays readable. `src/night/beat.ts` holds it, and its numbers are guesses for the play check. It rations a crowd's bites as Dishonored 2's melee slots, God of War's attack tokens and Vermintide's and Darktide's slots do:

- **The turns:** each player's character carries a tell clock, `TellClockTrait`, from its spawn, which hands out turns to bite that player. A common holds a turn from its pick through its run in, its tell and its release. Two commons hold one at once, three from tier 3. A common's tier is its night's tier, or in the Deep the tier of the area it spawned in.
- **The stagger and the sides:** turns go out 0.4 s apart, and no tell starts sooner than 0.4 s after the last began, so three of tier 3's 0.9 s tells can overlap. A turn goes only to a common 70 degrees or more round the player from every other holder, so two bites come from two sides. The places below stand 20 degrees apart, so two four apart count as two sides even as they sway, and a third turn finds a side.
- **The pick:** a turn goes to the nearest ready common within 5.5 m of the player that is not flinching, so one running in from farther takes its place first. It goes to one in its notice's pause only where no other is ready, and passes on as soon as one is. A common that has stood on its place half a second, on its bearing and within a metre of its place's point, feints as it is picked. If a recoil would cover that feint, the clock lets another take the turn until the recoil ends. One still walking round or in to its place does not. During the 0.3 s feint its head turns with the flash of its eyes and head. The room judges shots against that pose. Its tell waits for the feint to end. It brakes from 4 m and plants at 1.6 m, then tells. The brake slows its closing on top of the player's own pace away, so it still plants on a player who backs off. A turn held 3 s with no tell passes on.
- **The front:** a common that has bitten, or stands within 3.6 m, waits at its plant and never walks out to a place, so its player meets the next bite from where the last one came. The front holds as many as may hold a turn at once and 2 more, `gatherPressing`, so a crowd never pins its player. A full front takes every turn. Once one falls or is left behind past 5.5 m, the next turn goes to a common waiting on a place, which comes in, half-rearing first if it stood on its place. One already in front gives its spot up to another only where that one stands 1.5 m nearer.
- **The places:** any other common with no turn holds a place on a ring 4.5 m round the player, out past the brake, stepping along the ring to it at 1.5 m/s. The places spread round the player: the first at the player's back, then the front, the sides and between, each new one as far round from the others as it can be. Each common takes the nearest of the next free places, and one whose way round runs into something turns and goes the other way after 0.2 s with no headway. On its place it sways 0.35 m either way along the ring and back every 2.4 s, so none stands still. It walks faster the farther its place is ahead of it, and faster again the farther it stands past its ring from the player, `readWaitSpeed`. So one on a ring farther out sways at the sway's pace. Past the ring's 18 places, the rest wait on rings 1.5 m farther out, and move in as a nearer place frees.
- **The tell:** a common tells 1.0 s at tiers 1 and 2 and 0.9 s at tiers 3 and 4, and rests 1.8 s after its bite. It lunges at its release and keeps its way through the lunge's first 0.3 s, then waits at its plant. A hit in the tell cancels it, pushes it back and frees its turn.
- **The knobs:** the night knobs' `beat` sets the turns at once, the tier from which they widen, the stagger and the sides. With one turn at a time, a new tell starts no sooner than its tier's spacing after the last one began, 1.6, 1.2, 1.0 and 0.9 s at tiers 1 to 4, and never before it ended.

A hunt hands its common to the beat with `huntOnBeat`, as the Deep's hunt and a home night's hunter do. A common whose own rule steers its chase, such as a ward night's, still takes its turn on the clock, plants before it tells, walks on through its tell and lunges. A heavy and a thrower keep no turn, and a building piece carries no clock.

### The night's end

A night is held or lost. A room restart settles an unfinished night as interrupted. `src/night/siege.ts` says which end a night met, and `src/night/settlement.ts` pays it and records the result:

- **Held:** the last wave falls with the flame burning. A rising night raises the lantern a level, spends its stake, its boost and its spark (M-36), and pays the night's whole authored pot. A replay raises nothing and pays half of it, rounded down (N2-22). Each member on the list wins that pay whole and each helper a quarter of it, as [the pot](#the-pot) says.
- **Interrupted:** a room restart ends an unfinished home night, as does the backstop 40 minutes after its bell. Everything put in goes back: the stake and the boost return and the lantern keeps its level, and no pot, drop or rise is paid. The siege's stage reads `Retreat`. The Pine's event ends at the dawn, as [the Pine](pine.md) says.
- **Lost:** the creatures drain the flame, or every defender is down. The pot and the boost are lost, and a tenth of the stake is kept, the rest given back. The lantern stays lit, and from the night to level 4 the bell rests 5 minutes, as [the card and the rest](#the-window) say.

A held rise raises the lantern whoever on the list fought, so an idle or absent member's hold still climbs. The spark stays the group's until a held rise spends it, so no other end takes it.

Each home night keeps one record from its bell, `NightRecordTrait` in `src/night/record.ts`, on its siege and the room's alone. It holds the night's id, whether it rises, whether the home opened it, the pot fixed at the bell, the list with each player's role, who staked what, and its outcome: running, held, lost or interrupted. It holds each player's embers as `deposits` and their materials as `sources`, in the order they were put in. A record with neither, such as one the world's clock rang, reads its staker as the one who paid. Its outcome turns held as the last wave falls, before the settlement. Settlement reads only the record, so a restart pays each night once, as its record says it ended.

The world's record, `ledgerSave` under `kits.night.ledger`, keeps every night's record. The next room settles a night still running as interrupted, and pays one held before its settlement as held. A restart inside the same night puts each world-clock siege back as it ended, so the bench's and the playtest's world-clock bells start no second siege. A bell's own dusk is over once its room restarts, so nothing puts it back. Its bell rings again under [the day's holds](#the-bell) and any lost night's [rest](#the-window), both of which the group's record keeps across the restart.

A night on the wall's cycle, as the live world runs, is numbered by the nights since the Unix epoch, `readWallNight` in `src/night/night.plugin.ts`, so every room gives a night the same number. A scene that runs its own clock counts its nights from one.

#### The pot

A held home night pays its authored pot, `readNightPot` in `src/night/table.ts`: one number a night and difficulty in the table's `pot`, the same whatever the list's length. The bell writes it on the record. A runner that bursts or a kill that never happens does not shrink it. The table holds the pots the kills filled before the stream, the design's reference pots, which the economy run moves:

| Night to | 2   | 3   | 4   | 5   | 6   | 7   | 8   | 9   | 10  | 11  | 12  |
| -------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard | 34  | 41  | 45  | 57  | 65  | 78  | 84  | 88  | 104 | 113 | 119 |
| Hard     | 46  | 53  | 63  | 73  | 81  | 96  | 104 | 110 | 128 | 137 | 145 |
| Extreme  | 54  | 61  | 69  | 85  | 93  | 110 | 118 | 126 | 146 | 157 | 165 |

Every member on the list wins the pot whole, an idle, down or offline one included, and every helper on it a quarter of a member's pay, rounded down, `readHelperPay` in `src/night/record.ts`, with no limit a day. A replay halves both. A level's first drop pays the members alone. A player away at the settlement is owed the pay. So a night to level 5 held at standard pays each member 57 ember, alone or with seven others, and each helper 14.

A defender is active in a wave with one hit that takes health from a creature of the night, by a gun or any other source, a banked ember or a revive (N2-23). Each act marks the wave it falls in, a wave's gap counting as that wave's, in the activity record's wave mask, `src/night/activity.ts`. The board reads it, and a home night's pay does not. The Pine's event counts the same acts in 30 s windows from the same module.

#### The board

At its end a home night ranks its defenders in the Pine's three columns, with no pay, as [the Pine's board](pine.md#the-board) ranks them, but its embers column counts every ember a defender picks up, one into a full flame too, where the Pine counts the flame restored. The plate shows them in its list, and no board stands after the plate. The columns reach the listed players alone, as each row's embers picked up and the columns it leads, on the plate's result, `NightResultTrait`.

#### The standings

The night's plate and the Pine's card lay out a fight's board by one rule, `src/hud/standings.ts`, so the two read as one family:

- **A player alone** reads their own damage, embers picked up and revives as three numbers, and no table.
- **Two or more** read a table, the player's own line lit as "You" and a crown on each column's leader. The night's list has one row a player, since a night lists at most 8. The Pine's card has one ranked column a number, since the Pine can count 100.
- **Nothing lingers.** The board shows on the end screen and goes with it. The Pine's card shows no standings for a fight nobody scored in, and a night's list shows its zeros.

#### The materials

[A player's materials](gathering.md#a-players-materials), which `src/night/materials.ts` re-exports, and [a rise's cost](gathering.md#a-rises-cost), pay every end. The embers of a stake back, a pot's share or a drop go into the bank at once, and what a full bag cannot take of the rest stays owed until it has room. A player away when the night settles is owed on the world's ledger, and on the player's own record once back. A member away at the hold is owed the night's drop too, with the night's level and its record's id, and paid on return.

A level's drop pays each member on a held night's list once, the first time that player holds a night of that level (B-01, M-40), a rising night or a repeat. A night of a level the player had pays no drop. The night's record of a player, `rewardsSave` under `kits.night.rewards`, keeps the levels whose drop paid the player and what is owed. It is kept in the player's record in each world, beside the bag and the bank it pays into, as [the bag in each world](gathering.md#the-bag-in-each-world) says.

Version 4 of the record drops the rolling 20 hours of drops a version 1 to 3 record kept, and marks no level paid, so a player before launch may be paid a level's drop once more. Version 5 adds the thank-yous' moments, none for an older record. Version 6 added the Pine's last full cache. Version 9 drops any stone a record owed, since stone left the economy. Version 10 drops the Pine's stamp, since every win there pays its share, and adds the rolled items a player is owed, none for an older record. Version 12 drops the thank-yous' moments, since a helper wins a quarter of the pot with no limit a day.

Version 4 of the ledger adds each night in flight's wave masks, every wave to an older record's last marked, its late enrolments, and the host group's members, so a restart whose lantern is gone still tells a helper from the host. Version 3 of the ledger gives each owed drop the level whose row drops the same, and level 0, which pays whole, where none does. Version 7 keeps one record a night: each night in flight of an older ledger settles as interrupted, its stake back and no pot, and each ended night becomes a settled record. Version 8 adds each night's boost, none for an older record. Version 9 drops what a lost night's staker owed for repairs, the pieces a night broke still to put back, and each night's breaches, since no piece holds health.

### The keys

| Key | Order                                                                  |
| --- | ---------------------------------------------------------------------- |
| N   | Ask to join an open home night from inside its circle, before its bell |

On a phone each order has a button, which shows only where the order could do something. Bell shows at any hour inside the light of a lit home lantern whose bell is the player's, where a ring would call a night now. It never shows while its bell rests, its night runs, its last night waits to settle or its column draws back, the first bell's 2 bandages are not made, or the day's holds keep every night it could call.

Ask to join shows at any hour inside the circle of another home that has rung its first bell, whose night is open and not yet rung, for a player its card does not hold. A helper taken off still sees it, since no page learns who was taken off, and the room refuses the press `removed`. None shows while the hammer or the lantern is in hand. `listTouchOrders` in `src/night/touchOrders.ts` holds the rule, and the room still judges each order.

A refused order shows its reason on the HUD for 3 s, an estimate a play check tunes, whether a key or a touch button sent it, from one table of lines a command in `src/lantern/lines.ts`.

## The bench of sieges

The scene `night-bench` runs a world's whole night: 20 fixture lanterns 60 m apart, every bell rung as the window opens, the flames held, each lantern at level 11 so each night is the top one. A room's bots walk to a lantern each, hold their posts and fire the gun `BENCH_GUN` names, the revolver each player starts with where it names none. A bell the world's clock rings lists the home's planter wherever they stand and the home's members inside its circle. Then it lists each player of none of the homes that start a night with it whose nearest circle it is among them, until eight, `readClockLists` in `src/night/list.ts`. A player on a running night's list takes no place on another, but for a planter whose own bell rings. So a bot that reaches its post after the bell does not defend that night, and the planter can take the eighth place of a full circle. A home whose planter has no character in the room rings none, and a fixture, with no planter, lists its circle alone. Its environment sets it:

| Setting             | What it sets                                                    | Default  |
| ------------------- | --------------------------------------------------------------- | -------- |
| `NIGHT_SIEGES`      | The lanterns, and so the sieges at once                         | 20       |
| `NIGHT_LEVEL`       | Every lantern's group's level                                   | 11       |
| `NIGHT_HOLD_FLAMES` | `0` lets the creatures drain the flames                         | held     |
| `NIGHT_DEFEND`      | `1` kills every creature as it comes out, so each night is held | off      |
| `NIGHT_START`       | `night` opens at the night's start, the bells held for the bots | the dusk |
| `NIGHT_DEFENDERS`   | The bots the held bells wait for, needed with `NIGHT_START`     | none     |
| `BENCH_GUN`         | The gun every bot holds and fires, such as `blackwood-revolver` | revolver |

`SCENE_GAME_MAP=forest-edge spawnite simulate --scene night-bench --seconds 150 --profile` times each system at the peak. With `NIGHT_SIEGES=1 NIGHT_LEVEL=1`, `NIGHT_DEFEND=1` runs one night to its hold and `NIGHT_HOLD_FLAMES=0` to its loss, and a `--until` on the siege's `stage` and `isSettled` dumps its settlement. A room's bench runs it with `spawnite play bench bench/night.json`, whose rooms file names the scene: 20 sieges and 20 bots, 80 s to settle and 90 s measured.

`spawnite play bench bench/heaviest-night.json` runs the heaviest night: 20 and 100 bots on 20 sieges, each with the blackwood revolver, opened at the night's start. With 100 bots each siege has five defenders. With `NIGHT_START=night` no bell rings until the room holds `NIGHT_DEFENDERS` bots and each stands at its lantern's post, or the bell's window has 10 s left, so the bell lists each bot. Before it holds the bells it stands each lantern on floor a route joins to the Pine, and takes away one with no such floor within 24 m, such as the three the forest edge's grid puts in the lake, so their bots take the other lanterns. The scene's `enrolled` gauge counts the defenders every siege listed.

A bot with `BENCH_GUN` fires through the room's own shot at the gun's cycle while the room counts a round in the gun, as the page's trigger does, through the scene bot's `canFire`. It starts its reload once the room counts the gun empty, as a page's quick hand does. With `BENCH_DRY_FIRE=1` it fires through each reload instead, as the bench did before, and the room refuses each such shot with the rule `ammo`. The scene's `shotsJudged` and `shotHits` counters give the shots the room judged and their hits. `bench/heaviest-night.baseline.md` keeps the rows with the load each ran under.

The scene `hundred-bench` runs the same night at a world's limit: a hundred bots spread over the forest edge, each planting a lantern at its home. Each room holds its phase, day, dusk or night, and by night the game's siege bench rings `BENCH_SIEGES` of the planted lanterns. A page shares the setting as `?benchSieges=`, since a page composes the same step as its room.

The land rules hold about 40 solo homes inside the forest edge's line, so a spread room's bots plant few: 11 of 100 in one run. With `BENCH_HOMES=1`, while the lanterns fall short of `BENCH_SIEGES` in the bell, the bench plants a home for each player who holds none. Each goes in a group of its own on `placeBenchHomes` in `src/night/benchPlaces.ts`, nearest the Pine first. That is a grid of triangles 41 m apart inside the line and out of the plaza, so no two top lights touch until the bell moves a home onto joined floor.

On a map whose grid holds 100 places clear of the plaza's land and the roads, the valley with 640, the bench keeps to those, since a home on either lights the Pine's roads where its waves come out. The forest edge's grid holds 69, so there it skips the roads, as the fixtures of `night-bench` do, and the Pine's bench runs on the valley. Both skip the strangers' gaps, so a bench's homes stand denser than players can plant them. With default assignments, a bot walks to the lantern it planted before any other.

| Setting               | What it sets                                                   | Default        |
| --------------------- | -------------------------------------------------------------- | -------------- |
| `BENCH_SIEGES`        | The planted lanterns rung a night, each at level 11            | no siege bench |
| `BENCH_HOMES`         | `1` plants the homes the players lack, up to `BENCH_SIEGES`    | off            |
| `BENCH_SPAWN`         | Where every character spawns, as `x,y,z`, such as a bot's home | the spawn      |
| `BENCH_LOADED`        | `1` fills each gun a character holds on every step             | off            |
| `BENCH_TIERS`         | `1` puts a revolver or long gun tier in each player's hand     | off            |
| `BENCH_PINE`          | Bots `Bot 1` to `Bot n` at the Pine's plaza, and the Pine rung | no Pine bench  |
| `BENCH_PINE_BOSS`     | With `BENCH_PINE`, `1` takes the Pine to its last round        | off            |
| `BENCH_DEEP`          | Bots in the Deep after the Pine's bots, or from Bot 1          | none           |
| `BENCH_DEEP_PARTY`    | Bots per Deep party                                            | 1              |
| `BENCH_DEEP_BANDS`    | Deep band or inclusive range, such as 2 or 1-3                 | 1-4            |
| `BENCH_DEEP_WALK`     | `hunt` sends the Deep's bots camp to camp                      | travel         |
| `BENCH_GUN`           | The gun defenders and Deep bots fire                           | revolver       |
| `BENCH_DRY_FIRE`      | `1` makes defenders and Deep bots fire through reloads         | off            |
| `BENCH_COAL_TAKE`     | The share of the Deep's coals the bots may take, 0 for none    | 0.8            |
| `NIGHT_DEFENDERS`     | With `BENCH_PINE`, the bots the held bells wait for at posts   | none           |
| `BENCH_EMBER_RUNNERS` | With `BENCH_PINE`, the Pine's bots kept at an ember drop       | none           |
| `BENCH_EMBER_TAKE`    | The share of landed ember drops the bots may take, 0 for none  | 0              |
| `BENCH_GAUGES`        | `0` reads only the lean gauges, every 5 s, and takes no census | every gauge    |
| `BENCH_IDLE`          | `1` stands the bots at their posts, listed, killing nothing    | off            |
| `BENCH_LEVEL`         | The level the siege bench's homes stand at, 1 to 11            | 11             |

`BENCH_PINE_BOSS=1` runs the Pine at its heaviest. Once every one of its `BENCH_PINE` bots has joined, the bench takes its own Pine's event to the boss through the Play tools' boss step. The last round then runs on its own clock: the Warden stands at the tree while the round's two waves stand at the alive cap. The bench marks the whole crowd active as it calls the Warden, so the round is sized for all of them. Its bots fire at the nearest creature, the Warden included, and what they land on it counts toward its meters as a player's does.

The bots stand round the trunk, with the first inside the Warden's slam reach. The room keeps them up with `ROOM_INVULNERABLE=1`. Each bot reads `BENCH_PINE_BOSS` from its own environment, which a rooms file's `env` reaches too. `bench/pine-boss.json` runs it with 100 bots on the valley, looped. The timeline adds `pineBoss`, 1 while the boss stands, `pineBossKneels` and `projectiles`, the throwers' brands in flight. `pineSlams` counts the slams the boss released, and `pineSlamsAtLoad` those with a brand in flight and three quarters of the Pine's alive cap standing on the release's step. `pineSlamCreatures` and `pineSlamBrands` hold both counts at the last release, so a window opens on the release before it. With `BENCH_GAUGES=0` the row reads none of these.

`BENCH_LOADED=1` is for a crowd's stress row, as `spawnite play profile --crowd` stands one: a crowd client sends no reload, so the room keeps its gun loaded. A page shares it as `?benchLoaded=1`, since a page composes the same step as its room. A row under it skips the reload's commands and the bag's work, so it is named apart from a row of players who reload.

A bench bot of the Deep's, or a hunter, takes the Deep's [ember coals](deep.md#the-ember-coal) as players do. A bot at the Pine or at a home holds its post, as a player on a post does. `BENCH_COAL_TAKE` picks a share of the coals by each coal's spot, the same answer on every bot, so the bench lays down the coals a night of players leaves rather than every coal. The bot walks to the nearest picked coal within 25 m once no living shade stands within 12 m, and goes back to its walk. It presses E on a picked coal the room chooses for it, as the page's key does. It leaves a coal it has walked to, or pressed, for 10 s, such as one a full bag refuses.

The 12 m is a distance, not a read of what chases the bot: which shade chases whom is the room's alone, and a bot's copy of the world never holds it. So a bot takes a coal once the fight on it is over, with a quiet camp 40 m off or not, as a player does. A gate at the revolver's 50 m range would leave nearly every coal in the Deep, where camps stand that close to most of a walk.

The three numbers are estimates of what players do, from no playtest:

- **0.8 of the coals picked.** A coal is ember, the night's fuel, and lies where the player's own kill fell. The 0.2 left stands for the coals of a fight a player fled, and of a party whose members each leave one. The share picks the coals a bot may take, so it is a ceiling. On the launch box the standing Interacts fell about 60%, levelling near 1,270 against 3,220. That reads as about 0.6 of the coals taken, an estimate, since the bots also woke fewer shades and so fewer coals dropped. A bot walks to a picked coal only out of a fight, and presses one the room chooses at its feet whenever it stands there.
- **25 m.** Half the revolver's 50 m range: the coals of a fight at middle distance, not a far camp's.
- **12 m.** The engine bot's distance for strafing a target: the fight on the bot is over.

`BENCH_EMBER_TAKE` does the same for the [ember drops](#the-embers-and-the-flare) of the Pine and the homes, off by default so earlier rows still compare. A bot at a post or at the Pine walks to the nearest landed drop the share picks within 20 m, once no living shade stands within 12 m, and the room takes it at the bot's feet as it takes a runner's. A bot walks its pocket home to its night's lantern once it holds three, or once no picked drop lies near. It leaves a drop it walked to for 10 s, such as one of a night it runs for no one. Without it no bot takes an ember, so the drops lie near the room's cap and the embers' step on `vworst` is a ceiling. The 20 m is an estimate: a night's drops land 4 to 8 m past its rim, so a defender reaches its own night's drops from the post. `bench/vworst.env` leaves it unset, and a fleet row names the share it ran.

The timeline's `interacts` gauge reads the Interacts standing, each a sphere query a step, and its `coals` gauge the coals lying, unravelling ones among them.

A row taken while the bots took no coals and fired through each reload reads two costs the bots alone made. Measured on the launch box on `vworst`, the room's Interacts climbed about 200 a minute from its fourth minute, nearly all lying coals, and the bots sent about 42 refused shots a second. Such a row compares with a newer one only beside a bridging row of the same head on the old bench. The Deep's bots now also stop for coals, so the Deep's load moves a little beside the Interacts, and the bridging row shows how much.

The old bench is `BENCH_COAL_TAKE=0` with `BENCH_DRY_FIRE=1`, set where the bench reads its settings:

- **On the fleet,** in the room's and the bots' environment after `bench/vworst.env`, whose own line they replace.
- **With `spawnite play bench`,** through `bench/worst-bridge.json`, since a rooms file's environment wins over the shell's.

`BENCH_TIERS=1` hands each player the next of the nine revolver and long gun tiers, in the order the bench first meets them, so a crowd's row holds the mixed guns a match holds. Another player's gun draws one batch for each of its parts and looks, so a row with one gun alone reads fewer draws than a match. A page shares it as `?benchTiers=1`.

`spawnite play bench bench/hundred.json` runs the five rooms: day with the bots wandering, then day, dusk and night with them at home, and `night-bells-100-ward`, which rings a hundred ward nights at the night's bell. That room spreads no bots and names `BENCH_HOMES=1`: the bench plants every home, and each bot walks to its post, one defender a night. `bench/hundred-page.json` keeps a room of 99 bots open for 20 minutes, by day and at a post by night. A page joins it as the hundredth player: build the game, serve it with `vite preview`, and run `spawnite play profile --url` on `?room=ws://localhost:<the room's port>&scene=hundred-bench&benchSieges=20`.

With `BENCH_PINE`, alone or beside `BENCH_SIEGES`, the bench rings the Pine's bell as the night's window opens, through the Play tools' own ring in `src/devtools/pine.ts`, its ringer one of the Pine's bots. Those bots stand on a ring 14 m round the trunk, inside the event's ward, hold no post and plant no home. By default the first `BENCH_SIEGES` home bots lead a home each, and later home bots join them in turn. You can [assign different home rosters and day workers](#assigned-home-rosters-and-day-workers). Every other bell waits until the Pine's gather has the home bell's 9 s lead left, so the first waves open together, the Pine's cutting the homes where they pass the bound beside its share. `NIGHT_DEFENDERS` holds them further, until that many bots stand at their posts, the Pine's and the Deep's apart.

With `BENCH_DEEP`, the next n bots go into the Deep after the Pine's bots. Without a Pine, they start at Bot 1. They hold no post and plant no home. The home bots come after them. Leave `BENCH_HUNTERS` unset because it also assigns bots to hunt.

By default, Deep bots travel alone. With `BENCH_DEEP_WALK=hunt` they clear the camps they wake, as the hunter of [the hundred bench](../scene/hundred-bench.md) does. Set `BENCH_DEEP_PARTY=3` to group consecutive bots. The last party can be smaller, and party members follow their leader.

Set `BENCH_DEEP_BANDS=1-3` to draw each party's destinations in one of the first three bands. The selected bands share parties by their camp ceilings. Without a selection, all four bands share them. Without ceilings, the bench assigns the bands in turn.

### Assigned home rosters and day workers

Use `BENCH_DAY` to seat the last bots as day workers. Set `MAX_PLAYERS` to the total bot count in the room and bot processes. Day workers never plant, defend a home or fire their guns. They walk to separate areas inside the valley's line, clear of lantern light, and keep walking there.

If a worker's sector has no clear spot in its first 64 draws, the worker widens its search in three steps. If all draws fail, it favors walkable ground and picks a spot with the fewest nearby wards among spots in the same ground category. The room prints `BENCH_DAY start` after the workers report their first destinations. The line counts how many widened their search and how many used fallback.

Use `BENCH_HOME_DEFENDERS=1,1,2` to give the first two homes one defender each and the third two. The first home bots each lead a home. The bench fills the extra places in home order and holds the bells until the defenders arrive. The list repeats for more homes. After processing player orders, the clock checks the assigned rosters and the room's available places for the full set of bells. Leave `BENCH_HUNTERS`, `BOT_SPREAD`, `BOT_BUILD` and `BOT_PLACES` unset for assigned rows because they replace the walk to the post.

Use `BENCH_LEVELS=6,7,8,9` to set the level each home's night rises to, in home order. The list repeats for more homes. This setting takes the place of `BENCH_LEVEL`, which sets the level the homes rise from.

### Typical-night cases

The rooms file `bench/typical-night.json` defines the fleet's calibrated 100-seat case as `t100`, two scaled cases as `t60` and `t30`, and a lighter 100-seat case as `l100`. The lighter case runs four home sieges and Deep parties without a Pine event.

All four use double-action revolvers and set `BOT_SKILL` to 5 s reaction time, 0.2 s tracking time, and 0.035 rad aim spread. Deep bots travel in pairs across bands 2 and 3. An odd bot travels alone. The cases with a Pine event set `BENCH_PINE_STREAM_FIRE=5` to size its stream for five seconds of counted fire.

Run one case from `games/last-light`.

```sh
spawnite play bench bench/typical-night.json --room t100
```

The rooms file passes the shared `MAX_PLAYERS` count to the room and bot processes. Read `alive` for siege creatures, `deepBodies` for the Deep and `enrolled` for the defenders on the home lists.

### Room bounds, the wave limit and the Pine's hold

Set these variables in the bench room's environment or the rooms file's `env`. An unset variable uses the game's default. The bench rejects values outside these ranges before starting.

| Setting                  | Range                                       | Default |
| ------------------------ | ------------------------------------------- | ------- |
| `BENCH_ALIVE_BOUND`      | 100 to 200 siege creatures                  | 125     |
| `BENCH_DEEP_BODY_BOUND`  | 100 to 260 Deep creatures, in whole numbers | 260     |
| `BENCH_DEEP_SLEEP_REACH` | 80 to 90 m                                  | 90 m    |
| `BENCH_WAVE_LIMIT`       | 1                                           | unset   |
| `BENCH_RING_IN_PINE`     | 1                                           | unset   |

A bench room's idle bots stand in waves that never end, so every bench room turns [the wave's time limit](#the-waves) off, whichever scene builds it. `BENCH_WAVE_LIMIT=1` keeps it, for a row that measures nights lost to it.

`BENCH_RING_IN_PINE=1` lets the bench's own rings start homes inside the Pine's fight: its first rings, the calls of a loop and the sweep's ring. Each is admitted as it is outside the fight: a ring with an assigned roster where it fits under the bound, and the capacity bench's plain bells past the bound, as they always ring. Unset, the fight holds them as it holds a player's ring, so a looped row keeps no home night that ends once the Pine's first wave opens. A player's ring and the Play tools stay held either way, and the Pine's first wave still cuts the homes. Only the room reads it.

Use `l100` for 100-seat rows at the lower bounds. Its assigned homes fit both siege budgets. The full `t100` roster with the Pine needs 132 siege slots, so its rooms file sets `BENCH_ALIVE_BOUND=150`.

```sh
BENCH_ALIVE_BOUND=120 BENCH_DEEP_BODY_BOUND=120 spawnite play bench bench/typical-night.json --room l100
BENCH_ALIVE_BOUND=100 BENCH_DEEP_BODY_BOUND=100 spawnite play bench bench/typical-night.json --room l100
```

Set just one variable to measure one bound with the other at its default.

### Homes before the Pine

In play, homes that ring while the Pine stands idle can hold the whole bound, since a Pine's share counts only while its event runs. A Pine called after them reserves its share from its bell beside theirs, and its first wave opens at the end of its gather and cuts the homes to the bound. `BENCH_HOMES_FIRST=1` plans that case.

| Setting             | Value | Default                                    |
| ------------------- | ----- | ------------------------------------------ |
| `BENCH_HOMES_FIRST` | 1     | unset: the Pine rings first, as said above |

With it, the bench plans and admits the homes without the Pine's share, rings them first, and rings the Pine once every home it rang for the night runs. With `BENCH_LOOP=1` it calls a home's ended night again past the Pine's share while the Pine gathers. That call stands in for a home night still running as the gather ends. From the first wave to the event's end the fight holds the call as it holds a home's ring, unless `BENCH_RING_IN_PINE=1`, which calls it inside the fight where it fits under the bound.

The bench refuses the setting in these cases:

- Without `BENCH_PINE`, or without `BENCH_SIEGES` and `BENCH_HOME_DEFENDERS`, since the plan counts each home's defenders.
- Beside a night to level 2, 3 or 4, from `BENCH_LEVELS` or `BENCH_LEVEL`, since those nights cut a home's alive cap and the plan counts each home at its full cap.
- Beside `BENCH_PINE_BOSS`, which skips the first wave the setting reads.

It throws where the bell's window closes before the homes' nights all run, so hold the room's hour inside it. It also throws where another ring had the Pine's event under way, since it reads the bench's own Pine.

The room prints two lines. As its bench starts, `BENCH_HOMES_FIRST plans` names the homes' places, the Pine's share and the planned total against the bound. As the Pine's first wave opens, `BENCH_HOMES_FIRST: the Pine's first wave opened with` names the places held then and the most held so far. A passing bench run keeps the room's printed lines to itself, so with the setting the timeline reads four gauges:

- `heldPlaces`: the places held against the bound now.
- `fieldedPlaces`: the same, less the share of a Pine whose first wave has not opened, so the places nights can field creatures in.
- `fieldedMost`: the most `fieldedPlaces` the bench read at any step since the room loaded, so it covers the settling and the steps between two of a window's samples.
- `pineOpenHeld`: the places held as the bench's Pine first opened its first wave, after the cut, and 0 before. It keeps that count through the window, since the opening usually falls in the settling, outside the window's peaks.

The rooms file `bench/homes-first.json` holds one case, `h100`.

It is the 100-seat row at a bound of 150, which the rooms file sets with `BENCH_ALIVE_BOUND=150`: `t100` with eight homes that plan 150 places, `BENCH_HOME_DEFENDERS=7,4,3,2,2,3,1,1` at levels 6 to 9. That leaves 32 day workers, `BENCH_DAY=32`. The Pine's 32 beside them reserve 182 places through the gather. Its first wave opens as the gather ends and cuts the homes' caps by 118 over 150. Each cap rounds down, so the full roster's 40, 26, 20, 14, 14, 20, 8 and 8 become 31, 20, 15, 11, 11, 15, 6 and 6: 115 places, 147 with the Pine's.

```sh
spawnite play bench bench/homes-first.json
BENCH_RING_IN_PINE=1 spawnite play bench bench/homes-first.json
```

`heldPlaces` counts the Pine's share from its bell, so it reads 182 through the gather. `fieldedPlaces` leaves out the share of a Pine whose first wave has not opened, and reads at most 150 throughout, as `fieldedMost` shows for the whole run. `pineOpenHeld` reads 0 until the first wave opens, then at most 150, the cut's floor of one aside. The first command holds every home whose night ends in the fight. The second calls it again inside the fight where it fits.

At full speed the Pine's first wave opens about 9 minutes into the run, an estimate, inside the rooms file's 12 minutes of settling. Those minutes hold the homes' bells and the Pine's 8 minute gather.

### Ember pickups and siege loops

The bench's bots never run embers on their own. `BENCH_EMBER_RUNNERS`, a measuring option beside `BENCH_PINE`, prices the step of a player standing at an [ember drop](#the-embers-and-the-flare). It keeps a landed drop of the running Pine's at the feet of each of bots `Bot 1` to `Bot n` standing in the Pine's ward, moved with the bot every step. The pickup search reaches each probe. The probe stays at the bot's feet and pays no flame or activity. A bot that leaves the ward or the room, or is knocked out, loses its drop, and so does every bot once the event stops running. The timeline's `emberRunners` gauge counts the bots at a kept drop that still lies. Label a row under it `BENCH_EMBER_RUNNERS=n`. The count runs from 1 to `BENCH_PINE`, and the bench refuses it without `BENCH_PINE`. A page shares it as `?benchPine=1&benchEmberRunners=1`.

With `BENCH_LOOP=1` beside `BENCH_SIEGES` or `BENCH_PINE`, every siege the bench rang loops while the bell's window stays open. The bench rings the Pine again each time its event ends, through the same Play tools' ring, and ends the new event's gather with their `first-wave` step, so the fight holds the bells from the first wave on. A row that loops its homes beside the Pine sets `BENCH_RING_IN_PINE=1`, as the legacy stress case does. The first event keeps its gather, which the held bells time to.

With `BENCH_LOOP=1`, each assigned home accepts at most seven defenders in `BENCH_HOME_DEFENDERS`. Leave `BENCH_LOOP` unset to run an assigned home with eight defenders once.

Forty bots clear a Pine's wave in 13 to 26 s, since one revolver hit kills a common, against two gaps of 15 s. So the loop ends each gap between the Pine's waves after two fifths of the wave before it, or the game's 15 s where shorter. While the bell's window stays open, from each bench-rung event's first wave to its end, the Pine then stands in a wave for at least two thirds of the steps at 20 a second, for any waves of 1 s or longer, however fast its bots clear them. It takes away each home's ended siege and rings the home's bell again at the same level and rise, so the night calls the siege again. A row's window then holds every siege fighting, at the bots' own claims and kills, and skips the rest between them.

The timeline's `pineWave` gauge reads the event's wave. Its `pineCreatures`, `casters` and `breakers` gauges read the census the night bench takes once a step, the Pine's creatures and every night's elites, and read 0 in a room that runs no night bench. Its `pineWaveSteps` counter counts the steps the event stands in a wave, so its rise over a window, against the window's ticks, is the share of the window in a wave. Its `pineWaves` and `pineHeld` counters count the waves opened and the events ended held. Its `homeLoops` counter counts the home sieges a loop called again, and its `siegesQuiet` gauge the sieges the bench rang that stand ended or uncalled for more than a step: above 0 anywhere in a window, the window did not hold every siege fighting. The Pine stands on the valley alone.

Beside `BENCH_SIEGES`, the room holds its hour inside the bell's window, such as `ROOM_HOLD_HOUR=17.5714`, since the Pine's 8 minute gather outlasts the window on a running clock: the bench throws once the window closes on bells it holds. It throws too where the Pine's ring stays refused for 30 s, as on a map with no plaza. A bot of the Pine's refuses `BOT_SPREAD`, `BOT_BUILD` and `BOT_PLACES`, since each walks a bot to a spot of its own over the plaza.

`bench/vworst.env` is the room's reasonable worst case, each count cited to its line: the heaviest night the pages allow, not a typical one. Its sieges loop back to back with the rest between them skipped, so the window reads their cost and not how often a night holds them. 40 bots stand at the Pine, 30 cross the Deep alone, and 30 hold the 15 homes the bench plants, 2 a night, every bot firing the revolver. The 30 in the Deep are placed to hold it at [its ceilings](deep.md#the-ceilings), 495 creatures by night, since each wakes the camps within 60 m. They travel, since a Deep that is crossed keeps its camps full, where hunters leave the ceilings' places holding emptied camps. Each home of 2 may keep 14 creatures alive at once under [the cap by heads](#the-waves), 210 in all, past [the room's bound](#the-rooms-bound), which the bench's bells ring past. Each Pine's first wave cuts them to the bound beside its share, and `BENCH_RING_IN_PINE=1` keeps them looping through the fight.

On this repository's server, a direction only, the travellers stood 313 Deep shades with 107 chasing before the Pine looped. Hunters stood 169 with 52, and `vsiege` 448 with 79. With every siege looped and the gaps shortened, the row stood 294 with 91 chasing and landed 7,277 of 12,646 shots. It held the Pine in a wave for 0.79 of its window's steps with 30 alive at most, and kept every siege it rang fighting. Its homes kept about 71 creatures alive, not 83, most likely since a bot's shot now lands on a channeling creature. Many of Deep 1 and Deep 2's places held emptied camps, since every Deep bot crosses them from the spawn. Deep 3 and Deep 4 held nearly their ceilings' living camps, but 137 and 74 shades in them against `vsiege`'s 174 and 85, most likely since the travellers shoot the members that chase them without emptying a camp.

The fleet sources `bench/vworst.env` in both the room's and the bots' environment, with no spread, build or places. Here, `pnpm spawnite play bench bench/worst.json` from `games/last-light` runs the same case at the same 20 ticks, its room's environment the env file's, as `test/night/benchPine.test.ts` checks. It settles 720 s of wall clock, the joins and the gather, then measures 420 s.

A room slowed under two thirds of its speed in the gather outruns the settle, and the bench cannot wait on a gauge yet. So a row counts only where `pineWaveSteps` rose by 0.6 of the window's ticks or more, 252 s of the 420 at the full rate, and `siegesQuiet` stayed at 0. The timeline's `pineWave` reaching 1 marks the first wave. The bench's tick figures cover the whole window, not its in-wave ticks apart.

`bench/hundred-audit.json` runs the night room under the room's every-send audit, `SPAWNITE_SEND_AUDIT=every-send`, which throws on a write that skipped its dirty mark: the release tier's `crowd-audit` step.

With `BENCH_GAUGES=0`, the bench reads the room as it is hosted. A hosted room reads no timeline, so the bench's census, its shot count and its per-step gauge reads all stop. The Deep's encounter counts stop too, since only those gauges read them. What stays is the lean timeline, each gauge read once every 5 s of the world's clock and each counter every step:

- `sieges`, `creatures` and `alive`, the creatures the running nights hold against the alive bound: each home night's own count, and the Pine's living creatures.
- `deepShades`, `deepBodies`, the Deep's living bodies against its bound of 260, and `bellWaits`, the bells waiting on the night's alive bound.
- `enrolled`, and the counters `landingFallbacks` and `landingMisses`. The first counts each step a defender with no point legal in every night they defend was held in their home's night alone. The second counts each step a character no clear point took stayed put.

With the gauges on, the timeline reads each of these too, on every step, through the same reads. A page's `?benchGauges=` other than `0` reads every gauge, and only a bench refuses it.

With `BENCH_IDLE=1` and `ROOM_INVULNERABLE=1`, nothing harms the bots and the bots fire and take nothing, so each night stands in its first wave. The bench refuses it beside `BENCH_GUN`. The top night's first wave holds fewer than its cap, 20 against 26 for four defenders. The night to level 4's overfills every cap, so `BENCH_LEVEL=3` stands every night at its cap.

With `BENCH_PINE` and `BENCH_SIEGES` the homes share the bots after the Pine's in turn. Every cap is even, so these steps stand the room at the Pine's 32 and the homes' caps:

| Alive | `BENCH_SIEGES` | `NIGHT_DEFENDERS` | Defenders a home | Homes' caps |
| ----- | -------------- | ----------------- | ---------------- | ----------- |
| 100   | 4              | 10                | 3, 3, 2, 2       | 68          |
| 124   | 4              | 14                | 4, 4, 3, 3       | 92          |
| 150   | 5              | 18                | 4, 4, 4, 3, 3    | 118         |

`bench/vbound.env` stands the 150 row for the fleet with `BENCH_ALIVE_BOUND=150`, sourced in both the room's and the bots' environment as `vworst.env` is. It adds 30 idle bots crossing the Deep, `BENCH_DEEP=30` with `BENCH_DEEP_WALK=travel`, so the Deep's camps stand beside the nights, 58 bots in all. Without those two lines and with 28 bots it stands the nights alone. `bench/bound.json` runs the same room with `spawnite play bench`. The Pine's 8 minute gather holds the home bells, so both settle 720 s. A window counts only where `alive` reads the step at its least. A slowed room's gather runs past a 720 s settle, so lengthen the settle until the window holds it, or report the round as short of its load. With the Deep's bots, the row reports `deepBodies` at its least, mean and most beside the timings:

- At 234 or more at its least, 90% of the Deep's bound of 260 and the design's load, the round is full-load evidence.
- From 200 to 233, it reads the cost at the Deep it stood, as partial-load evidence.
- Under 200, the round is short of its load.

The nights alone, with no Deep bots, need only the `alive` mark.

The hosted room's slice send audit stays on with the gauges off, since a hosted room runs it too. `SPAWNITE_SEND_AUDIT=none` turns it off to price it. A page shares the switches as `?benchGauges=0` and `?benchLevel=3`.

## The night bench

The night bench plays the design's twelve nights before the room does. It is a table simulation of the night on the design page. The bench's room-backed home nights check the model against the real night, such as `bench --case home-l3-one-runner-gaps`, the night to level 3 with the first runner let through and the light healing in the gaps alone.

It has three parts:

- **The data:** `scripts/bench/twelveNights.ts` holds every number of the design's night the room does not hold yet: the twelve nights' waves, sides and tiers, the alive count, the elite cap, the drain, the caster, the boost and the flare. Each is one named setting with the page's mark, built, decided, chosen or guess, and `withSettings` moves one for a rerun. A number the game has built is read from `src/`, never copied.
- **The sheet:** `scripts/bench/sheet.ts` works out the caster sheet, each wave's release order and each night's reference pot and step prices, as pure functions of the data and the guns.
- **The model:** `scripts/bench/model/` plays one night from one seed. It releases each wave as the built stream does, through `src/night/stream.ts`: the commons' opening, then one body each cadence, the elites spaced through the commons. It walks creatures in, drains, strikes and casts, and fires each bot through the page's own hand at its skill. `modelAbstractions` in its `night.ts` lists what it leaves out, and every report prints the list.

Run a case from the repository's root with `pnpm --dir games/last-light bench --case <name>`. The model's cases run in the runner's own process, with no world, and write their report to `.work/bench/` as markdown tables a pull request body can paste. Each report's head lists the settings the run used.

| Case                  | What it prints                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `night-sheet`         | The caster sheet for every night from 4, each wave's release order at 1, 2, 4 and 8 defenders, the pots and prices, and the caster sheet alone in `caster-sheet.md` |
| `model-nights`        | Hold rates, net embers and each night's length, nights 2 to 12 at 1, 2, 4 and 8 defenders, at each step of the boost                                                |
| `model-nights-growth` | The same for nights 8 to 12, with the caster's health grown with the commons' tiers in place of the night's rifle                                                   |
| `drain-habits`        | The flame a tapping bot and a focus-fire bot lose a wave, nights 4 to 12, solo and at 4 defenders                                                                   |
| `novice-run`          | The page's novice at 45% aim from night 2 to night 12 with retries, each level's median and 90th percentile                                                         |
| `model-check`         | The model on the built night's rules beside the room's `check-l2-n1` and `check-l2-n2`, and each gun's fire                                                         |

The check reads the room's runs from the bench's folder, so run `check-l2-n1` and `check-l2-n2` first; each plays the built night in a headless fixture, a world stepped in the bench's own process. The page sets no hold-rate line for these nights, so every case reports and none passes or fails.

The room-backed home cases run 30 seeds each and report beside the hold count the downs an attempt, the lowest health, the most alive at once and the room's step time while a wave is fought, in wall milliseconds with the run's load:

- **`home-l<level>-<player>`:** the nights to levels 2, 3 and 4, for each built player and for an `idle` bot who stands at the post and does nothing. The built players are `practiced`, `one-runner`, `ignores-runners`, `ignores-biters`, `late-biters`, `still`, `kiter`, `middle`, `middle-kiter`, `novice`, `novice-still` and `novice-runners-first`. The `novice` walks away from the nearest creature as it shoots, and `novice-still` stands at the post. `novice-runners-first` is the `novice` with its aim and its walk, which turns to a runner in its view first. The `late-biters` bot takes each flame-biter first from 1 s after its first bite, `biterGraceSeconds`. Each report gives the flame-biters' share of the flame and the longest seconds from a first bite to the kill. Each also runs with the light healing in the gaps, `home-l<level>-<player>-gaps`, as [the home night's bots](#the-home-nights-bots) say.
- **`home-cap-n<defenders>`:** the room's step time at each cap by heads, 8, 14, 20, 26, 36 and 44 for 1, 2, 3, 4, 6 and 8 defenders. Its idle bots take no harm and its flame stands full. Each run reads one unbroken 30 s at the full cap in the first wave of the night to level 4, which fills every cap. The case turns the night's knob `isAliveCut` off, so the row's cut to 5 for a solo does not apply. A seed that never holds it is named and left out of the step time.
- **`home-party-l<level>-n<defenders>`:** a party's pace on the nights to levels 4, 8 and 12 for 1, 2, 4 and 8 practiced bots. Each reports the night's length, the longest stretch in a wave with no creature alive and the most wind-ups on one defender at once.
- **`home-party-fixed-l8-n<defenders>`:** the same night for 2 and 4 bots on a solo's release of one each 4 s, to weigh a party's pace against.

A home night that runs past 1,200 s fails its seed, so a wave that never ends shows as an errored seed.

### The home night's bots

A room-backed home night's bot plays by a row of `scripts/bench/bots.ts`. It sees 90 degrees across, the game's default lens, and turns toward its target, or else the nearest creature, at its row's turn rate. It targets only a creature it sees, and fires once its facing is within 3 degrees of that creature's bearing.

Each shot is rolled to land at its row's share for the target's distance while the bot's view turns no faster than the row's steady speed, read over the 0.25 s before the shot. Past that speed the share falls in proportion, so a view turning at twice the steady speed lands half as often. Of the shots rolled to land, the row's head share is rolled for the head.

The row's share holds on a common at `hitShareMetres`, 20 m, an estimate: the distance of a first session's first-night shots. A nearer or wider body takes more of the shots, a farther or narrower one fewer. The bot's aim errs as a normal spread of angle, fitted so the row's share lands on a common's 0.35 m half width at 20 m, and the creature's radius sets the width a shot meets. So a novice lands 0.35 of its steady shots on a common at 20 m, about 0.45 at 15 m, 0.75 at 8 m and all of them inside 3 m, and 0.85 on a heavy at 20 m. A first-hour player's share under 3 m and at 15 to 25 m on the night to level 2 would fit the point.

`--aim fixed` rolls the row's share at every distance instead, the night model's aim, and the report's run line names the aim either way. A case may pin its own aim, and then refuses an `--aim` that differs: the `check-l2-n<defenders>` cases that the model check reads run fixed. Run each aim into its own `--out` and `--trace` folder, since a case's report and a seed's trace keep one name whatever the aim, so the later run replaces the earlier.

| Row       | Lands | Head | Reaction | Turn, degrees a second | Steady, degrees a second |
| --------- | ----- | ---- | -------- | ---------------------- | ------------------------ |
| practiced | 0.9   | 0.9  | 0.275 s  | 360                    | 40                       |
| middle    | 0.6   | 0.2  | 0.45 s   | 240                    | 27                       |
| novice    | 0.35  | 0.05 | 0.9 s    | 140                    | 16                       |

Every number in the practiced row but its reaction is an estimate from one player's night, the play room's replay `20261121-164729-ka1o`, 14 shots in all:

- **Lands, 0.9:** 9 of 9 shots landed while the player's view turned under 20 degrees a second. Each share is (hits + 1) over (shots + 2), so 9 of 9 reads 10 of 11, 0.9 rounded.
- **Head, 0.9:** the page drew all 11 hits on the head, 12 of 13 by the same rule, 0.9 rounded. The replay keeps no hit the room judged.
- **Steady speed, 40:** 2 of 5 shots landed while the view turned 56 to 127 degrees a second, and a steady speed of 40 lands about 2 of those 5.
- **Turn, 360:** the top of the player's spins, 100 to 180 degrees in half a second.

The middle and novice rows keep their shares, and their turn and steady speed are the practiced row's times their landing share over the practiced row's: estimates, from no playtest. All three reactions are the bench's earlier estimates too. A bot sees in the dark as well as in the light, a ceiling of the model.

A middle or novice bot finishes its turn onto a new target before its reaction ends, so its first shot at it rolls the whole share. On those two rows the turned share falls only while the bot tracks a target that moves across its view, never for the turn onto a new one.

The shares are what a bot rolls, and the replay's are what the player's page drew. The room judges fewer hits than a bot rolls, since grass and banks stop some shots, and most likely, though not measured, a creature moves before the room judges others. The fit compares the rolled shares with the player's drawn ones. Over 20 level 2 nights, seeds 1 to 20, a standing practiced bot rolled a fallen share for 80 of its 791 shots. Of the 76 it fired while its view turned 55 degrees a second or faster, the room landed 19, 0.25, where the player's page drew 2 of 5.

The `novice` rows carry a newcomer's two bandages, and every other row a full belt.

The `kiter` and `novice` rows walk away from the nearest creature within 6 m by the engine's walk, inside the light, and never stand again at their post by the bench's hand. They walk under the aimed walk's slow while their aim is on a target with their gun drawn and loaded, between shots too. They walk at full speed through a reload and an empty gun's wait before one, a bandage and a gun's draw.

A home rule case runs 30 seeds by default, and `--seeds` names fewer. Each night's JSON report bins its shots and hits by the bot's own view turn over the 0.25 s before each shot, under 20, 20 to 55 and 55 degrees a second and up, as the replay's shots are read. It also counts the shots past the steady speed, its first down, the metres its bots walked and the farthest any stood from the lantern. The markdown report prints each seed's shots and hits. The JSON holds the turn and movement details. `--trace <folder>` writes a row each half second of each seed's night, `<case>-<seed>.tsv`, afresh on each run, `scripts/bench/trace.ts`. A row holds the first bot's health, shots, the hits the room judged, bandages, rounds and the wind-ups on it. It also holds each creature's distance, health and kind, or its role for a runner or a flame-biter.

## The lantern it reads

The night reads every lantern through the lantern's own `src/lantern/lantern.ts`: its place, its light's radius, its level and whether it burns. `src/night/lanterns.ts` is the night's one door to it. The scene `night` places a fixture lantern at the spawn, lit with a full tank, so the night plays without planting one; a player plants more with the lantern's tool.
