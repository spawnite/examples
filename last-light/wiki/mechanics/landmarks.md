# The landmarks

A landmark is a site past the line or on it that a player goes out to on purpose. The valley repeats each kind of site, with one row per site of `src/landmarks/sites.ts` that names its kind. The code lives in `src/landmarks/`, in the `landmarks()` plugin.

## The kinds

| Kind                 | What it is                                                    | Built                                    |
| -------------------- | ------------------------------------------------------------- | ---------------------------------------- |
| Watch fort           | A guardian's yard whose chest stands at its fall              | Ten: 3, 4 and 3 in Deep 1 through Deep 3 |
| Burnt camp           | A guarded camp whose chest stands when its last guard falls   | 46: 16, 12, 10 and 8 by depth            |
| Road post            | A fixed safe light on the line: the stash and healing         | All four                                 |
| Sulfur working       | A guarded yard of sulfur veins, with no chest                 | 16: 4, 5, 4 and 3 by depth               |
| The PvP zone's cache | One guarded chest in the PvP zone on a 30 minute clock        | The one                                  |
| The heart            | The strongest guardian's site, whose chest stands at its fall | The one                                  |

The plugin, the cut, the views, the map and the compass read each row by its kind. The map and the compass draw each kind's glyph from `src/landmarks/glyph.ts`, and the map's card names the kind. A player finds a burnt camp by its smoke by day and its embers by night. The compass leaves ordinary camp marks to the map.

## Where the sites stand

The depths are the Deep's four areas past the line. The PvP zone holds 18 camps, 5 workings, the zone's fort and the cache.

| Depth | Camps | Workings | Forts     | In the PvP zone                                 |
| ----- | ----- | -------- | --------- | ----------------------------------------------- |
| 1     | 16    | 4        | 3         | 5 camps and 1 working                           |
| 2     | 12    | 5        | 4         | 5 camps, 2 workings, the zone's fort, the cache |
| 3     | 10    | 4        | 3         | 3 camps and 1 working                           |
| 4     | 8     | 3        | The heart | 5 camps and 1 working                           |

`scripts/sites/place.ts` placed every site that did not stand before, and `pnpm --dir games/last-light sites:place` writes its sheet, `scripts/sites/sheet/valley.sites.json`, with a picture beside it. Every site keeps its id. The south-west and Deep 4 camps moved to clear the PvP boundary. The placement check reads every clearing's border margin and checks each standing camp and working at its current size. A watch fort or the heart whose ground fails the wider check gets a proposed move on the sheet, and the command exits 1 until that row is copied into `src/landmarks/sites.ts`. `test/landmarks/sites.test.ts` pins the standing sites' depth, PvP side and approach.

