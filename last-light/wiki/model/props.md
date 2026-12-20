Last Light's props are drawn in the painted register, each listed under The models below. Each is coloured in its corner colours, a warm lit top and a cool shade, under the wood's grain or its own painted map.

## The models

Each model has its Blender kit under `models/`, and one script per model calls its kit:

- `lantern_kit.py` builds the lantern and the hand lamp.
- `props_kit.py` builds the hand lantern and the fence.
- `pack_kit.py` builds the keeper's rucksack, its loads and the lantern's tin hood.
- `rock_kit.py` builds the rocks and the claim's stones.
- `coal_kit.py` builds the ember coal a Deep kill drops.
- `sack_kit.py` builds the cargo sack a knockout drops.
- `wood_kit.py` builds the stump and the log.
- `home_kit.py` builds the home's pieces on its parts. `home-stairs.py` and `home-garden-bed.py` build the plank stairs and yard garden bed on its palette and `one_slot.py`.
- `table_kit.py` builds the crafting table's three tiers on the home kit's parts.
- `guns_kit.py` builds the revolver and the long gun, each moving part a model whose origin is its pivot. A refit's part stands on the gun's origin, or on the hinge where it swings with the revolver's break, as [the weapons page](../mechanics/weapons.md#the-guns-models) says.

`spawnite model make <name>` runs a script and writes `public/assets/<name>.glb`. The stump and the log live under `public/assets/forest/`, where `model make` writes nothing. So `models/make_forest.py` runs their scripts in Blender with the make's own export, from the game's folder, and `spawnite model bake` follows:

```sh
blender --background --factory-startup --python-exit-code 1 --python models/make_forest.py -- stump-cut
```

