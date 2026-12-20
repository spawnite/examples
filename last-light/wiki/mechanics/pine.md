# The Pine's event

The Pine's event is a shared fight in the valley's plaza. Players ring the bell, gather for 8 minutes and defend the flame through three waves of creatures down the roads. After the third the Warden rises beside the tree for the last round, two more waves, and holding the last one wins. The code lives in `src/pine/`: the numbers in `rules.ts`, the bell and its record in `bell.ts`, and the event's clock in `event.ts`. The pay and the board are in `src/pine/pay.ts`, `src/pine/settle.ts` and `src/board/`, and the boss in `src/pine/boss.ts`.

## The tree

The Pine stands 70.5 m tall at the plaza's middle. Its trunk is a column 4.4 m across at the wall's height that thins slowly, so it stays wide above the wall from the road. Eight low roots snake out from its foot, 10 m across at the ground. The trunk stands bare past the towers' roofs. Its limbs leave it from about 21 m and the lowest needles hang to about 18 m. Twelve shallow furrows ridge its bark. By night the crown and the trunk's foot glow, as [the valley's page](../scene/valley.md) says.

`src/forest/pineTrunk.json` holds the trunk's girth and the roots' width, and `node scripts/trees/build-spruces.mjs landmark` builds the model from it. The trunk's solid is the bake's cylinder through the trunk. The roots draw only, so players and creatures walk over them and never catch on one. Past the trunk's own flare they stand under 0.6 m, as a stump does, so they hide no one and a shot over them meets no wood. The bell's post and the Pine's chest stand past the Warden's body where it strikes the tree, so a wider trunk moves them out.

## The fort

On the valley map, a log fortress stands round the tree, its walls 25 m from the trunk. Each of the valley's four dirt roads leads to an open gateway, a passage 7.2 m wide and 2.9 m high under a gatehouse. A tower stands at each corner under a flared roof of split shakes. The walk passes through it, and a storey above the walk's roof sits a closed lookout room with two lit windows a face toward the road. A gallery roofs the wall-walk between the gatehouses and the towers, a lean-to on posts at the walk's plaza edge, so nothing stands on the parapet's side of the walk. The wall is round barked logs of uneven girth and lean, each chopped to a short point from a shoulder at or a little under one level line 4.35 m above the plaza, and a barked pole is lashed along the stakes' walk face at shin height. On the long runs between a gatehouse and a tower, the logs are a warmer fresh pine and a heavy barked rail runs along the road face 2 m up.

An iron fire bowl burns in the yard on each gateway's line, 11.25 m in and off the path on the side away from the stair, and at night the bowl nearest where the player looks lights the ground round it and the plaza side of the wall. Its one light fades across to another bowl once that bowl is a few metres nearer.

From dusk, lanterns glow round the fort with no light of the renderer's. They hang either side of each gateway on the road side and three along each wall run's road face. Inside, they hang in each inner bay of the gallery from its rafters, off the wall's yard side, at the stair's foot and under the gatehouses' eaves. The towers have them in the passage under their rooms and off their road faces. The tower windows glow amber. The kit bakes each lantern's light into the timber, which shows it from dusk as a warm pool two or three metres round the lamp, falling off along the wall. On the detailed model, which each side draws near the camera, the kit cuts a long face where a pool bends across it, such as a wall log from its foot to its shoulder, so the pool keeps its shape. The simpler model drawn farther out keeps the pools without the cuts.

One wall-walk runs all the way round, 3.2 m wide and 3.2 m above the plaza. It crosses each gateway on its gatehouse's bridge and runs straight through each tower, so you walk the whole loop without a step down. From the walk the logs reach your chest: you aim over them. The walk stands on a closed timber crib, so nothing stands under it.

One stair on each wall climbs from the plaza to the walk beside the tower at the wall's right end. It is 3 m wide, in two flights with a landing, open beneath on its stringers and posts. Creatures can also take the stairs, which the room treats as slopes into the walk. The bell, stash and flame stand inside the walls, within reach from every gateway.

The Warden keeps to the tree, as [the last round](#the-last-round) says, so it never walks out of the fort. The embers scatter onto the plaza floor, which defenders can reach down the stairs. A solid wall blocks a thrower's sight and stops a brand in flight. An open gateway gives its brand a path.

## The bell

The bell stands on a post 8 m from the trunk, on the spawn's side, where a player presses E within 3 m. Its prompt says what a ring does: "Ring the Pine's bell: call everyone to defend the tree", or while it rests "The Pine's bell rests. It calls everyone to defend the tree". It stands past the Warden's body where the Warden strikes the tree, so the Warden never stands through it. It rings for free at dusk and throughout the valley's night if the player stands in the plaza, the bell has rested and no event runs. By day, the bell tells the player how long until dusk.

| Rest                  | Length  | Starts                                     |
| --------------------- | ------- | ------------------------------------------ |
| After a win           | 120 min | as the event ends held                     |
| After a loss          | 30 min  | as the event ends lost, called off or cut  |
| A new world's         | 45 min  | as the room first stands the post          |
| The ringer's own wait | 120 min | as that player rings, whatever the outcome |

The world's record keeps each rest in the `pineBell` save, with each ringer's wait, a running event's cleared waves and windows, and the win's mark. Version 2 adds the mark and the caches owed, empty for an older record. A refused press answers its presser alone with the reason and the second it ends at.

## The gather and the dark

The first wave opens after an 8-game-minute gather, whatever the room holds. Where running home nights then hold the Pine's share of the [siege budget](night.md#the-rooms-bound), their caps are cut to make room, and from the first wave to the event's end no home starts a night. Everyone in the plaza when it opens is counted.

With nobody in the plaza, the room calls off the event. No creatures come, the bell rests 30 minutes, and the room logs the outcome.

From the ring, the siege requests navigation tiles around the Pine within the room's usual build budget. This covers every road's spawn band and the way back to the tree, even when everyone holds one gate. Each release waits for clear ground and a route. The siege stops requesting tiles as soon as the event ends or the room calls it off, even while the dark draws back.

From the first wave, the event lays a column of dark over the plaza and the roads' first metres, so it runs at any hour. The column reuses a first bell's column and its views: every page draws its wall of smoke, which the whole valley sees. Its radius, `pineDarkRadius`, is the least that covers the plaza and the band the creatures come out in, 74 m on a 60 m plaza. Its light holds at the middle of the night until the event ends, then draws back over 3 minutes through the dawn's light. A home's bell and tank stay on their own clocks. A neighbour's night already running by day may bring a creature out where its spawn band crosses the column.

## The waves

Each stage opens with one hunter for each four players counted at the first wave, from 2 up to 8, together just past the plaza's rim. After that, the stage sends one creature at a time while the room has a place free. Each stage sizes its stream when it opens. The first counts everyone in the plaza, and each later stage everyone in the fight's dark and everyone the activity count holds, as [who is counted](#who-is-counted) says. A full crowd of creatures holds the next release until a place frees, up to 32 creatures alive. Players' lamps still leave the room a spawn, as [the home night's spawns](night.md) do.

The stage clears once all its planned creatures have come out and fallen. The next opens after 15 seconds. The event is lost when the flame empties or 15 minutes pass from the first stage.

- **Stage one** sends commons after the nearest reachable defender and brings out flame-biters early to threaten the tree.
- **Stage two** adds runners, throwers and one heavy per road. Runners rush the tree and burst. Throwers hunt the defenders and brand one in range and sight. Heavies turn on nearby defenders and strike the tree when clear.
- **Stage three** releases its creatures faster and fields twice as many runners and heavies for the same count.

The stream comes down one road for each counted defender, up to all four roads from 4 defenders. Two roads stand opposite each other, and a third and a fourth fill between them. Each stage starts with 6 commons plus 3 per defender, up to 150 commons. From the second stage, one thrower comes for each eight defenders, with a minimum of one. Each heavy has at least 180 health, or 16 seconds of the defenders' best sustained fire divided by the number of roads if that is higher.

## The last round

When the third wave is held, a 3-second channel marks where the Warden rises beside the tree, and the last round begins. The Warden is the antlered hollow trunk in a bark robe to the ground, with a long deer skull and a bed of coals in its chest. It rises facing the nearest counted defender it sees, or else out down the first road in use, and roars. [The Warden](landmarks.md#the-warden)

The round is two waves, each after the usual 15-second gap. Holding the second wins the event, and the Warden dies with its last creature, playing its own death on every page. It never falls to fire. The 15-minute deadline still loses.

- **The first last wave** is the third wave's hunters and throwers with twice its flame-biters and runners, and no heavies.
- **The second last wave** is the whole third wave with twice its throwers.
- **Tree strikes** come every 12 seconds while a last wave runs and the Warden stands, and take 4% of the full flame, a fifth a minute where none is stopped. They scatter embers as the design's 10-second strikes did, two each at the least. The Warden returns to the tree and turns to the trunk in place before its wind-up. `pineBossStrike` in `src/pine/bossRules.ts` holds the interval and the wind-up.
- **The wind-up** is a 3-second tell. The Warden lifts its arms through its whole `blow` clip, its glow on the ground swells, its tell sounds, and its bar fills. Head hits drain the bar, and body hits do nothing. Draining it stops the strike: the blow ends at once, the Warden staggers away from the last hit for 0.8 seconds where it stands, and its next strike comes 12 seconds on. From the wall-walk the head is in sight but for about 20 m straight behind the trunk.
- **The need to stop a strike** is 1.5 seconds of the counted players' mean best fire for each eight of them, at least 20 damage. It is a job for about one player in eight, and one player alone can stop a strike by firing at the head from about a second into the tell. The knob is `staggerFireSeconds`, from 1 to 3 seconds.
- **The kneel** is offered in the gap between the two last waves alone, so the first last wave always carries strikes. Any hit drains the bar there. The need is 5 seconds of the counted players' summed best fire, a third of the gap, so about a third of the crowd firing through the whole gap meets it. The knob is `kneelFireSeconds`, from 1 to 15 seconds.
- **On its knee** the Warden strikes nothing and takes no hit until the last wave is held, and then the event is won. It drops to one knee over its `kneel` clip's own length and holds the pose. The coals in its chest, the embers in its skull and its two eyes cool to a dim ash over the same fall, never red, which the slam's rings use. As its knee meets the ground, a deep sound plays at it, and the fort's lanterns and the tree's glow dip to a quarter for about a second and flare back.
- **Keeping to its tree.** It turns on a defender only within 12 m of the trunk, hunts one for at most 5 seconds, and leaves a defender it gave up for 8 seconds, so a defender cannot draw it away from the tree. The three numbers are `pineBossHold` in `src/pine/bossRules.ts`.
- **Between strikes,** with no defender inside its leash, it turns in place from the tree to the nearest defender it can see, those on the walls included, and roars at them. It turns to the next it sees where the gap leaves time, and turns back for its next strike. It roars at each defender once a gap. A lone defender, the only one it roared at with nobody else in sight after a whole look round, gets a second roar where the gap has room and one pick's eight rays cover the rest. A crowd hidden nearer never hides one in sight further out: a pick casts at most eight sight rays, and the next leaves out each defender found hidden since it last saw one, so one who moves in the order is neither checked twice nor skipped.
- **Its brand** reaches the walls. The room counts the gaps between strikes from the Warden's arrival. In every third gap, never in its first 5 seconds, it throws at the nearest defender on the walk's planks it can see whose throw fits the gap: the turn there, the 2.2-second `throw` clip, the turn back and the next wind-up. A gap with no fit passes the throw to the next. The numbers are `wardenBrand` and the steps are in `src/pine/brand.ts`.
- **Its throw.** It turns to the defender by quarters, then marks 6 m of the walk centred on them, kept on the walk at a corner, and throws a brand there from its right hand 1.6 s into the clip at 20 m/s. The brand lands no sooner than 2.6 s after the throw starts in the room, so a defender whose page shows the mark 350 ms late, and whose step takes 100 ms and two ticks to move them in the room, still has 2 seconds to step off. Each defender then on the stretch's planks takes 35 damage once, never from full health to nothing, from the thrower's brand, and is knocked 4 m/s along the ground away from the Warden. One who steps off takes nothing. A hit does not interrupt the throw, and after it the Warden goes straight back to its tree for the strike. A kneel drops a throw whose brand is still in its hand, and a brand already flying lands.
- **Its turns** go by whole quarters from where it faces: none for a defender within 45 degrees of its facing, a quarter left or right, or two quarters for one behind it. Each quarter is its `turn-left` or `turn-right` clip played whole over 0.6 s while the room turns its body the same way by the same quarter, so its feet step round. What a turn leaves under a quarter is a small turn after. Every page plays the clip from `PineBossTurnTrait`, and the room's hit zones follow it. A hit never flinches the Warden, so nothing breaks a turn but a stopped strike's stagger or its kneel. A smaller correction back to the trunk turns at 120 degrees a second. A turn by quarters finishes before the wind-up starts, and the wind-up starts facing the trunk within a degree, so the body never turns on or snaps round through the tell.
- **Its roar** is its `roar` clip, 1.33 s, `wardenRoarClip` in `src/creatures/shadeHerdMotions.ts`, on every notice of the Pine's Warden. A kneel cuts it short. The Heart's guardian, the same kind, keeps the heavy's short notice. The numbers are `pineBossBetween` in `src/pine/bossRules.ts`, and the steps are in `src/pine/between.ts`.
- **Slams** deal 40 damage within 4 m after a 1.2-second wind-up. The Warden plants its feet through the tell. The rings show where the blow lands, and a defender can dodge outside them. The blow also requires line of sight and applies the [five-second stay](#the-fights-edge).
  The second the Warden is called is kept on the event as `PineArrivalTrait`, in `src/pine/eventTrait.ts`, which [the pay](#the-pay) reads as "before the boss arrives" through `readBossAtSeconds`.

While it stands, a player in the Pine's dark reads it six ways:

- **Its bar.** In the top's boss row, `src/pine/PineBossBar.tsx`: its name, "The Pine's Warden", over the meter of the job in hand. Through a wind-up it drains red as head hits land, under "Stop its strike: shoot its head". In the gap that offers the kneel it drains gold, under "Shoot it to make it kneel". On its knee it reads "Kneels through the last wave", and between strikes "Watch for its wind-up", with no meter. From the Warden's call the day's track, the compass and the map read "Last round" in the wave's place. In a gap the track counts down: "Last round in 0:12", then "Last wave in 0:12".
- **Its light.** A warm glow on the ground round its feet, about 9 m across, which swells as a strike winds up, `src/pine/PineBossLight.tsx`, which the heavies round it lay none of. It lights nothing and draws at every quality level. It goes out under the kneeling Warden after an orange swell as it falls, and comes back with another over the rise. The light its fire throws on [its own body](landmarks.md#the-warden) goes nearly out as it kneels, and comes back with the rise's flare. Embers rise off its chest and its antlers while it stands, and no new one rises once the kneel shuts its light. Those already in the air fade within 2 seconds. `src/pine/bossGlow.ts` holds its timings, its size, its colour and where its embers rise from.
- **Its tell.** Two red rings on the ground through each slam's wind-up, `src/pine/PineBossTell.tsx`: one at the slam's 4 m edge, and one that grows from the boss to that edge as the blow comes, both brightening. They read from 20 m.
- **Its mark.** A red glow on the marked stretch's planks that rises into a low wall of light at its edges, from the throw's start to the landing, brightening as the brand comes, `src/pine/WardenBrand.tsx`. A defender on it sees it underfoot and one across the yard sees its rim over the walk. From the release, the brand flies from the Warden's hand to the stretch in an arc and bursts there. It is provisional UI.
- **Its sounds.** `src/sound/PineBossSounds.tsx` plays the nightfall's toll as the event calls the Warden, to a player within the Pine's dark, and a low roar the first time the page sees it. It plays a rumble as a strike winds up or a slam's tell starts, and a ground impact from the Warden's feet when the slam lands. It also plays a cry as it kneels and the held sting after the event is won. The Warden's voice draws from four wind-up takes and excludes the last one it played, and gives the bellow of each roar and the death cry.
- **Its calls.** `src/pine/PineCalls.tsx` writes one line high over play, with the words in `src/pine/calls.ts`, as the Warden rises, winds up a strike, has one stopped, can be brought to its knee and kneels.

## The stages on the HUD

Each timed stage's start strikes the Pine's bell once, from its post, and writes one line high over play to a player in the Pine's dark: "Wave 1 of 3" over "The Ashen come for the flame", then the second and third stages' own. The Warden's call writes "The Warden rises at the tree" over "Hold the roads. Stop its strikes", and the last round's waves write "Last round, wave 1 of 2" and "Last round, wave 2 of 2". Three pips beside the flame's bar on the day's track show the stages: filled once cleared, lit while one runs, hollow to come. Each line shows for 4 seconds of the game's clock, so a held world holds it. The calls are `src/pine/PineCalls.tsx` and the pips `src/pine/PineStagePips.tsx`, and both are provisional UI.

## The flame

The full flame is 100 × (1 + 0.25 × (N − 1)) for N counted defenders. Each recount preserves the remaining fraction. Flame-biters bite the trunk and runners burst beside it. A heavy's strike takes 1% of full flame divided by the number of open roads. A banked ember restores 8 flame.

## Who is counted

After the first wave, the players with a landed hit, a banked ember or a revive in this 30 s window or the one before are counted. That count sizes the Warden's meters and the pay. A stage's stream is sized instead at its opening by everyone in the fight's dark and everyone that count holds. A scarce stream leaves most of a crowd nothing to hit, so the count alone would shrink the next stage, and the dark alone would open a stage for nobody when its fighters step out as the gap ends. The Pine's creatures take hits from players in the fight. A defender can pick up and bank embers as soon as they enter the fight. Banking marks activity for the next recount. A newcomer who walks away without fighting counts for nothing. The roster's activity mask holds one bit a window from the first wave. At the event's end, `PineEndedEvent` hands the windows and the players counted to the pay.

## The pay

At each end the room pays every counted player in it a cache of embers, more the deeper the player has opened the Deep, and a win adds one roll. It reads the player's highest opened ring from the level of the player's home: the group that lists them, or the old group whose packed home waits for them, or the first level for a player with neither (`readHomeLevel` in `src/group/group.ts`). The rings open at levels 1, 4, 7 and 10, as the design page's ladder opens a depth. The pay goes into the player's bag.

The full cache is one data row, `pineRings` in `src/pine/pay.ts`, a first table of about 45 minutes of each ring's earnings:

| Highest opened ring | From level | Full cache |
| ------------------- | ---------- | ---------- |
| 1                   | 1          | 45 embers  |
| 2                   | 4          | 90 embers  |
| 3                   | 7          | 150 embers |
| 4                   | 10         | 220 embers |

Each share multiplies the full cache, in `composePineCache`, and the product rounds half up to a whole ember:

| What                          | Share                                 |
| ----------------------------- | ------------------------------------- |
| Activity in 4 windows or more | 1                                     |
| Activity in 2 or 3 windows    | 1/2                                   |
| Fewer, or not counted at end  | 0                                     |
| A win                         | 1                                     |
| A loss or a restart           | 20% a cleared timed wave, 60% at most |
| A call-off                    | 0, and no board                       |

A player first counted after the boss arrives earns the half cache at most (N3-22). Every win pays its share, however many the player won that day, since [the bell's](#the-bell) rest after a win bounds how often a world wins. The Pine pays no spark, no leader's bonus and no gather minutes.

## The roll

A win's full or half cache also rolls once, from one data table, `readPineLots` in `src/pine/roll.ts`, read by the Deep's own `rollPay` (`src/landmarks/pay.ts`), and every roll gives something. A loss rolls nothing. Each chance is a first table:

| Chance | What                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------- |
| 30%    | 24 charcoal revolver rounds to level 2, 24 charcoal rifle rounds to 6, 12 heart-charcoal from 7 |
| 20%    | 2 bandages to level 4, a tonic from 5                                                           |
| 8.33%  | One trunk of the ring's kind: plain wood, blackwood, or heartwood in rings 3 and 4              |
| 8.33%  | 32 to 48 sulfur                                                                                 |
| 8.33%  | One outcrop of the ring's ore: 16, 32, 48 or 64 ore for rings 1 to 4                            |
| 20%    | Half the paid embers again                                                                      |
| 5%     | Three times the paid embers in all                                                              |

The rounds are the level's own gun's, as the night's reference gun reads it. The room seeds the roll by the event's end and the player's account, so a restart or a return pays the same roll.

Embers go into [the bank](gathering.md#embers-carried-and-banked), which has no limit. Each other stack a roll gives, its wood, sulfur and ore included, goes into the bag, then into the player's own stash, whose chest stands on the plaza, and the result card names what went there. What fits neither is owed on the player's record and reaches the bag when it has room. The card names it as waiting, and no ember outcome stands in for it.

## Owed to a player away

A counted player away at the settlement, such as after a restart, is owed the cache on the bell's record, `owed`, by account alone, one entry an event with the level the player's home stood at, read as the pay reads it. The room pays every entry once the player is back, oldest first, each win with its roll from the event's own seed, before any new end settles. No result card comes with such a cache: a notice under the day's track names it for 10 s, with the last event it is for, its cache and its roll, `OwedPayNotice` in `src/board/OwedPay.tsx`. Each entry unpaid 20 hours after its event lapses on its own, and the room logs it. The board stays with the players in the room at the end.

## The board

The board ranks the players counted at the end in three columns (R2-7, K-8). It pays nothing:

- **Damage:** health removed from the event's creatures, the boss's among them.
- **Flame restored:** each ember banked that restored flame; one banked into a full flame counts none. The column counts no ember the Pine pays.
- **Revives:** once for each revived player in 60 s.

With 8 or fewer counted players, each column names everyone; above 8, the top 8; from 80, the top 10. A tie goes to the player who reached the value first, and a column whose best value is 0 names nobody. Every player reads their own rank and value under each column. The tally lives on the event's siege, `src/board/tally.ts`, with each player's name as the fight first met them, so a player who left is still named.

The results reach every page near the plaza on the post's `PineBoardTrait`, and each player's own lines, embers and roll on the player's `BoardRankingTrait`, which only that player's page receives. The board shows on the Pine's result card alone, as [the standings](night.md#the-standings) lay it out for both fights, and nothing of it stays on screen once the player continues past the card. The card keeps its own event's board, read in the step its receipt arrives. A player counted alone reads their own three numbers. Among two or more, the card shows the three ranked columns side by side, the player's own line lit as "You", and the player's place pinned at a column's foot where it ranks past the named lines.

The result card names the player's own pay once the settlement reaches the page, as in "You earned 45 embers and 2 bandages". The card reads the player's `PineReceiptTrait` for that event, even when a home night settles on the same step. Its waiting line follows what the pack takes while the room holds the receipt. The roll takes a site chest's three cues, once for each settlement:

- An item is the floor: the line is muted, with the pickup sound.
- Half the embers again is a draw: the full ink, with the chest's coin.
- Three times the embers is the hoard: the accent, with its own coin.

A loss rolls nothing and sounds nothing. Under the pay, the card names a cache that is not a full one, such as "Your half cache", and what of the roll went to the stash. The words are in `src/hud/resultCard.ts`.

## The win's mark

The bell's record keeps the world's count of wins, the date of the last and that win's leader in each column, by account and name, the name cut to 32 characters (M-6). A loss changes nothing on it, and the next win replaces the names. The Pine's result card shows it under the board wherever the post reaches the player's page, within 60 m of the player's character: the count and the date, and the last win's leaders, unless the card's own columns already name them as this win's. A card read farther out, on the dark's rim or beyond it, ends without it.

## A restart

An event a room restart meets running settles as a loss by its cleared waves. The players active in the window the record last kept, or the one before, are counted, and the bell rests 30 minutes. The record keeps the window as it turns, every 30 s.

## The read on the HUD

A player in the Pine's fight, or anyone while no home night runs, reads the event in the top's night row, under the bar. It shows the countdown, the wave and flame, and the time between waves. A player in the fight as it ends gets its result card until they continue past it, and so does a player it counted who stood beyond the dark. The card opens once the settlement reaches the page, so it opens with its pay and board. The room marks the event's siege settled in the step it pays, `SiegeTrait.isSettled`, and every page holds the siege. A called-off event is marked settled with nothing paid. The card reads "The Pine held", "The Pine's flame fell", or "The Pine's time ran out" according to the outcome.

Every player sees the event from the ring to its end (B-12), `src/pine/notice.ts`. The compass carries the map's gold Pine in a red ring, with its distance under it and the gather's countdown or the wave beside it. The map rings the plaza in the same red, and its label reads the gather's countdown or the wave. The 25 m ring marks where defenders can bank embers. The Pine's crown waits on a tree to glow on.

## A death at the Pine

A player who goes down in the Pine's fight keeps their cargo bag whole (B-08). This includes a fall on the same step that the event ends. After bleeding out or giving up, the player waits 10 seconds and rises with 50 health at the centre of the gateway of the open road nearest where they fell, facing out down that road. In the open plaza with no fort, the rise is 20 m from the trunk along that road. The knocked-out screen reads "Fallen" and "You stand at the Pine with half your health". `src/pine/fight.ts` classifies the fall, and `src/deep/wardDeath.ts` handles the stand. After standing, the player counts again on the next damage dealt or taken.

## The fight's edge

The fight starts when a player's feet enter the 74 m dark. The player stays in the fight for five seconds after leaving it. During that stay, the Pine's creatures can target and strike the player, and the player's hits still land. Creatures can enter the plaza light and strike players there. Light does not heal inside the active dark, from the first wave until the event ends.

A hit from outside the fight does no damage and earns no credit. The first refused hit in each event tells the player "Step into its dark to join". The same rule holds for a thrown brand after its thrower falls.

## A newcomer

A player who joins while the event runs stands at the valley's spawn, 93 m from the Pine (C-01). Even a crowd at the spawn stands at least 7 m outside the dark. Newcomers there have yet to enter the fight, so the Pine's creatures cannot target or strike them.

While a player in no group is outside the fight, the top's news row offers the fight or the plot:

- Before the first wave, while no smoke column marks the dark: "The Pine's fight is gathering. Head for the Pine to join, or go make your claim."
- From the first wave: "The Pine's fight is on. Step into its dark to join, or go make your claim."

Neither the offer nor a click joins the player: a step into the dark does. One who walks off counts for nothing, as the windows hold.

## The bench

`pnpm --dir games/last-light bench --case pine-l2-mixed`, from the repository's root, plays the Pine's credit in a headless room, `scripts/bench/pine.ts`. A level-2 middle bot with the start revolver fights from the post among 23 middle bots of levels 1 to 12, each firing its level's reference gun. Each of five seeds runs from the first wave to the end. The report prints whether the level-2 bot reached 4 active windows and the full cache, with each seed's end, length and windows.

`pnpm --dir games/last-light bench --case pine-n10` plays whole Pine's events, the boss included, `scripts/bench/pineHold.ts`. The cases `pine-n1`, `pine-n4`, `pine-n10`, `pine-n13`, `pine-n50` and `pine-n100` stand that many middle bots with the rifle in rings round the trunk. `pine-launch-day` stands 100 bots with the start revolver, half of them novices, and `pine-n1-revolver` one bot with it. `pine-worst-night` stands the 40 of [the room's worst night](night.md) with the blackwood revolver. One bot in four may run embers, and a bot fetches one only where the flame has room for it. Each case runs 30 seeds from the first wave to the end.

The report prints the runs held and lost, the lowest flame's median and least, and the most creatures alive at once. It also prints the bots down, the fight's and the boss's lengths, any run that stalled or never ended, and the harness's step. A crowd of 4 or more reads as losable where a run is lost or the lowest flame's median falls under half: a floor for a fight that asks something of the bots, not a balance target. The room's own step with the boss at its heaviest is [the night bench's](night.md) `BENCH_PINE_BOSS` start.

The knob `openingPerPlayers` on the event's `PineKnobsTrait` opens each stage with one creature for each that many players counted at the first wave, 4 by default, and 0 opens with two whatever the crowd. Its top, `openingMost`, is 8 by default, which bounds how many creatures come out together at a stage's opening. The stream after it and the threats are not bounded by it. Both are fixed for the event at the first wave. The cases ending in `-opening` run the top at 16, and those ending in `-top8` at 8.

The knob `streamFireSeconds` sizes the stream's commons and flame-biters, as the heavy is sized, in seconds of the counted players' summed best fire over the roads, read at the first wave. At 0, the default, they keep the tier's health, and the cases ending in `-health3` run it at 3. The knob `commonsMost` tops a stage's commons, 150 by default. The cases with `-few24-health` in their names run it at 24 with the opening's top at 8 and the stream health at the number after `health`.

A room's bench sets the knobs beside `BENCH_PINE`: `BENCH_PINE_OPENING`, `BENCH_PINE_OPENING_MOST`, `BENCH_PINE_COMMONS_MOST` and `BENCH_PINE_STREAM_FIRE`. `bench/pine-chosen.json` runs a hundred at the Pine with the defaults, and `bench/pine-today.json` the same room opening two at once, as stages did before the opening scaled, for a fleet row. `--profile <folder>` writes each bench worker's CPU profile there, to a folder outside the game's, since the tree guard fails a worker that leaves a file in the game's tree.

## The play check

A creator can open the following states with the Play tools.

- Place: the Pine's plaza.
- Place: join as a newcomer during the Pine's event, which stands the character at the spawn, where a newcomer stands, outside the event's dark.
- Night: ring the Pine's bell now, which skips its rests.
- Night: finish the Pine's gather, which ends its countdown, so the first wave opens on its own step and cuts the homes where the room is full.
- Night: the Pine's first wave now, which skips the gather.
- Use **Night · The Pine's second wave now** and **Night · The Pine's third wave now** to advance directly to those stages.
- Use **Night · The Pine's boss now** to clear the third wave and start the last round, with the Warden rising at the tree.
- Use **Night · The Pine's boss at its next kneel** to bring the Warden to its knee now, through the wave that runs or the next.
- Night: the Pine's event held now.
- Night: the Pine's event lost now.
- Night: bleed out at the Pine, which drops the character 30 m from the Pine, in the fight past the ward.
- Night: the Pine's results, a win, and a loss, which end an event at once with the room's players and seven stand-ins on its board, and pay.