- **The spread:** each new site takes the point of its depth farthest from every other site, pulled up to 20 m toward the depth's middle, 100 m or more from every other site past the line.
- **The ground.** A camp or working can rise by up to 10% of its yard diameter. A fort or the heart can rise by 6 m across 52 m. Every clearing stays at least 60 m from the valley's outer edge. Each clearing stays wholly in or out of the PvP zone, and a camp's quiet approach stays on its yard's side. The north-east camp and north-west working keep their older slopes where the walking routes and prop fits pass on the actual ground.
- **The roads:** every new camp 150 m or more from a road post, so a newcomer's first walk out along a road meets no camp it did not choose. Deep 1's first four camps stand by their posts on purpose, as [the burnt camps](#the-burnt-camps) say.

A working or a fort takes the shortest name by its bearing that no other shares: its point of the compass, then the depth's word before it, Near, Inner, Far or Deep, then the finer point, such as "East working" or "Near north fort". The lookout, the watchpost and the heart keep theirs, and every camp is "Burnt camp", `campName`.

## The road posts

A road post stands where each of the valley's four roads crosses the line, 600 m from the Pine and 10 m off the road on its camp's side. Its lantern burns at every hour.

- **The light:** a claim's light of 12 m. Every rule that reads a claim's light reads the post's, through `readClaimLights` in `src/pvp/light.ts`. It heals at 2 health a second, and the PvP rules treat it as safe ground. The Deep's creatures give up at it and never come out inside it. A ward night's creatures hunt no player in it and stand at its rim. No night runs there, and the night's light field draws no road post's light.
- **The stash:** the player's own stash chest stands at the lantern's foot and opens as the Pine's does, through `src/gathering/StashChest.tsx`.
- **No trade and no respawn:** a knockout stands the player at home, as anywhere else.

`src/landmarks/RoadPostYards.tsx` draws each post: a waymark post 3.5 m tall on a stone footing with two strips of red cloth, and the home lantern's body hung 0.85 m out on its arm, its glass 2.82 m up. The glass is a deeper amber, lit at every hour and held through the frame's exposure, with an amber halo from dusk and a far glint, so Low shows what High shows. Its warm lamp lights the post's top and the chest by night, and its pool is the gameplay light the night's mask draws. The model is `models/road-post.py`, built by `models/camp_kit.py` in two material slots: the fort kit's one timber and the lit glass. The PvP cache hangs the same cloth from its own file, `models/road-post-cloth.py`.

## The burnt camps

Deep 1's first four burnt camps, `burntCamps`, stand one past each road post. The two western camps stand in the PvP zone. Each camp's cut runs from its yard to its post.

| Camp       | Bearing | From the Pine | Past the line | Why there                                                      |
| ---------- | ------- | ------------- | ------------- | -------------------------------------------------------------- |
| South-east | 49°     | 655 m         | 55 m          | The first: a road nearest the spawn, and no PvP zone beside it |
| South-west | 131°    | 684.75 m      | 84.75 m       | Inside the zone with its quiet approach                        |
| North-west | 229°    | 690 m         | 90 m          | In the zone with its quiet approach, on flat ground            |
| North-east | 313°    | 675 m         | 75 m          | Flat ground off the ridge's foot                               |

- **The guards:** its depth's commons, 2, 3, 4 and 4 by depth, `campCommons` in `src/landmarks/sites.ts`, with no caster. One stands at the camp's outer post, as [the quiet approach](#the-outer-post-and-the-quiet-approach) says. The rest walk the built patrol, on a 9.5 m radius loop at 1.2 m/s. A fallen one stays down while another stands, and all return after the clear, as [the watch's return](#the-watch) says.
- **The pay:** the fight's own, a coal from each guard and [the chest](#the-chests-and-the-credit), whose sure embers are 8 in Deep 1. Its yard holds one vein that gives 32 sulfur with a first-tier pick, which [the zone's yield](wedge.md#the-richer-yield) multiplies inside the PvP zone. It returns at the next dawn, as [the gathering page](gathering.md#gather-from-a-node) says.
- **The yard.** Four canvas shelters face a central fire in a horseshoe across the 36 m yard. Two logs sit beside the fire, and an iron cauldron hangs over it on a chain above charred wood on a bed of ash. Under each shelter a bedroll lies laid out with a pack or sacks beside it. More bedrolls lie by the fire and between the shelters, with a woodpile, a crate spilling sacks, a barrel, a dropped pack and cargo sacks about the yard. Low fence runs mark both sides of the approach with an open gate and gaps along the sides. The chest stands beside the fire when the watch falls.
- **The fire:** an ember bed drawn as glowing coals, held through the frame's exposure, and by day a thin smoke column that leans one way; by night it draws none. By night a drawn glow on the ground round the bed and the camp's one light, a cue, light the canvas's inner face and the guards; both fade to nothing by day. The light stands at the 8 camps nearest the camera, picked each second, since the engine draws 32 lights at most (`litCampCount` in `src/landmarks/BurntCampYards.tsx`).
- **The smoke's reach:** a column stands at the camps within 300 m of the camera, the emitter's own reach. Its emission thins to nothing from 250 m to 300 m, so a column builds from its fire or dies away rather than appearing whole. Past 300 m it emits nothing, and its emitter stays mounted to 350 m, so its last puffs rise out and a camp at the edge never flickers (`src/landmarks/smokeReach.ts`). The emitter's reach culls neither the embers nor their glow. In the Deep the play camera's own reach also bounds the column, the embers and the glow, as [the Deep's look](deep.md#crossing-the-line) says. Smoke and embers guide the approach to a camp.
- **Collision.** The fence, seats, woodpile, crate and barrel use the models' registered colliders. The shelter poles have fitted boxes, and the canvas blocks movement and shots where the cloth is intact. Shots pass through its burned opening.
- **Walking routes.** `test/landmarks/campWays.test.ts` checks the approaches and the patrol loop against the shelters' fitted boxes, the registered fence, seats and stores, and the vein's rock. It also keeps the camp's things clear of the seats, the shelters, the chest and the vein. `test/landmarks/yardsOnRoom.test.tsx` checks a route to the fire through the north-east camp's gate on its slope.
- **The models.** The yard reuses the camp lean-to, the watchpost fire pit and palisade, the valley's fallen log, the cargo sack and the keeper's rucksack. The bedroll, woodpile, crate and barrel are the watchpost kit's, `models/watchpost-*.py`.

The deeper camps, `deepBurntCamps`, face the Pine along a cut 70 m long and 10 m wide. With a first-tier pick, their sulfur vein gives 48 in Deep 2, 64 in Deep 3 and 80 in Deep 4 before the PvP multiplier.

### The outer post and the quiet approach

A camp's outer guard stands 22 m out on its cut toward its gate, `campOuter`, and walks no loop. It gives up 17.5 m from its post, where the loop's 9.5 m and a common's 30 m leash end, so its chase stays in the camp's depth. Standing idle at its post, it looks round: out from the camp's middle, then 34 degrees to either side in turn, 6 s each, as every guard that stands at a post does (`lookRoundPosts` in `src/landmarks/guards.ts`). A guard notices by sight within its reach, never by a cone, so the look changes nothing it notices.

The quiet approach is 37 m out on the cut, `findQuietApproach` in `src/landmarks/sites.ts`. From there the outer guard is a rifle shot 15 m off, and every guard on the loop stands at least 27.5 m off, past a common's 25 m gunshot notice. So a player pulls the outer guard alone and fights it apart from the rest. `test/landmarks/quietPull.test.ts` proves it on a Deep 3 camp and the north-east road camp with the real rifle, and `test/landmarks/sites.test.ts` checks every camp's approach for open ground to its outer guard.

## The sulfur workings

Sixteen workings supply sulfur for crafted rounds. A 35 m yard holds a timber tripod hoist, a cart, and eight low granite heaps with gaps between them. The clearing faces the Pine along a 70 m cut. The watch's commons stand among the veins and return to their posts after a chase. Deep 2 through Deep 4 also have a thrower.

| Depth | Commons | Throwers | Veins | Sulfur per vein | Total plain sulfur |
| ----- | ------- | -------- | ----- | --------------- | ------------------ |
| 1     | 4       | 0        | 6     | 24              | 144                |
| 2     | 5       | 1        | 6     | 32              | 192                |
| 3     | 6       | 1        | 8     | 40              | 320                |
| 4     | 6       | 1        | 8     | 48              | 384                |

A working pays through its veins alone. Fresh veins return at dawn. Rich veins and the PvP zone multiply the base yield. The table gives base yields with a first-tier pick. The pick's tier determines the hits and yield, as [tool tiers](gathering.md#tool-tiers) lists. Five workings stand inside the PvP zone, with a second one there in Deep 2.

The hoist in `models/working-hoist.py` reuses the painted timber kit. The spoil heaps reuse one granite model. The hoist and the heaps use baked collision, and the cart uses fitted boxes. `test/landmarks/yardsOnRoom.test.tsx` checks routes between the rocks on the valley's ground.

## The guardians

A guardian holds each watch fort: the heavy's body and rules at 1.6 times its size, about 4.2 m, with a slam for its blow. It is a creature kind of its own, `ShadeKind.Guardian`, with the heavy's row in every per-kind table at that scale. `isHeavyBodied` gives it every rule the heavy follows. The code is `src/landmarks/guardian.ts`, and its rules are `src/landmarks/guardianRule.ts`. The heart's guardian is the warden, as [the warden](#the-warden) says.

- **Where it stands:** at its fort's guardian point, while a player is within 80 m of the yard's middle, as the guards stand. It goes once nobody is within 120 m and it chases nobody. It gives up 45 m from its post, past its 40 m gunshot notice and its slam's ring. It also returns to its post if its chase stalls. See [giving up in the Deep](deep.md#the-deeps-shades). A hit wakes it on its hitter, from any distance. Once it gives up, or it chases nobody and nobody has touched it for 30 s, it stands at full health for one player with its fight empty.
- **Health:** 2,000 in Deep 1, 3,000 in Deep 2, 15,000 in Deep 3 and 60,000 at the heart, each times (1 + 0.5 (n − 1)) for n players in the fight, at most 8.
- **Who is in the fight:** each player who hit it or was hit by it in the last 30 s. The count is first read when it first takes damage, and only rises. Its health resizes keeping its fraction.
- **The slam:** 35 health from each player within 3.5 m of its middle in its sight, after a 1.2 s wind-up, so a full player survives two. It is the engine's area ability, `guardian-slam` in `src/night/claw.ts`, and the guardian stands still through the wind-up, so a player steps out of the ring it rose in. The heart's guardian slams for 50 with `heart-slam`, so a full player survives one.
- **The credit:** a camp's rule, as [the credit](#the-chests-and-the-credit) says: a player who took 10% of its full health, or revived a player in its fight and also hit it. A last hit alone earns nothing. Any number of groups earn one fall.
- **The spark:** every clear, first or later, pays one spark of the site's depth to each group a member of which it credits. It pays only a group that holds none its next spark-needing rise can use, where this depth's serves that rise. A player in no group earns no spark.
- **The chest:** every clear stands the fort's chest for each crediting player, as [the chests](#the-chests-and-the-credit) say.
- **Its return:** it is due 5 minutes after its fall in Deep 1, 10 in Deep 2 and 15 in Deep 3 and Deep 4, `readGuardianReturnSeconds`. It stands at that second or later, once a player is within 80 m, or within 120 m once its warning has gone out or while it waits for a body, and the room's bound has a body for it. It stands at its post, or 4 m round it where a player stands on the post. In its last 10 s, the first time the room finds a player within 80 m, it sends "The guardian stirs" once, to every player then within 120 m. Its fall's chest stays until it stands again, as [the chests](#the-chests-and-the-credit) say.
- **The knobs:** every guardian's health from half to twice its ruled value, `guardianHealthScale`, and the share each player past the first adds, 0.5 from 0.35 to 0.75, `guardianFighterSlope`.

### The warden

The heart's guardian and the Pine's boss are the warden, `ShadeKind.Warden`: the guardian's rules on a body of its own, 2.2 times the heavy's size, about 5.2 m to its eyes and 6.1 m to its antlers' tips. Its capsule, its zones, its gait and its draw all take that one scale, `wardenScale` in `src/creatures/kindScales.ts`. The watch forts' guardians keep the heavy's body at 1.6.

- **The body:** an antlered hollow trunk whose bark robe falls to the ground over root feet, a long ash-pale deer skull with two ember eyes, lit from inside through its cracks, and long arms with clawed hands. A tall torn hollow runs from its waist to its upper chest, with a bed of coals on its floor. The hollow's walls are charred dark, lit from the bed up and round its lip. It is `ashen-warden.glb` with its own colour map, `ashen-warden-skin.webp`, built by `scripts/creatures/ashen.py --kind warden`.
- **How it is built:** `scripts/creatures/warden.py` stands a Meshy body made from the concept (`scripts/creatures/donors/warden.glb`) on the common's rig as one skinned surface. The donor's robe stays one hollow skirt to the ground: the donor's own legs inside it are cut away, and its hem is cut 16 cm up across the front and 12 cm behind, so a swinging hem keeps off the ground. The tops of the roots follow the folds of the robe and the toes follow each foot. The model widens at the temples, carrying the sockets and antler forks out to either side. The donor's chest hollow is torn taller and wider, the skin round its opening moved out from it, most of all downward.
- **Its weights:** the skirt follows both legs, each point by the side it hangs on, blended across the middle and wider behind, so the legs' opposite swings mostly cancel and it moves as one column. Low at its sides it follows its own leg alone, so the hem over each root foot moves with that foot. Each leg passes to the hips low on the thigh, so a raised thigh does not fold the skirt into the belly, and to the foot just over the ankle. The trunk is weighted along the spine and the skull and antlers whole on the head. The arms' weights stay off the middle of the trunk, so a swung arm never drags the neck or the chest.
- **Its look at night:** the bark is turned toward a charred grey-brown and its brightest plates held to a mid value, so it reads as weathered wood rather than as red shards with pale edges. It keeps a dim cool light of its own colour and a moonlit edge, so the trunk reads mid-brown against the dark past 12 m. Pale ash lights the face and antlers and fades into bark behind the skull and below the jaw. The skull's cracks glow ember orange from inside, brighter with its heat on a tell. They dim round the sockets and down the cheeks, so its two eyes burn as the face's hottest points, and by day they fade, leaving the ash and dark grain in the sun. Below the waist, the robe's faces that turn up to the sky in a kneel or a stride keep 30% of their colour, and the lining a raised knee shows keeps 25%, so the lap flares less. The moonlit edge still lights the robe's side-facing cards. The hollow's walls take a third of the ember bed's light, so the coals burn in a dark cavity.
- **Its own fire on its body:** an orange edge where its bark and antlers turn from the eye, and the ember bed's light on what faces the bed, its arms, hands and face, so its shape and its bark read against the night with no lantern near. The skull keeps only a share of both, so at 7 m the face reads as pale ash round its two eyes. Both burn in its fire's colour, so they cool to its ash with its spark, and they fade by day as the skull's cracks do. `wardenBodyLight` in `src/creatures/ashenMaterials.ts` holds their strength and reach.
- **Its burning seams:** the bark's plates keep a fifth of that edge, so the body reads as char, and the darkest grain between them burns from inside in the same orange. A slow pulse climbs the body every few seconds. The seams go out once its kneel settles, where the edge and the bed's light only dim to ash, and all three fade by day. They stay off the bark just round the ember bed, so the coals keep the chest.
- **Its flames:** short flames lick over its shoulders, its upper arms, the top of its chest and its antlers' roots while it stands, most at its outline. They are its own body drawn once more a few centimetres off its skin, with a fire's noise rising through it, so they follow every clip. Each tongue is red at its tips and yellow at its middle. They leave a gap at the neck so the eyes stay the brightest thing on the head, and they thin within 5 m of the camera. They burn only on the near side of the line, so the Heart's guardian, in the Deep's graded air, keeps its seams alone. They go out once its kneel settles, as the seams do, and fade by day. `wardenFlame` in `src/creatures/wardenFlame.ts` holds their reach, their band, their gap and their light.
- **Its painted skull:** the two sockets slope up from the bridge of the nose. Each eye sits in a black hollow under a burning brow, with a soot nasal wedge between and under them, burning cheekbones and a burning tooth line across the snout. The painted cracks run beside the sockets, so the eyes burn white-hot inside a ring of the skull's own orange, and the grain's embers keep a quarter of their light over the skull. The cracks go out once its kneel settles, as the seams do. `wardenFace` in `src/creatures/ashenMaterials.ts` holds their places and light.
- **Its eyes at range:** they stand a little out of its deep brow, and from 14 m out to 26 m they grow with distance, so each holds its size on screen and the pair shows from the wall-walk across the yard.
- **Its check:** `--clearance` beside `--kind warden` plays every clip, frame by frame, at both levels, and poses the whole surface on each. It prints each watched pair of its regions that meets, such as an arm and the trunk, the head and an arm, or the skirt and a root foot, with the frames, or `clear`. A face blended across two regions counts in each its mean weights hold it in, and a crossing counts where one of its faces lies wholly in its region.
- **What it lets cross:** the faces that cross at rest, where the body's bark plates overlap, printed as joins, and two faces nearer at rest than the level's mean edge, printed as its crease. Those are one joint's skin folding as it bends, such as the throat under a bowed head. An arm swung through the chest starts tens of centimetres off and counts. It first proves itself on three poses: the left arm swung through the face and through the chest, and the left foot turned down through the hem. It stops if any misses.
- **The ground:** the build raises the hips of each clip that plays once, frame by frame, by what its lowest point stands under the idle's first frame, and prints each clip's raise as `GROUND`. A kneel, a lunge or a fall would otherwise put a knee or the hem under the floor. The idle, the walk and the gallop keep their feet on the ground, since those key the gait's speed. `FLOOR` prints each clip's lowest point after it, and `WINDING` names any coal that is not closed or whose faces look inward.
- **Its clips:** the heavy's gait, notice and death, played on its own rig, and its own idle, blow, staggers, kneel, turns, roar and throw. Its idle plays the heavy's twice over 5 s, with two breaths that lift its chest and shoulders and one shift of its weight from leg to leg, its trunk tilting back over its hips and its head turning its antlers. Each is sized to read from 7 to 12 m. Its death opens its knees as it goes down, so it falls onto its knees rather than folding its shins up through the skirt, turns its right arm off the skirt as it lands, and eases its head through the snap.
- **Its blow:** a two-fisted slam keyed on the library rig by `scripts/creatures/slam_keys.py`. Its weight goes back as both fists rise wide of the antlers. From the front the face stays between them until the hands drop. The [last round](pine.md#the-last-round) sets the length of the lift for a tree strike. The Heart's guardian plays the same lift over its own wind-up. The fists climb for the first two thirds of the lift, then drop to contact at frame 15 of the clip at 30 frames a second. The Warden holds low a beat and stands again within 0.6 s. If a defender stops the strike, the room and every page play `hit-left` or `hit-right` on the side hit. Both stagger clips start with the arms partway up the lift and drop them over six frames. A page that drew the lift blends from its last pose over those 0.2 s. The hit and its zones start as the strike stops. The trunk reels away from the hit, one arm flies back and the crown follows. It buckles over the planted feet and recovers in 0.8 s.
- **Its turns and roar:** `turn-left` and `turn-right` step its feet round a quarter turn in 0.6 s, the lead foot on the turn's side first, each leg solved to where its foot stands, with its hips and trunk moving over the planted foot. The clips keep the root still, since the room turns the body, and start and end on the idle's first pose. Each fits a 90 degree turn of the body, played whole, twice for a half turn. Stopped partway, one foot stands a step off the idle's stance, so a shorter turn or a cut is for the herd to blend. Its `roar` rears its chest with its head thrown back and its arms out, then drives its head and chest forward and holds there shaking, over 1.33 s. The Pine's Warden roars on notice while the Heart's guardian keeps the ordinary notice.
- **Its throw:** `throw` hurls a brand with its right hand over 2.2 s, its feet planted. Its weight goes back by 0.2 s, then its right arm draws back and up, the brand over its antlers, as its chest bows back over that side and its left arm reaches at the target. Its hand holds nearly still from 1.13 s to 1.43 s while its body sinks and coils over its back foot. Then it whips over and lets go at 1.6 s, frame 48, where the middle of its hand stands 1.24 m to its right, 6.14 m up and 1.29 m ahead, at its size. It bows into the follow-through and ends on the idle's first pose. The Pine's Warden throws at the wall walk between strikes.
- **Its kneel:** a fall into a held pose on one knee, over 1.0 s. Struck, it rears back with its arms thrown out, then its legs give and it drops to the knee by 0.8 s. Its left thigh stands upright over that knee on the ground, with that foot on its toes behind it, and its right knee is up with the right arm reaching down its outside, the hand at the knee. Its trunk stands near upright with its head bowed, so the kneel reads apart from the blow's landing, whose trunk folds level. Its antlers stand at about two thirds of their standing height, and its robe rests on the ground round the knee. The herd plays the kneel while the Pine's boss kneels, and its embers cool to a dim ash over the fall. The embers light nothing in the rules.
- **Its shots:** its head, the weak spot at 2x, is its long skull in three capsules. Its antlers, forearms, hands, skirt and root feet take zones at its body's damage where they stand outside its capsule, the skirt's and roots' by heading round it. Each gait holds one set over its whole stride, whose phase the room does not know. Its blow, staggers, notice, kneel, turns, roar and throw hold each frame's own, with at most 20 hem capsules. The room sends each frame's list to every page near it. The room follows the kneel from its start. The data is `src/weapons/wardenZones.ts`. `test/creatures/wardenZones.test.ts` shoots rays at the drawn mesh from four sides through every frame, from the ground to over its antlers. No visible part misses, a doubled ray passes within 0.3 m of the skull, 0.6 m in the gallop, and a part's zone stops a ray within 0.75 m of the drawn mesh.
- **Between its frames:** a timed set fits one frame, and the room holds it for a step of 50 ms, while the page blends two frames. So a hand in its slam's rise and fall or its throw's whip, which moves up to 1.5 m between two frames, stands off its zones for a moment. Judging it on its bones would end that.
- **Its capsule:** still the body every other shot meets, 2.464 m round, so a shot about a metre in front of its chest lands as a body hit. Zones on its model's bones, as the common's, would make the capsule movement only.

## The lookout

The lookout stands in Deep 1 at 62° and 694 m from the Pine, outside the PvP zone. Its gate faces the south-east post. Two commons patrol outside its walls. The guardian holds the yard and its fall opens the strongbox to each credited player.

## The watchpost

The watchpost stands at 51° and 800 m from the Pine, on low ground below the ridge that the south-east road climbs. Its gate faces the road's end, and its worn track reaches it.

- **The yard.** The watch forts have a 36 m yard. The tower stands by the back wall, with a breach beside it and a worn path to the trees. The gate faces the open middle, where the guardian stands in front of the tower. The stockade uses the kit's palisade runs and fallen stakes.
- **The strongbox.** The hut, fire pit and strongbox stand near the tower's foot, with room to circle the guardian. A warm lantern lights the hut's open front. The worn path from the gate leads to the strongbox, which faces the same way when its reward becomes available.
- **The watch.** The commons walk a 21 m loop beyond the wall. A thrower stands 24 m out in the gate's lane, and Deep 3 adds a heavy to the side. A player can bring the watch into the yard.
- **The cut.** The forest leaves the yard and the patrol's full circle clear, along with the gate side out to 28 m and the track toward the road. The trees beyond the breach provide cover.
- **The watch lamp.** The cab's blue-white lamp lights while the guardian stands, with a glint at a distance and a halo from dusk. The same site ledger turns both off when the guardian falls and relights the lamp on its return. The three nearest forts can cast light from the lamp.
- **On the map.** The map carries the watchpost's tower mark [after a visit](#the-sites-on-the-map). The compass carries it within 200 m, as it does for every fort and working.

The yard's models use the watchpost kit's painted timber and stone. The tower, runs, gate posts, and hut walls have room colliders. The worn tracks follow their anchors in the wider yard.

The tower, the palisade and the gate each draw in one material slot, the home's weathered timber. The road post draws in that same timber slot, plus a second slot for its lit lantern glass. `models/one_slot.py` builds them, and its corner colours carry what the stone, iron, roof shakes, moss and cloth wore apart. Past 200 m the tower draws `watchpost-far`, and past 105 m a run draws `watchpost-palisade-far`: the same outline in plainer parts, as `yardLevels` in `src/landmarks/yardReach.ts` declares. Both swap past the 84 m to which the room keeps a character a page already holds, so a far level never stands between two characters who can see each other. The room's solids read the near models alone.

## The watch

A guarded site's own creatures guard it: the Deep's shade and caster as built, at its depth's health. The site stands, walks and stands them again, apart from every cell and from who may open a chest. Each site's watch keeps its fallen guards' times on an entity of its own. The code is `src/landmarks/guards.ts`, and the Deep's hunt in `src/deep/population.ts` notices, chases and gives up for them. The watchpost's watch is the following.

- **Who stands:** three shades walk one loop 21 m round the yard, a third of a loop apart, at 1.4 m/s. A caster stands in the gate's lane, facing the road, and the guardian stands in the yard before the tower. The watch is the same by day and by night.
- **When they stand:** while a player is within 80 m of the yard's middle. Each stands at its post, or at a point 45 m round the yard where a player is within 40 m of the post, and walks to the post. A fort's watch gives each guard room to stand. The watch goes once nobody is within 120 m and none of it chases.
- **The room's bound:** a woken site's guards stand all at once or wait for bodies under [the room's bound](deep.md#the-rooms-bound). A fort first needs a place for each guard. Its guardian waits with that watch while the other sites use the queue. A crowded fort return can use spaces between the usual ring points and waits if it still cannot fit. See [where each site shows its status](#the-sites-on-the-map).
- **A waiting site's reach:** a site whose guards wait keeps its place in the queue while a player stays within 120 m, the reach a standing watch keeps. A fort whose guardian's return was warned of, or waits, wakes its watch out to 120 m too, so the watch asks ahead of its guardian and the guardian never stands while its watch waits for room. A withdrawn ask keeps no such reach. A watch still down on its own return stays down, and its guardian stands without it.
- **Noticing:** by the watch's own reaches, longer than a wild creature's: 14 m for a shade and 25 m for the caster by the lamp every character carries lit, and 25 m and 40 m by a gunshot. A fort's thrower notices gunshots up to 25 m away when choosing a target. A guard notices only a player it sees: a palisade run, a trunk or the tower's foot hides the player.
- **A pick strike.** A player who hits a site's vein from inside the yard makes a noise at the vein. Only that site's watch can notice it, within 25 m of the vein. The guard still needs sight of the player, as it does for gunfire.
- **The caster's warning:** it stands 1.2 s on its notice, turning to the player with its notice clip, where every other Deep creature stands 0.4 s. Its blow is the claw as built.
- **The hut:** its back wall and sides are solid, so they stop a character and a creature's sight as the palisade does.
- **Getting away:** a guard gives up 3 s after it last saw its player, or past its leash, 28 m for a fort's common from where its chase began and 25 m for the caster from its post. A camp's common has a 30 m leash.
- **The return:** a fallen guard stays down until the site's last guard falls, the clear. The watch is due back 90 s after the 80 m wake reach empties, or 5 minutes after the clear while players stay, whichever comes first. After the bark, the watch can return while a player stays within 120 m, even if everyone has stepped past the 80 m wake reach. Guards prefer positions at least 40 m from every player and can use closer positions after a warning. Fort guards still need space clear of players, other guards and the guardian. The clear lasts until the watch can stand under the room's body limit. A camp's chest goes when its watch returns. A site nobody nears keeps its clear and its chest past the due time, until a player comes within 80 m, where no warning is pending. A guardian keeps its own return. The numbers are `guardReturn` in `src/landmarks/sites.ts`, and the rule is `readGuardReturnAt` in `src/landmarks/guards.ts`.
- **The bark:** 5 s before the guards are due, a common's call sounds from the yard and each player within 120 m reads "The guards stir. They stand again in 5 s." The return second the bark names then holds. It sounds only while a player is within 80 m to wake the site, so where nobody is, or the room's pass came late, it comes when a player nears, and the guards are due 5 s after it. The warning holds while a player stays within 120 m, so a step out past 80 m and back sounds no second bark. Once nobody is within 120 m before the guards stand, it is taken away, and the next to come hears it again.
- **A fight left unfinished:** once nobody is within 120 m and no guard stands, the watch drops the fight, so the fallen guards stand again with the rest the next time a player nears. A kill drops its ember coal as any Deep kill does. The cells round the yard keep their counts, and the cells whose middle lies inside the clearing hold no shades, since the guards stand in their stead. At every guarded site, the cell that holds the site's middle holds none either.

## The chests and the credit

A second party may join a guarded site's fight. For a camp, fort or the Heart, each player the fight credits opens its chest once. A burnt camp's chest stands at its chest's spot when its last guard falls, and goes when its guards return. A watch fort's and the heart's stands when its guardian falls and belongs to that fall. It closes as the guardian stands again, which is at the second it is due back or later, once a player nears and the room's bound has a body for it. A restart keeps it until then. Either goes with its shares taken or not. A camp's chest stands to the right of the fire as you enter through the gate. A sulfur working stands no chest. The code is `src/landmarks/chest.ts`, its rule `judgeCampChestOpening` in `src/landmarks/record.ts`, and the credit `src/landmarks/credit.ts`.

- **Credit:** the room keeps each site's fight from its guards' standing to its clear: each player's health taken from the guards, kills and revives. At the clear, a player is credited who took at least 10% of the full health of the guards that stood for the fight. So is a player who revived another in the site's fight and who also landed a hit on its guards. A last hit alone earns nothing. A revive belongs to the fight whose guard knocked the revived player out, at any distance, and to no fight once that one has cleared or dropped. A revive after a knockout no guard dealt belongs to the nearest fight under way within 60 m of the reviver, a guard of its watch chasing or a hit landed. One in the step of the last guard's fall counts. The list is bound then, so a tag landed late earns nothing. A fort's guardian credits by the same rule, as [the guardians](#the-guardians) say.
- **Shares:** each hit counts against the health its guard had when it landed, so a guardian that grows as a crowd joins dilutes nobody's earlier hits. Where nobody reaches the tenth, as when eleven players split a fight evenly, every player with half the top player's share or more is credited, if the players together took a tenth. So a last hit after damage no player dealt earns nothing. Every hit of one step counts against the health before any of them grew it. A clear no player earned stands no chest. The rule is `listCredited` in `src/landmarks/credit.ts`.
- **Example:** two Deep 1 guards of 30 health stand, 60 in all. One player takes 37 and another 20, so both pass 6 and each opens the chest once. A third who arrives as the last guard falls and lands 3 earns nothing, even with the last hit.
- **Opening it:** E takes the player's whole share into the bag, or nothing where it does not fit, and the same share waits for the next press. Once per credited player each clear, with no daily lock. The chest draws open to a player it holds nothing for, and offers no press. A press that reaches it anyway reads "No credit from this fight." or "You took your share of this chest."
- **Its moment:** a successful press plays on the opener's page, `src/landmarks/chestMoment.ts`. An iron latch gives and the lid rattles for 0.25 s, then the lid swings open over 0.45 s on a dry hinge and comes to rest on its stop with a heavy wooden thump. The sound is three CC0 recordings of real hardware with no chime, built by `scripts/sounds/chest_sound.py`.
- **Inside it:** the open chest shows plank walls over dark sacking, a tied sack and an oilcloth bundle under a rolled blanket piled near its rim at the back, and a coil of rope, a tin and straw in front. Embers burst and the hollow glows warm as it clears the rim, the glow dying out over 1.4 s. The glow is one unlit disc with no light, gone when it dies. As it rests, each stack the chest gave pops in under the screen's middle with its count, 0.13 s after the last. The last stands 1.2 s before the first leaves, and each travels to the pickup feed, where its line lands, `src/landmarks/ChestReveal.tsx`. The share is in the bag from the press on. A burst at the chest and a sound distinguish a plain share, a draw and a hoard.

## What each chest pays

Each place pays from one table, `sitePay` in `src/landmarks/pay.ts`, read by one roll, `rollPay`. A row holds a sure part every opener takes and a list of draws. Each draw takes one number from a seeded stream and picks one lot by its chance, or nothing. Every credited player rolls a share of their own, from the chest's seed, which the room draws from its stream when the chest stands, and the player's id. Every number is a first table, which the economy run sets later.

| Place                | Sure part                            | Draw                                                                                                    |
| -------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Camp                 | Its depth's embers: 8, 12, 16 and 20 | 25% one trunk of its depth's wood, 10% 16 or 24 sulfur, 2.5% a bandage, 2.5% six hot rounds, 2% a hoard |
| Watch fort, Heart    | Three of its depth's camps' embers   | A tonic from level 5, a bandage below it, always                                                        |
| The PvP zone's cache | An ember sum                         | Three hidden draws by the opener's level, as [the cache](#the-pvp-zones-cache) says                     |

- **The wood:** a trunk is the first-tier yield of a tree of its depth, 32 wood in Deep 1, 24 blackwood in Deep 2 and 24 heartwood past it.
- **The hoard:** five times a camp's embers in all, the roll's tail.
- **The tier:** a share reads by its tier, its counts in the notice's colour and a coin's sound with the first stack: the floor alone plain, a draw brighter, the hoard in the accent with its own coin. A fort's sure supply reads as the floor.
- **The spark:** a fort's guardian pays its group its spark, as [the guardians](#the-guardians) say, apart from the chest.
- **In the PvP zone:** a camp's or a fort's chest there gives 2.5 times each material it rolled, and its draws keep their odds, as [the zone's yield](wedge.md#the-richer-yield) says. A supply never scales.

## The later forts and the heart

Eight more watch forts use the watchpost's kit, each with its gate and a 40 m cut toward the Pine, `laterForts` in `src/landmarks/sites.ts`. The heart, `heart`, keeps the cut and stands its own yard, as [the heart's yard](#the-hearts-yard) says. Each holds a guardian whose fall stands a chest. Deep 3 and the heart field a heavy.

| Site             | Place                  | Depth | Its watch                        |
| ---------------- | ---------------------- | ----- | -------------------------------- |
| Near east fort   | 359 degrees, 653 m     | 1     | 2 commons                        |
| Near north fort  | 274 degrees, 676.5 m   | 1     | 2 commons                        |
| Zone fort        | 188 degrees, 800 m     | 2     | 3 commons and a thrower          |
| South-east fort  | 38 degrees, 830.5 m    | 2     | 3 commons and a thrower          |
| Inner south fort | 87 degrees, 830.5 m    | 2     | 3 commons and a thrower          |
| Far east fort    | 6 degrees, 981.5 m     | 3     | 3 commons, a thrower and a heavy |
| Far north fort   | 280 degrees, 950 m     | 3     | 3 commons, a thrower and a heavy |
| Far south fort   | 77 degrees, 975.5 m    | 3     | 3 commons, a thrower and a heavy |
| The heart        | 317 degrees, 1,106.6 m | 4     | 4 commons, a thrower and a heavy |

The heart stands in Deep 4 toward the north-east corner, between the far east and far north forts, the farthest guardian from the Pine, and inside the map's drawn disc. Its guardian is the warden with the heart's slam, at the heart's health and return in [the guardians](#the-guardians), and its chest pays as the Deep 4 fort's, as [what each chest pays](#what-each-chest-pays) says. The map and the compass draw it as a crown, from the engine's icon set.

### The heart's yard

The heart is a giant burnt stump on open ash ground, its hollow lit by a bed of coals, with room round it to fight the warden. It has no palisade, gate, tower or hut. The code is `src/landmarks/HeartYard.tsx` and the stump's family `src/content/heart-stump.ts`.

- **The yard:** a clear circle 44 m across, `heartYardRadius`. The stump stands upright 8 m back from its middle with its hollow toward the approach, so the fight has an open half before the hollow and a way round behind.
- **The stump:** about 10 m tall to its broken crown, its tallest splinter near 15 m, and about 20 m across its roots. Its trunk splits open on its front into a ragged hollow 7.8 m high and 2 m deep, a heap of coals filling its back. Its roots leave the trunk as low arms that dive under the ash, with ember cracks along them and up its foot. The model is `models/heart-stump.py`, with a far level from 60 m.
- **Its solid:** the stump's baked mesh, round its bark's ridges and its roots' low ramps, and bent in through the hollow to the coals' front, at most 1.1 m from the mouth. A player walks up onto a root, reaches the chest at the mouth and stands no deeper than the warden's slam reaches.
- **The chest:** in the hollow's mouth, facing the approach, before the coals.
- **The warden:** at its post 9 m to the side of the hollow and 8.5 m before the stump, so the hollow shows past it from the approach, clear of its foot from the post and from any point 4 m round it.
- **The watch:** four commons walk a 24 m loop round the yard's rim. The thrower and the heavy post 26.6 m out on the open half's two sides.
- **The glow:** the hollow's coals and the roots' veins burn ember orange while the warden stands and dull to a smoulder once it falls, eased over about 1.6 s. A glint at the mouth carries the lit hollow past the far level, and by day smoke rises off the crown, within the reach a camp's smoke shows from. The ember orange tells the heart from a fort's cold lamp at a distance.
- **Its light:** a warm point light over the coals stands with the forts' lamps among the three sites nearest the camera, so the heart takes no light past the forts' limit.

Deep 4 runs 90 m from 1,050 m to the border at 1,140 m. The heart's watch reaches 56.6 m in toward the Pine and its clearing 30 m out, so both fit. The site sheet moved the heart from 315 degrees at 1,100 m, where its ground rose 6.2 m across 52 m, to 317 degrees at 1,106.6 m, where it rises 4.7 m.

## The sites on the map

The room records a camp, fort or sulfur working when the player's character comes within 80 m, the site's guard wake distance. The mark and its card stay on that player's map after they leave or reload the world.

Group members discover sites individually. A signal still points to the site while it runs. The reader can open a camp, fort or working's card after their own visit. A new player can see the Heart, road posts and a timed mark for the shared cache.

The map shows the state of each guarded site it carries, so a player never walks to an empty yard. A mark is its kind's glyph in a disc, whose look is its state, and the legend names the looks:

- **Ready:** the glyph whole in a bone ring.
- **In a fight:** red, with a heavier ring and a halo, while a guard chases a player or a player's hit has landed on its guards since they stood.
- **Cleared:** dimmed, its ring broken, while its guards or its guardian are gone or on their way back.

A mark carries its short kind name from the district's view, such as "Fort" or "Sulfur", and its whole name once it is chosen. Its card holds the name, what stands there and why a player goes in two plain lines, and its state in words:

- **Ready:** "Ready".
- **In a fight:** "In a fight: join it".
- **Resetting:** "Guards back in 1:12" from the clear to the guards' return, and "Guards back soon" once the return has passed while its guards wait for a player to near the site.
- **Watch waiting.** A sulfur working reads "Guards waiting" while its watch waits for room. A burnt camp, a fort or the Heart reads "Patrol returning" in that state. The watch's waiting line has no countdown. [The watch](#the-watch) explains how long a site keeps its place in the queue.
- **Guardian returning:** "Guardian returning" at a fort or the Heart while only its guardian waits for room. If the watch has a countdown, the card keeps it.
- **Guardian countdown:** "Guardian back in 8:12" while a guardian is down. A fight of its watch takes the state first, and the card keeps every countdown the site holds.

Select a discovered camp's mark to read its state on the map card. The [help signal](#signal-for-help) stays public.

The nearby tracker can also show the closest camp within 80 m whose watch is fighting, resetting or waiting. It hides that status inside a home's ring during its night. While the first session's cards run, their step keeps the tracker, and the camp's card stands under it as a quiet line with its signal's key or button, so a newcomer reads it as an offer beside the step. After them the camp's card leads. For site actions, it uses that camp when it is within signal reach. Otherwise it uses the first site in reach, in the game's list order.

A camp approach card gives the camp's direction, such as "Burnt camp to the north". A site action card adds a direction to its title when another site with the same name is within signal reach. When an action card includes another camp's status, that status appears below the help prompt or signal countdown and names the camp's direction. The tracker picks the card through `useSiteCardHere` in `src/map/campApproach.ts`.

The room writes each state on a change to a ledger entity every page holds, `SiteStatesTrait` in `src/landmarks/siteStates.ts`, which is never saved. The words are `src/map/siteMark.ts` and the looks `src/map/SiteBadge.tsx`. A signalled site takes the flare's orange, its label the countdown, and the site's own state stays on its card.

## Signal for help

A player within 60 m of a fort, a camp, a working or the Heart can signal for help. The flare shows its destination on every player's map and compass for 3 minutes. The same player can signal again 5 minutes later. The map's card for the site carries the action. While the player stands there, the tracker's card shows the button on a touch screen or points to the map on a desktop. The code is `src/map/signals.plugin.ts` and `src/map/SignalLook.tsx`.

- **The mark:** the compass shows the site's glyph and countdown in orange. The map draws a ring 60 m around the site. Players who have visited the site also see the badge and the card's countdown, such as "Help called, 2:41 left".
- **The button's words:** "Signal for help", or greyed "Stand at the site to signal" or "Signal again in 4:12". The room refuses a signal from past the site or inside the wait, and judges the character's place alone. It keeps each player's wait by player id, so a leave and a join keep it.
- **What it shows:** the site and when its mark ends, never who sent it. The marks ride a ledger entity every page holds, since the world's own traits stay on the room. Nothing is saved.

## The PvP zone's cache

One shared chest stands in the PvP zone, in Deep 2 at 175° and 780 m, `pvpCache`. It stands again at every half hour of the wall clock, :00 and :30, and stays until its first opener takes it whole. A room that starts at :29 resumes that half hour and arms the next at :30. The code is `src/landmarks/cache.ts`, and its rule `judgeCacheOpening` in `src/landmarks/record.ts`.

- **The pack.** Four commons and a heavy of Deep 2 stand when the cache arms. The chest says "Clear the guards first." until all five fall. A fallen guard stays down until the next half hour. If the room is full, the pack waits in the site's queue for room for its missing bodies.
- **The yard.** A stone plinth holds the chest, red cloth marks the trunks, and a brazier and three low logs surround the clearing.
- **The pay:** 120 to 160 embers and three draws, never scaled by the zone. Draw one is kit by the opener's level: to level 6 six hot rifle rounds or two bandages, from 7 six top rifle rounds or a tonic. Draw two is raw: 32 to 48 sulfur or two trunks of the opener's depth's wood. Draw three is nine times in ten a second lot of draw one or two, and one time in ten the ember sum three times in all. The draws are not announced: the place and the time show ahead, and the prize is a surprise.
- **The seed:** one a half hour, drawn from the room's stream at its first claim and kept in its record, so a refused claim and a restart never roll it again. An opener of another level reads the same seed through the table of that level.
- **A full pack:** refused, and the same prize waits.
- **The count:** each claim adds one to the taker's count of cache claims, `CacheClaimsTrait` in `src/landmarks/chest.ts`, kept in the player's record in each world, toward the zone's earned looks.
- **First opener:** the room answers presses in order within one step, so two players who press it in the same step take it once, the first whole and the second refused with the minutes to the next.
- **On the map and the compass:** its mark shows while this half hour's cache stands, and from 5 minutes before the next once taken, on the compass from anywhere. A page that joins at :28 shows the mark, since the next is due. A line on the HUD gives the minutes in the 5 before each half hour.
- **Taken:** `PvpCacheTrait`, on a ledger entity every page holds, tells every page when it was last taken, so a taken cache's mark goes wherever the reader stands.

## The errand on the tracker

The tracker's first errand past the line is Deep 1's burnt camp nearest the group's home, after the first build and the first charcoal rounds, as [the lantern's page](lantern.md#the-first-hours-cards) lists the cards. Its steps, "Clear the burnt camp in the Deep" and "Open its chest", mark the camp on the map while active.

## What is saved

- **Site discoveries:** the visited site ids in the player's record for this world, under `landmarks.siteDiscoveries`, version 1. A missing field starts with no sites found. The room drops removed ids and repeats when it restores the list.
- **The cache's record.** The room keeps its id, taker and opening time, prize window and seed, and guard falls by slot under `landmarks`. Version 2 accepts older records with no guard falls. The record stands on its own entity, so replacing the chest leaves the record in place. On restart or checkpoint restore, the room keeps the seed and taker and restores each guard still standing in the current half hour.
- **Each player's cache claims,** in the player's record in each world, under `cacheClaims`.
- **Each sulfur vein's spent second,** with the world's other node states, so its next dawn is read across a restart.
- **Each fort's guardian record.** The `guardians` save keeps the last fall's Unix second and the groups that earned a first clear. It also keeps whether the guardian has stood since that fall. An older version 2 record with a fall and no return marker waits for the guardian to stand. Version 2 drops the per-player daily totals from version 1.
- **Each standing camp's and fort's chest:** its site, its credited list, who took a share and its seed, under `clearChests`, version 1, so a restart keeps a fort's and the Heart's untaken shares until the guardian's return. A camp's is dropped at the restart, since the restart stands its guards again and so ends its clear.
- **Other watches.** A restart stands a camp's, fort's or working's watch again and clears its fight.
- **Dropped:** a fort's, the heart's or a working's daily chest a world saved before the daily lock went, which the chests system destroys, so its row leaves the world's record at the next save. A world's `homeFittings` record, the watch lens's, stays in the record untouched, and nothing reads it.

## Adding the next site

A site is one row of `LandmarkSite` in `src/landmarks/sites.ts`, added to `landmarkSites`. Every row holds its id, its name, its kind, its middle, its gate's bearing, its yard's radius and its cut. A guarded row adds its depth, its patrol or commons' posts, and its caster's post or none. A watch fort adds its chest's spot, a camp its nodes and its chest's spot, a working its veins and their base yield, the cache its depth and its chest's spot, and a post its light's radius and its stash's spot. A new watch fort also needs the following:

1. Its guardian's depth, which picks its spark and its row of [the pay table](#what-each-chest-pays).
2. Its models, a kit script under `models/` and a row in the catalog, and its yard's placement in `LandmarkYards.tsx` where its shape differs from the watchpost's.
3. Its site, from `pnpm --dir games/last-light sites:place` by [the sheet's rules](#where-the-sites-stand). Every input the ladder needs from a site keeps a row outside the zone, its yard and its way from the line clear of the zone's edges: a sulfur working in each of Deep 1 through Deep 3, a fort for each depth's spark, and the heart.

A row with a depth stands wholly in that depth: its yard, its clearing, its patrol's loop with the 30 m its shades chase past it, and every post of its guards and its chest. `test/landmarks/sites.test.ts` checks every row, so a row near a depth's edge moves out along its bearing.

Every number on this page is an estimate for the maintainer's play check.