| Model                                                | What it is                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lantern-post`                                       | A hewn post 2.35 m tall with an arm and a brace, a lantern hung from the arm's end, its glass's middle 1.7 m up.                                                                                                                                                                            |
| `home-*`                                             | The home kit's pieces, from `models/home_kit.py`, as [the home page](../mechanics/home.md#its-look) lists them. The `-stone` facings' files stay in the game's assets, and no piece draws them.                                                                                             |
| `home-stairs`, `home-garden-bed`                     | Open-riser cabin plank stairs on notched stringers (4 by 4 m, 3 m rise) for the ramp piece, and a timber raised garden bed with tilled loam and opaque vegetables for one 2 m cell. Both draw in one opaque `home-wood` slot.                                                               |
| `home-crafting-table`, `-2`, `-3`                    | The crafting table at tiers I, II and III: a plank bench with hung tools and a leg vice, then iron bands, vice, anvil and bar stock, then blackwood, copper, a crest and a grindstone. One slot, the chest's oak.                                                                           |
| `hand-lamp`                                          | A brass hand lamp with a clear glass chimney, wire guards and a bail, its origin at the bail's grip for a hand.                                                                                                                                                                             |
| `hand-lantern`, `hand-lantern-bail`                  | The keeper's carried lantern, its own object: six panes on a drum base, a door, guard wires, a riveted band, a beaded cap under a smoke hood, 0.42 m from its foot to the grip. Its bail is a model of its own, its origin the grip.                                                        |
| `lantern-hood`                                       | The small peaked tin hood the carried lantern wears over its cap, on the lantern's own origin, the grip, so it draws where the lantern draws.                                                                                                                                               |
| `revolver`, `revolver-break`, `revolver-hammer`      | The top-break revolver's frame and grip, the grip at the origin of the gun's axes `src/weapons/gunHolds.json` writes, its barrel and cylinder, their origin on the hinge's pin, and its hammer, its origin on its pin, as [the weapons page](../mechanics/weapons.md#the-guns-models) says. |
| `blackwood-rifle`, `blackwood-rifle-bolt`, `rifle-*` | The long gun's bare single shot, the grip at the gun's origin, its bolt on the bore with its handle level, and each refit's part on the gun's origin, as [the weapons page](../mechanics/weapons.md#the-long-guns-refits) lists them.                                                       |
| `pack-rucksack`                                      | The keeper's rucksack, empty: waxed canvas from belt to shoulders, a strapped flap, two corner pockets, a coal pouch glowing through three vents, a bedroll on top, and the lantern's hook on his left, whose seat is its `lantern-hook` node.                                              |
| `pack-rucksack-far`                                  | The rucksack's far level, 648 triangles in its one slot, its glowing vents kept whole, from the same script, `models/pack_kit.py`: another keeper's pack draws it past about 25 m from the camera, scaled by the lens, and the player's own pack never does.                                |
| `pack-timber`                                        | The pack's wood load on the rucksack's origin , slung under its foot in hemp: two pine billets under a split half.                                                                                                                                                                          |
| `pack-stone`, `pack-timber-stone`                    | A course of split rock, and two billets under flat rock. Neither is drawn, since no rock rides as cargo.                                                                                                                                                                                    |
| `pack-ember`                                         | An iron fire tin with a pierced lid on the rucksack's left side, hung on the side's lower strap.                                                                                                                                                                                            |
| `fence-split-rail`, `fence-post`                     | A 3.6 m bay of two split rails, and the hewn post that stands at each bay's ends, so a run shares its posts.                                                                                                                                                                                |
| `ring-stone`, `rune-stone`                           | A knee-high granite stone of the claim's ring, and a leaning standing stone with a small lantern laid on its face.                                                                                                                                                                          |
| `seam-stone`                                         | A boundary stone of the wedge's line, 0.95 m tall, with a seam of red resin up its front and its back.                                                                                                                                                                                      |
| `ember-coal`                                         | Three lumps of charcoal, 0.3 m across, their crust checked across and along its grain, each check's walls and a broken face over a core in `coal-glow`, deep red at a check's lip to yellow orange at its core.                                                                             |
| `cargo-sack`                                         | A tied burlap sack 0.65 m across, drag folds down from its neck, a welt up one side and a patch of older jute sewn on askew, both in pale twine, its neck under two turns of cord whose knot binds an ember in `sack-glow`, which the game draws unlit.                                     |
| `rock-painted-*`                                     | The forest's granite boulders and their far levels.                                                                                                                                                                                                                                         |
| `stump-cut`, `log-fallen`                            | A cut stump on root flares and a fallen log with sawn ends, both used across the forest.                                                                                                                                                                                                    |

Each lantern's parts are three materials, named by what they are: `-wood`, `-iron` or `-brass`, and `-glass`. Home pieces with separate material slots can use `home-wood` for logs, `home-plank-wood` for boards, `home-iron` and `home-stone`. The chest has one `home-oak-wood` slot for its darker boards.

## What they wear

`src/forest/propMaterials.ts` dresses every part in the engine's painted surface. A `-wood` part also takes `public/assets/props/painted-wood.webp` along its UVs, a near-white painted grain its corner colours tint: flattening in the sun from 6 to 20 m, and brushwork at the feet and under a lamp. A home piece's wood facing takes `public/assets/props/painted-timber.webp` instead, its corner colours a grey tan. It is weathered timber: long dark furrows with a lit ridge beside some and broad silvered patches. The grain shows whole in the sun to 12 m and is flat by 30. A log's sawn end draws the furrows as its rings, and its bark is greener toward its ends and underside, where the damp holds.

The guns' parts carry their finish in their files, baked by `models/gun_bake.py` on UVs of their own: a colour map and a metal and roughness map. The rifle's body takes 2,048 texels square, the revolver's frame and break and the rifle's heavy shroud 1,024, the rifle's bolt, magazine, cuff, brace and scope 512, and 256 for the hammer and the rifle's second band. The steel is a dark satin grey, worn bright and polished at its broken edges, with darker clouds and hollows. The revolver and rifle finishes are on [the weapons page](../mechanics/weapons.md#the-guns-models). The grip, the stock and the canvas carry a fine speckle, the canvas a plain weave over it, and the brass is rubbed bright at its edges. `src/forest/propMaterials.ts` draws the maps whole, with no painted grain, under the painted surface's light, and draws each gun's resin lit.

A gable roof's shakes take `painted-shakes.webp`, four painted shakes in one image: a silvered one, a brown one split twice, a dark damp one with pale lichen and two narrow ones side by side. `build_gable_roof` gives each shake one of them by a seeded draw that never matches the shake beside it or the one it laps, with its own width, butt, twist and thickness, so the roof reads as shakes laid by hand. `scripts/props/paint_shakes.py` paints the image.

The moss is shells of its own, `home-moss`, a few millimetres over the bark and the shakes, cut from `painted-moss.webp` at their alpha: a broad cushion, a long run along the grain, a cluster and a round one. `home_kit.py` lays up to two on a log, on its sides and toward its top, more often near a sawn end, and some on the shakes low on the roof. Each takes its shape, size and mirror by its own draw, so no two in sight are one stamp. The log walls come in three draws, `home-wall`, `-b` and `-c`, and `readWallDraw` in `src/home/draws.ts` picks one by a wall's cell, so walls side by side, across a corner or a storey apart never wear the same draw, and stands some turned end for end. `scripts/props/paint_moss.py` paints the image.

The doorway, window, kiln, gable roof, camp cart, and watchpost fire each draw in one slot. Blender records each face's paint layer, so the material can read the original timber, shake, stone, or moss map using that face's UVs. The moss atlas still cuts its shells at their edges. The Blackwood openings keep their timber stain. The gable roof keeps its rendered shake colors and records the owner's configured stain on the material.

The cargo sack's `sack-cloth` takes `public/assets/props/painted-burlap.webp` along its UVs, a tile every 0.3 m: a plain weave of jute, a thread about 5 mm, with broad stains. The weave shows at the feet and flattens in the sun from 3 to 10 m, and the stains stay. The seam's welt and the patch are pieces of their own over the cloth, since its corners are 3 cm apart on the belly, and the patch's weave turns on the sack's. `scripts/props/paint_burlap.py` paints the image.

The ember coal's `coal-crust` takes `public/assets/props/painted-char.webp` along its grain, a tile every 0.1 m of the model, and its relief, `painted-char-normal.webp`. They hold fissures 2 to 6 mm apart along the grain, short checks across each ridge between two, and silver crowns. The grain shows at 0.6 of its contrast at the feet and flattens from 3 to 12 m. `scripts/props/paint_char.py` paints both.

The coal's `coal-glow` is unlit and draws the file's corner colours times its strength. The engine's [exposure weight](https://wiki.spawnite.com/engine/graphics/exposure-weight/) holds it at 0, so a check shows one orange on screen at every hour, though the noon's exposure is twice the night's. Its strength keeps the night's exposure once, the look it was tuned to. The glow on the ground round it takes the same hold, and by day a third of its night's strength, where the sun would drown it.

`src/effects/heldGlow.ts` holds the game's other glows the same way, each tuned under the night's exposure: the rune's mark and halo, the wedge's seam and halo, the cargo sack's ember and the rucksack's coal. The guns' resin and the carried lantern's glass and core are held too.

A home piece's `home-stone` takes the boulders' painted stone map, `public/assets/props/painted-stone.webp`, under the boulders' own painted surface, `floorRock`. Its UVs are projected from their three axes, a tile every 1.4 m. So a stone a player builds or breaks reads as the floor's granite.

A `-glass` part is a faint unlit film, so a flame inside shows through it, and the lamp a few centimetres away does not wash it white. A post's flame is cut at its outline and draws first. The carried lantern draws no flame, but a soft core added over its glass, as its section says. A lit lantern's pane writes its depth, so the look's height fog, which reads the depth, fogs its glow where it hangs and not at the far ground behind it; a dark pane writes none, so the ground seen through it keeps its fog. `src/models.ts` registers each model with its material.

The carried lantern's panes also take `public/assets/props/lantern-glass.webp`: three panes side by side, and `props_kit.py` lays each pane on one of them. Each is brightest round the lamp's core and darker and clearer toward its posts, with a light soot band under the top, a faint glint on a slant and dust in its corners. No soot plume rises through the middle, since a plume drew a flame's tip there.

The image's colour multiplies the glass's, and its alpha is the whole opacity: a quarter to three fifths on clear glass and up to three quarters under the soot band, so the soot reads against the lit coat at night. The glass is held through the frame's exposure, as the coal's glow is, so the panes do not glow as a film in the noon sun. `scripts/props/paint_lantern_glass.py` paints it.

## The photographed wood

The Deep's branch debris came photographed, and `definePaintedTimber` in `src/forest/propMaterials.ts` paints it by material name. Each named part's photograph becomes the shared wood grain, or the floor's painted cover for `moss` and `soil`, in a flat tint. The deadfall's bark and bare wood wear their own scans repainted instead. `scripts/wood/paint_wood.py` filters each map so its plates and fissures stay where the UVs put them without the photograph's grain. The tint is the photograph's mean, warmed toward the spruces' bark. The part keeps 0.7 of its normal map, so the bark's ridges stay as form, and drops its occlusion and roughness maps. The grain is a copy that carries the photograph's UV transform, where a file names one.

The model names only the images the paint keeps, the bark's and wood's normals `deadwood-bark-normal.webp` and `deadwood-wood-normal.webp`. Run `scripts/wood/drop_replaced_images.mjs` after rebuilding the model to drop the images the paint replaces.

The bark's map is weathered as well: the script greys it with moss in its darkest fissures. The dead wood's surface keeps 0.85 of its map's grain in the sun, flattening from 10 to 30 m, so the bark reads from the shoulder camera.

## The lantern's glass

The engine stands every model turned half round, so the lantern's glass hangs 0.5 m along the lantern's -x. `src/lantern/LanternView.tsx` puts the lamp's light there, and gives each lantern its own glass with `createLanternGlass`. The view lights the glass by the lamp's fuel each frame through `setLanternGlow`: a pale film when dark, and warm amber brighter than white when lit. The view mounts `PaintedFlame` from `src/lantern/PaintedFlame.tsx` inside the glass, its foot on the fount, and the flame flickers the lamp's light. It is a painted teardrop, a dark root, an orange body and a pale heart toward its tip, in three frames of `painted-flame.webp` it steps through as it flickers, on a card turned to the camera. Its colour times 2.6 passes the bloom threshold at the heart and never at the root, so it blooms as a flame and not as a ball. The image's alpha is feathered across the outline and a half on it, so a post's flame, cut at a half, keeps its outline.

The flame is 0.15 m of the glass's 0.29 m. A lit pane is 0.62 opaque, so the flame shows through its glow. The carried lantern draws no flame, as its section below says.

## The claim's ring and the carried lantern

`src/lantern/ClaimRing.tsx` lays a ring of `ring-stone` round a claim's lantern, on the line where its light ends, a stone every 0.95 m. The ring leaves a gap where the track passes, and the stones either side of it are a size larger and keep the ring stone's round shape, as a gate's posts. Warm light lies on the ground at each stone's foot, a pool reaching in toward the lantern, with an ember in the grass by every fifth stone, drawn and not lit, so it reads the same at every quality level. The pools follow the lamp's share, as [the forest edge page](../scene/forest-edge.md) says: none by day, coming in through the dusk and strong at night, where they lie on the pool's clean edge. The embers glow faintly by day too, as the lantern's flame does.

The ring marks the lantern standing at its spot and follows it. The lantern's level sets the ring's reach, and its fuel sets the glow: dimmed while the fuel runs low, as the lantern's own light is, and out while the lantern gives no light: its fuel spent, or its siege lost, which puts it out till dawn. With no lantern at the spot there is no ring. `src/forest/SpawnProps.tsx` places it at the spawn's lantern, with the fence and the rune stone.

`src/lantern/PackLantern.tsx` hangs `hand-lantern`, its bail `hand-lantern-bail` and its tin hood from the pack's `pack-lantern-hook` node through the engine's `SocketAttachment` with `upright`. The node stands at the seat the rucksack's file keeps as its `lantern-hook`, and rides the pack's own sway. The bail's grip stays on the hook and the glass hangs plumb under it however the back leans. The engine's socket spring swings it as a pendulum of its 0.28 m, 1.06 s, from the hook's acceleration: about 13 degrees behind at a sprint's start in a simulation, and at a stop a swing forward and back past plumb once. It swings little in toward the pack and his head, rests after a gap or a teleport, and a correction's snap pushes it nothing.

The pack's node keeps a name of its own because the rucksack's instanced copy keeps the file's `lantern-hook` node too, and an attachment whose socket two nodes under one body name draws nothing. A test holds that no pack model's file names a node `pack-lantern-hook`.

The carried lantern draws no flame. `src/lantern/LanternCore.tsx` hangs one soft warm core at the glass's middle: a card 0.27 m across turned to the camera, white at its middle and amber toward its rim, added over the glass and held through the frame's exposure. It is steady but for a slow breath of a few percent, and its light keeps the flicker the flame gave it, so the ground round the keeper shows as before. A flame drawn at the carried lantern's size read as a candle in a cage from the play camera.

Its glass glows faint by day and warm at night round its core, and its light lights the character and the ground at his feet. The view adds no gameplay light, since `src/night/light.ts` keeps the carried pool, and a carried lamp is no light for the claim.

## The rocks and the dead wood

`models/rock_kit.py` blocks a boulder out in broad planes, each shaded three quarters of the way from round to flat, so its faces read at 10 m. Its shoulders lie a little pale where they face up and dark as a crevice where they face down. Lichen crusts lie on its sides, a moss cushion in patches over its top, and its foot is darker where it beds into the ground. Its map, a near-white granite of grit, hairline cracks and ragged lichen blotches, is drawn from numbers by the script, 512 px a tile every 1.4 m. The tile runs every 0.7 m on `rock-painted-d`, which the map places at up to twice its size, and the corner colours carry the hue. The map wraps round the stone's sides from its upright axis and lies over its top from above, so the one seam runs under the moss.

`ring-stone` is a worn round stone, its foot tucked in under its widest round and its granite a step paler than the boulders'. `rune-stone` has a broad flat face toward its front, which the mark lies on. `rune-stone` carries the claim's mark, a lantern of our own drawing with its bail, peaked hood, glass, flame and drum base, as ribbons on its face in their own material, `rune-glow`, which `src/forest/propMaterials.ts` draws ember orange. Wider ribbons in `rune-halo` under them draw as a soft glow on the stone round the mark.

`models/wood_kit.py` builds the stump and the log: bark as shallow plates over a painted bark map, 320 texels a metre, beside the barks' 317, and the saw cut's uneven rings, sapwood band, dry checks and grey weathering on a painted rings map. Both maps are drawn from numbers by the script. They wear the dead wood's painted surface, whose grain holds to 30 m.

## The character's finish

The lantern-keeper's colour and ORM maps are finished by `scripts/woodsman/finish.py`, which keeps his mesh, his rig and his UVs byte for byte. It traces each texel of the atlas to the point and the normal it covers on the mesh, so every stroke and patch lands on the body and carries across the atlas's seams:

- **The hair:** locks combed out from the crown, each a streak of its own value with finer strands inside it. The locks are lit on their crests and toward the sky and dark at the roots and the nape, with a soft sheen so the back of his head reads as hair in its own shade. The lock that falls over his forehead, which the atlas painted in the skin's colour, takes the hair's.
- **The eyes:** a pupil, an iris ringed darker at its rim, a catchlight, a darker upper lash line and a wet surface.
- **The coat:** the canvas worn pale on its ridges, cuffs and elbows, dark in its folds, bleached where it faces the sun and grimed toward the hem, its median albedo held at L\* 45.5. The harness's leather is scuffed on its edges, and the material reads the ORM's red channel as occlusion.

The script runs on the VRM before the finish, from commit 30ae3f5f92, and a rerun writes the same maps. `--show hair`, or `coat`, `leather`, `ridge`, `fold` or `occlusion`, paints that mask in grey in place of the finish, for the model check's sheet:

```sh
mkdir -p .work/keeper
git show 30ae3f5f92:games/last-light/public/assets/forest/lantern-keeper.vrm > .work/keeper/base.vrm
blender -b --factory-startup -P scripts/woodsman/finish.py -- .work/keeper/base.vrm public/assets/forest/lantern-keeper.vrm
```

A change to his rig that keeps his maps, such as the fingers below, runs on the shipped VRM and keeps the finish. A new mesh takes the finish again on its own VRM, with the script's head, crown and eye positions read off the new mesh first.

## The character's speeds

The keeper's ground speeds: the jog, the sprint and the aimed walk in `src/movement/speeds.ts`, the shares in `src/game.ts`. He jogs at 3.75, sprints at 6.25 and walks aimed at 1.75 m/s, near Arc Raiders' measured 3.65 and 6.32. Every share was checked against shipped games once. `test/movement/strafeSpeed.test.ts` measures each speed below on a level floor over 1 s. The camera's lock never lets go, so every step but forward takes the engine's direction shares. The sprint lasts as long as Shift is held, with no stamina and no bar, `src/movement/sprint.ts`. An aim, a held trigger or a heal's use refuses it, a press of the trigger ends it until Shift is pressed again, and a thrower's landing brand stops it for 0.6 s.

| Step                    | Jog, m/s | Sprint, m/s | Crouched, m/s | Aimed, m/s | Share of forward |
| ----------------------- | -------- | ----------- | ------------- | ---------- | ---------------- |
| Forward                 | 3.75     | 6.25        | 1.5           | 1.75       | 1                |
| Forward and to the side | 3.75     | 6.25        | 1.5           | 1.75       | 1                |
| To the side             | 2.63     | no sprint   | 1.05          | 1.23       | 0.7              |
| Back and to the side    | 2.44     | no sprint   | 0.98          | 1.14       | 0.65             |
| Back                    | 2.25     | no sprint   | 0.9           | 1.05       | 0.6              |

The ratios sit inside what shipped games use, as [the engine's movement page](https://wiki.spawnite.com/engine/entities/player/movement/#speeds-beside-the-shipped-games) lists them:

- The jog of 3.75 m/s sits inside the shipped jogs' 3.0 to 4.8, beside ALS's 3.75 and Arc Raiders' 3.65.
- The sprint is 1.67 times the jog, where ARC Raiders, Fortnite, Helldivers 2 and Hunt run 1.61 to 1.73.
- The side step is 0.7 of forward and the step back 0.6, Fortnite's measured shares.
- The crouch is 0.4 of the jog, against 0.4 to 0.46. The aimed walk is 0.47 of the jog, under the 0.54 to 0.625 of Helldivers 2's shoulder aim and Arc Raiders' walk.
- A home night's hunter runs 2.5 m/s in any light, as [the night's creatures](../mechanics/night.md#the-creatures) say. So a sprint, which no bar ends, gains 3.75 m/s on one, a jog gains 1.25 m/s, and the 2.25 m/s backward walk loses 0.25 m/s. The kind's own speed, 3.2 m/s, holds for the flame-biter and a camp's guards, and a jog beats it by 0.55 m/s. The Deep's common runs 2.71 m/s in Deep 1 and 2.95 m/s deeper, as [the Deep's chase](../mechanics/deep.md#the-deeps-shades) says.

## The character's clips

The lantern-keeper jogs on a generated take fitted to his rig, as [the jog](../mechanics/keeper-motion.md#the-jog-a-generated-take-fitted) says, and sprints on the library's sprint fitted to his speed. Both play at 0.99 of their pace at his 3.75 and 6.25 m/s. With his own jog and run registered, the engine plays none of its walk or side and back jogs: his side jogs, backpedal and aimed walk in four directions are his own clips, keyed on his rig, as [the side steps](../mechanics/keeper-motion.md#side-steps-backpedal-and-aimed-walk) say. His own idle, and the library's jump and landing and the bought pack's crouch fitted to his rig, play in place of the engine's, and the engine's turns stay. Which crouch the library's default set plays is still open.

`src/woodsman/forestAvatars.ts` registers his own clips. Each but the jog, the sprint, the jumps, the landing, the crouch and the two heals' clips is keyed on his rig, read from his VRM, by `scripts/woodsman/clips.py` with `scripts/woodsman/rig.py`, and `spawnite model clip` turns each into its VRMA. A rerun writes the same files. The heals' wrap and drink are the bought packs' UAL2 `Bandage_Loop` and UAL1 `Drink`, retargeted onto his rig from `scripts/woodsman/heals.retarget.json`, as [the heals](../mechanics/deep.md#the-heals) say. The sprint is the library's UAL1 sprint fitted to 6.25 m/s, rebuilt by `scripts/woodsman/fit-gaits.sh run` from `fit-specs.json`, as [the sprint](../mechanics/keeper-motion.md#the-sprint-the-bought-clip-fitted) says; its arms come from the `run` that `clips.py` keys, so `clips.py run` alone writes the old keyed sprint. `fit-gaits.sh jump run-jump land` rebuilds the jumps and the landing, and [the crouch](../mechanics/keeper-motion.md#the-jumps-the-landing-and-the-crouch-fitted) names its rows. A keyed clip rebuilds this way:

```sh
blender -b --factory-startup -P scripts/woodsman/clips.py -- public/assets/forest/lantern-keeper.vrm .work/backpedal/keeper.glb backpedal
pnpm spawnite model clip .work/backpedal/keeper.glb --clip backpedal --folder public/assets/forest
```

The right side jog's committed clip takes only its left arm from a rerun, by `scripts/woodsman/splice.py`, so its other tracks keep the keys they had before the left arm was keyed out of the lantern. Write the rerun apart and splice it on:

```sh
blender -b --factory-startup -P scripts/woodsman/clips.py -- public/assets/forest/lantern-keeper.vrm .work/strafe-right/keeper.glb strafe-right
pnpm spawnite model clip .work/strafe-right/keeper.glb --clip strafe-right --folder .work/strafe-right
python3 scripts/woodsman/splice.py public/assets/forest/keeper-strafe-right.vrma .work/strafe-right/keeper-strafe-right.vrma public/assets/forest/keeper-strafe-right.vrma leftShoulder
```

The exported GLB also serves `spawnite model check .work/backpedal/keeper.glb --clip backpedal`, the fixed sheet the Models page describes.

The aimed walk and its backpedal take only their arms from a rerun, by `scripts/woodsman/splice.py`, so their other tracks keep their keys from before the free hands were rekeyed. Write the rerun apart and splice its arms on:

```sh
blender -b --factory-startup -P scripts/woodsman/clips.py -- public/assets/forest/lantern-keeper.vrm .work/walk/keeper.glb walk
pnpm spawnite model clip .work/walk/keeper.glb --clip walk --folder .work/walk
python3 scripts/woodsman/splice.py public/assets/forest/keeper-walk.vrma .work/walk/keeper-walk.vrma public/assets/forest/keeper-walk.vrma leftUpperArm rightUpperArm
```

His keyed gaits are planned from his feet by `scripts/woodsman/gait.py`. While a foot is down, one point of its sole holds the ground as the body carries over it at the gait's speed: the heel at the strike, the sole, then the ball as the heel rises. A change to its speed changes the gait's `speed` in the script and the avatar's `clipSpeeds`. The gait prints its own check as it keys: how fast a planted point moves over the ground, which reads 0 when every point holds.

- **The crouch:** the bought pack's low crouch, fitted to his rig, as [the crouch](../mechanics/keeper-motion.md#the-jumps-the-landing-and-the-crouch-fitted) says.
- **The free arm:** the elbow near 90 degrees at mid-swing and the forearm turned a little in, so the fist passes beside the coat's front at the hip, about 0.25 to 0.3 m from his middle, then goes back past the hip. It stands out over the coat's skirt only behind him, which keeps the forearm out of the skirt.
- **The left arm:** free, the lantern on his pack, it swings opposite the left leg as the right arm swings with its own. Since a body's two arms never swing alike, it swings a tenth shorter, its elbow 4 degrees more open and its arm 2 cm further out (`LEFT_SWING_SHARE` in `scripts/woodsman/gait.py`).

His pack rides a damped spring on the back's socket in `src/woodsman/Pack.tsx`, which his body's travel drives: the model root's move in the world, plus the hips' own move in the root's axes. A turn about the root pushes nothing, so a look turn in place leaves the pack still on his back, as a strapped pack turns with the torso. A start, a stop, a jump and each footfall still swing it.

The spring swings at about 2.2 Hz with a damping ratio of 0.6, beside the library jog's 129 steps a minute, so the pack lags each footfall a little and settles with no rebound. As it rides up a footfall it kicks its foot out from his back, since a frame with no hip belt swings from the straps. It moves 2 cm at most either way and 1 cm at most into his back, and tips about its straps up to 7 degrees, its foot out and never in.

His coat's skirt swings on eight chains of VRM spring bones round his waist. The engine steps them on a body above every pose level and holds them at rest below it, as [the character pose page](https://wiki.spawnite.com/engine/entities/character-pose/#how-often-other-characters-are-posed) says. The game's pose levels, `keeperPoseLevels`, take the engine's two and add one under 16% of the screen's height, about 10 m from his camera, that sets no `springBones`. So the chains swing on the player's own keeper, which the page poses every frame, and on another keeper only above 88% of the screen's height. A page opened with `?farPoseGap=engine` takes the engine's two levels alone, for a play check against them. The quality level's `springBones` turns them off, as Minimum does.

`scripts/woodsman/skirt.py` adds the chains to his rig, three joints each from under the belt to the hem. A skirt vertex keeps part of its hips and thigh weights and gives the rest to the two chains beside it, so the skirt follows a striding thigh and swings on after it. At the hem the chains take 10% on the panels over the thighs, front and back, 30% on the sides and 40% at the back's corners, so a running thigh carries its panel rather than coming through it.

`scripts/woodsman/springs.ts` grafts the chains onto the VRM, keeping its rest pose and textures, and writes their spring settings, with a capsule round each thigh. The chains swing in the armature's space, so his travel sweeps nothing back and each step's roll and push still swing them. With them, the avatar's registration in `src/woodsman/forestAvatars.ts` takes `armColliders: { radii: { upperArm: 0.07, lowerArm: 0.06, hand: 0.05 }, bonePrefix: "Skirt" }`, which hold them off his arms. The commands write the VRM with the chains from the one before them, the waist's weights from `scripts/woodsman/waist.ts` at 6f99ade459. Run them from `games/last-light` in a checkout whose history holds that commit, which a shallow clone may not, and each stops the rest when it fails:

```sh
mkdir -p .work/keeper
git cat-file -e 6f99ade459 &&
    git show 6f99ade459:games/last-light/public/assets/forest/lantern-keeper.vrm > .work/keeper/base.vrm &&
    blender -b --factory-startup --python-exit-code 1 -P scripts/woodsman/skirt.py -- .work/keeper/base.vrm .work/keeper/keeper.glb &&
    pnpm exec jiti scripts/woodsman/springs.ts .work/keeper/keeper.glb .work/keeper/base.vrm public/assets/forest/lantern-keeper.vrm
```

The carried lantern rides on his pack, as [the claim's ring and the carried lantern](#the-claims-ring-and-the-carried-lantern) describes.

## The weapons' clips

The lantern-keeper's hands carry a thumb and four fingers, three bones each under Mixamo's names, which `scripts/woodsman/fingers.py` adds to his VRM. It finds them in the hand's own modelled fingers and shares the hand's weights out between the bones by distance. `spawnite model avatar` maps them onto the VRM humanoid's finger bones:

```sh
blender -b --factory-startup -P scripts/woodsman/fingers.py -- public/assets/forest/lantern-keeper.vrm .work/keeper/keeper.glb
pnpm spawnite model avatar .work/keeper/keeper.glb --output .work/keeper/lantern-keeper.vrm
```

The chop is one stroke, `keeper-chop.vrma`, a take NVIDIA Kimodo generated, fitted to his rig on the chop's beat. Its catalog row gives the prompt, the seed and the licence. The take and the scripts that fitted it are missing from the tree. `scripts/motion-fit/chop/stroke.py` starts from the fitted strokes and adds the weight shift, recoil and gaze to both. `src/woodsman/axeHold.json` holds where the stroke's edge bites, which the game's view reads, and the hand and hip the equip and the stow are keyed from. A gather plays the stroke each swing while the hatchet stays in his hand.

He holds the hatchet diagonally, its haft leaning 25 degrees across his palm with the head toward his fingertips, in every state: one hold in `src/woodsman/fittedHolds.ts`, as Unreal's sockets and Unity's hand anchors give an item one place. The stroke is fitted to that hold, so nothing turns in his hand between the carry and the swing.

He sinks onto his rear leg and starts turning his hips while the hatchet is still rising over his right shoulder. The edge bites the bark 1.0 m up and 0.87 m ahead at 0.5 s and stays within 2 cm through the strike mark at 0.52 s. His knees give and his shoulder pulls the edge clear by 0.6 s. It comes back to the opening in one move. A turn back toward the bark would read as a second chop. `test/woodsman/chopContact.test.ts` checks the bite, recoil and recovery. While the hatchet is in his hand at dusk or night, he lowers the lantern to his side.

The strokes chain. Each swing runs 1.2 s and ends on the pose it opens from, so a swing pressed as the last one ends picks the motion up where it stands.

He holds the opening pose to 1.65 s, and the chop's file ends there, on its next key at 1.67 s. The gather plays a stroke another swing may follow to 1.65 s, faded out over its last 0.3 s inside that hold, so the tool's held pose takes his arm from there. The plain pick's shipped file runs on to 3 s, settling into the carry by 2 s, a part no play of it reaches. Each last stroke plays its 3 s file whole, as below. A swing pressed in the hold opens from his raised arm, and a later one from the carry. A press fades its stroke in on his upper body over 0.3 s, and on his legs too where he stands, as below, so a swing from the carry lifts the hatchet over the draw to the top rather than opening on the drawn-back pose.

The swing that spends a node plays the last stroke, `keeper-chop-last.vrma`, to its file's end: the stroke to 0.53 s, then the hatchet out of the cut and down in one move that slows into the carry by 2.1 s. As the tree gives way he looks up the trunk, then follows it down with his head and shoulders as his weight comes forward. The press picks it when one swing is left. Where another player's hit lands first, the hit that spends the node swaps the plain stroke for its last stroke at his strike, from where it stands, at the upper body's default fade. The two strokes are one until then, and their edges stay within 10 cm by the time a page 0.12 s late hears of it. Legs that held the plain stroke come onto the last one over 0.2 s.

A stroke always plays on his upper body, and that play is the stroke's one record. Where he stands on the ground, uncrouched and with no steer under 0.15 m/s, the same clip plays on his whole body from the same second, which gives him its legs and its hip turn. Pressed standing, the stroke takes them at once, over its own 0.3 s fade. A step, a jump or a crouch lets them go to his gait over the whole body's play's own fade, 0.3 s for legs the press gave and 0.2 s for legs carried onto a last stroke. A body holding them with no steer keeps them up to 0.25 m/s, so one drifting at the line keeps them. A steered body stands for a stroke only where the gait stands it: its ground speed, rounded as the room streams it, is 3 cm/s or less. He leans on a walk that a rock or a wall holds still. A slide along its face is a walk.

A stroke pressed on the move takes his legs if he comes to a stand by 0.42 s, in time to have them whole by its strike mark, 0.52 s for both tools. They fade in from the upper body's own second over 0.2 s, or the time left before the strike, at least 0.1 s. So walking up to a rock and clicking as he lets go of the walk still bends his body into the hit. So do legs a step let go, on a stop by then. Later his legs stay on the gait to the stroke's end, so a late stop ends on his idle legs under the swinging arms, never on the stroke's planted feet. A stroke clicked while he keeps walking, crouched or in the air swings over his gait. A last stroke that takes over a stroke carries the legs it held. `src/woodsman/strokeLegs.ts` plays the two, as Valheim and Rust swing over a walk and plant only a standing swing (from memory).

A knockout lets go of the whole stroke, and a newer clip on his upper body, such as the tool's unequip, takes its place. The swing's end and the strike keep their ticks: each is read from the swing's 1.2 s, never the file's length. The 0.45 s is provisional, an estimate, until a play check settles it.

`scripts/woodsman/chop.py` keys the hatchet's way between his belt and his hand, as [the gathering page](../mechanics/gathering.md#take-a-tool-in-hand) times it. `src/woodsman/toolPose.ts` registers each clip with its marks:

- **The equip, `keeper-axe-equip.vrma`:** the stow run backward, 0.7 s on his upper body, so his legs keep walking. His hand reaches his belt, takes the haft at 0.26 s, its `taken` mark, and brings the hatchet up into the carry by 0.7 s, its `carried` mark.
- **The carry, `keeper-axe-carry.vrma`:** one frame of the carry, his arm hanging loose a little out from his side, the haft sloping down ahead of him and out to his right, the head ahead of his knee and the edge down. The slope keeps his wrist inside its range. The held pose `keeper-hatchet` holds his right arm there over every gait, and his spine and head follow the gait. Held out from his side, the hatchet stays out of his hip on every gait and out of his calf on a crouched step, as `test/woodsman/passThrough.ts` reads them.
- **The unequip, `keeper-axe-stow.vrma`:** 0.7 s on his upper body. From the carry the head swings back under his hand by 0.16 s, comes over his belt by 0.26 s and down into it by 0.32 s. His hand lets the hatchet go from 0.36 s to 0.44 s, its `stowed` mark, and the next item comes out from there.

The pick's stroke comes from the bought pack by `scripts/woodsman/packStroke.py`. `packStroke.retarget.json` beside it is the retarget's spec, and `packStroke.json` holds each stroke's marks in its loop. The fit keeps the pack's body, legs, left arm and the path of the right wrist, and solves his right arm round one grip on the tool, inside the joint table's ranges. The shipped pick clips come from an earlier arm solve, turned after by `scripts/motion-fit/pick/straight.py`, as below. This solve writes the pick a narrower elbow and would undo the turn, so the script refuses both pick strokes.

The script also refuses a stroke whose point stands more than 1 cm from the hold's bite at 0.5 s, or more than 3 cm at the 0.52 s strike mark. The hatchet's equip, carry and stow are keyed by `scripts/woodsman/chop.py`, from `games/last-light`:

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/woodsman/chop.py -- public/assets/forest/lantern-keeper.vrm .work/axe-equip/keeper.glb axe-equip &&
pnpm spawnite model clip .work/axe-equip/keeper.glb --clip axe-equip --folder public/assets/forest
```

Name `axe-carry` or `axe-stow` in place of `axe-equip` on both lines for the others. After a change to the carry, rebuild both strokes from `games/last-light`. The script reads the fitted clips at commit `af01b43d1a8`, runs `scripts/woodsman/land.py` to land the felling arm on the current carry, then keys the body over the planted feet.

```sh
uv run --no-project --with numpy --with scipy python scripts/motion-fit/chop/stroke.py
```

To update the room's copy of the tracks in `src/models.clip-tracks.bin`, run `pnpm nx models @spawnite/last-light` from the repository root, then `pnpm exec spawnite model bake --rig` from `games/last-light`.

`land.py` eases in the turn from the fitted stroke's end to the carry from 0.6 s to 1.35 s, inside the move that takes the hatchet out of the cut, and the arm then goes on with the stroke's own way down onto the carry by 2.1 s. `test/woodsman/chopContact.test.ts` fails a felling stroke whose arm ends off the carry. The equip and the stow print how far the wrist stands from the grip on the hatchet at his belt: 6.9 cm on this rig at the grab, the hand held clear of the coat's skirt, which the view's blend makes up.

While a tool is in his hand, the engine's held item closes his right fist on the haft by the tool's fitted hold, `src/woodsman/fittedHolds.ts`. A stroke's clip lets the engine's grip go, so while his upper body plays one `src/woodsman/WoodsmanTool.tsx` closes the fist after the pose.

The pick's stroke is one stroke, `keeper-pick.vrma`, with its last stroke `keeper-pick-last.vrma`: the pack's `Mining_Loop` fitted by `packStroke.py`, from `src/woodsman/pickHold.json`, its trunk's turn held inside 33 degrees. `scripts/motion-fit/pick/straight.py` then turns his right arm so the pick strikes straight ahead of him. It brings his free elbow forward as he stoops, clear of the lantern that hangs upright as the pack tips. `scripts/woodsman/pick.py` keys its equip, carry and unequip. That file holds where the pick sits in his hand, its haft through his closed fist, and where its point bites. Neither tool shows on his body out of his hand. Its equip, `keeper-pick-equip.vrma`, raises it from his hanging hand into its carry in 0.4 s, `keeper-pick-carry.vrma` holds it there, and its unequip, `keeper-pick-unequip.vrma`, lowers it in 0.4 s.

The stroke keeps the chop's beat, its strike mark and recovery. He raises the pick high over his head by 0.4 s, then drives it down as he stoops, the point into the stone's face 0.32 m up, 0.37 m to his right and 0.77 m ahead at 0.5 s. The point stays within 2 cm of its bite at the strike mark, then lifts with the follow-through, 10 cm off by 0.6 s.

Seen from above, the haft comes down in the upright plane along the way he faces, in front of his right foot, and lies straight ahead of him at the strike. The pack's arm left it 38 degrees to his right there, his forearm turned palm down so the haft stood out of his fist to the side. The turn rolls his forearm about its own line from the raise's top to the hold, swings his arm 0.18 m out and 0.22 m down at the strike, and tips the pick down at the wrist by 11 degrees. It keeps the joint table's ranges and his elbow's width, 0.92 of the carry's at the narrowest. `test/woodsman/pickStrike.test.ts` holds the haft within 10 degrees of his facing through the downswing. Onto a stone lower than that, the warp bends him forward by up to 12 degrees, as [the gathering page](../mechanics/gathering.md) says. A gather plays the one stroke each swing. Its model is `pick.glb`, generated with Meshy, its row in the catalog.

The weapons' clips, each keyed every frame by `scripts/woodsman/guns.py` from `src/weapons/gunHolds.json`, the poses the game's view reads too, close his fingers on the grip, the fore-end and the string. Each is `keeper-<clip>.vrma` beside his VRM, registered with its length and marks in `src/weapons/gunClips.ts`:

| Clip                        | Length | Mark                 |
| --------------------------- | ------ | -------------------- |
| `revolver-draw`             | 0.4 s  |                      |
| `blackwood-rifle-draw`      | 0.4 s  |                      |
| `revolver-stow`             | 0.4 s  | `stowed` at 0.4 s    |
| `blackwood-rifle-stow`      | 0.4 s  | `stowed` at 0.4 s    |
| `revolver-reload`           | 2.4 s  | `loaded` at 2.4 s    |
| `blackwood-rifle-reload`    | 3.0 s  | `loaded` at 3.0 s    |
| `blackwood-rifle-top-up`    | 2.5 s  | `loaded` at 2.5 s    |
| `blackwood-rifle-rechamber` | 1.3 s  | `chambered` at 1.3 s |

The same script keys the rifle's two one-frame held poses, `blackwood-rifle-raised` (the shouldered aim) and `blackwood-rifle-lowered` (the low ready), each `keeper-<clip>.vrma` beside his VRM. `src/weapons/keeperHolds.ts` registers them on the rifle's held pose rather than in `gunClips.ts`.

A rifle action's key can turn the right hand with `rightFingers` and `rightPalm`, in the gun's axes, close it with `rightGrip`, and move its point off the point it names with `rightOffset`, in the gun's axes. The view places and turns the hand the same way, and the clip curls the fingers toward that palm. So the thumb presses a reload's rounds home from beside the receiver, and the rechamber's fingers close on the bolt's knob from under it.

The revolver's reload keys the left hand the same way, with `left`, `leftFingers`, `leftPalm` and `leftPole`. A `"free"` key leaves it to the body's own pose, the arm hanging at his side, and a `{"break": [x, y, z]}` point sits on the barrel and cylinder, which turn down with `hinge`. The view alone closes the left fingers, from `leftGrip`, and shows the round from `leftRounds`. Its `revolver-reload-opening` keys replace the clip's over a play's first 0.4 s, wherever in the clip the play starts. The clip, which always plays from its start, keys that opening first.

Between two keys the left hand turns as one turn, the shorter way round. Where two keys turn the hand nearly opposite, as the cylinder's and the pouch's do, the pouch's is set so that the shorter way keeps the forearm's roll within its range. The wrist reaches out to 96% of the arm's length at most, so the elbow always has a plane to fold in. The hand bends at most 60° off the forearm's line before the forearm takes its roll, and then the wrist's own range clamps it, as the joint table reads it.

Any action's `<action>-opening` keys replace its clip's over a play's first seconds, read by the play's own time, so a play that starts partway into its clip, such as a top-up of fewer rounds, opens the same way. The rifle's `blackwood-rifle-top-up-opening` works the bolt open and reaches the pouch by 0.15 s, where every top-up round's own keys are. A key's `lean` and `headDown` bow the chest over its two upper spine joints and drop the head, in degrees, and the clip keys both, so it carries the drop on every page.

A draw runs from each weapon's `holster` in `src/weapons/gunHolds.json` to its hold, and a stow back. The holster's `at` and `turn` place the weapon at its start, `via` is the point its path passes at the draw's middle, `viaTurn` its turn there, and `pole` the way the carrying elbow bows at the holster. The hold's `supportJoins` is the share of the draw the other hand joins from, between 0 and 1, 0.7 where left out; 1 joins it at the draw's end. The view and the script read the same fields, so a change to one moves both.

The script also keys `<gun>-low-ready`, the low ready the view alone draws, for the model check's sheet; it is neither converted nor registered. A shot's kick is the engine's recoil on each gun's hold, in `src/weapons/keeperHolds.ts`.

A change to a hold or a gun's timing is keyed again by the same two steps for each clip:

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/woodsman/guns.py -- public/assets/forest/lantern-keeper.vrm .work/keeper/keeper.glb revolver-reload &&
pnpm spawnite model clip .work/keeper/keeper.glb --clip revolver-reload --folder public/assets/forest
```
