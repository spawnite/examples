The mine scene is the farm's fourth map, the mountain mine, 42 by 50 cells, a road's walk north of the harbour's craft street. It is an open mountainside, its mouths and ore seams in the rock faces. This scene covers the mountainside. One room lies behind each mouth. The player mines at the mouths from outside, for the copper ore the harbour's smith forges into tools and the quarry's stone. It has no bed. The harbour's inn has none yet either, as [the harbour's page](harbour.md) says. The scene is `src/scenes/Mine.tsx`, on the map `src/maps/mine.json`. The places the scene's code stands its pieces at are one table in `src/maps/minePlaces.ts`.

## Reached from

The harbour's craft street runs on north from the square through the trees to the map's edge, where a gate stands across it, face on to the camera, shut until [its three steps](harbour.md#the-road-to-the-mine) are met. The character arrives a few steps in from the mine's road at its south edge, facing north toward the mountain. That road leads back to the harbour. The playtest step "To the mine" takes the player there from any map, opening the roads to the harbour and keeping the harbour with the mine road's steps met, so the road opens by its rule as the player arrives and the walk back reaches the square.

## What is in it

- A meadow at the mountain's foot, 1 m up, with the cobbled road running north from the south edge over a plank bridge.
- A stream from the mountain's top down the east flank: over a fall into a gorge beside the yard and the hut, over a low fall onto the meadow's level, then west across the meadow under the road's bridge and out through the west rock. Its banks are the kit's `bank` block, so the character crosses it only on the bridge.
- A lower terrace 2 m up, reached by a stone stair, where the road bends east, and the miners' hut beside the bend, a one-storey stone house with its door to the south.
- The yard's terrace 3 m up, reached by a second stair, its worked dirt yard before the rock face, where the road ends.
- The rock face, 3.5 m over the yard, stepping back twice to 9.5 m at the north edge. Two mine mouths open at its foot: the main one straight up the road, with crates beside it where ore waits for the road, and the west one.
- A ledge east of the main mouth, 2 m over the yard, up its own stone stair, with the third mouth in its back face.
- A quarry cut in two steps into the west flank, its lane running west from the yard.
- An ore seam beside each mouth, a boulder veined rust-orange, and two stone boulders at the quarry's foot, as the next section says.
- The farm's HUD, guide, menu, camera and look, and the card that says what a map ran while the player was away.

The walked ground is sized to what stands on it, so each walk ends at a mouth, a seam, the quarry or the hut: the yard is about 25 cells wide and 8 deep, and the rock west of the meadow is 11 cells wide. Rock closes every side of the walked ground, rising away from it. The kit's `stone` block lays that rock, which no one walks through, and its `mine-entrance` object frames each mouth against its face.

## Mining

Each mouth has its seam at its foot, to one side, so a door can later stand in the mouth itself. The west mouth's stands in the alcove west of it. The main and ledge mouths' stand east of each, where the play camera frames them clear of the goal plate. Each stands a metre out from the face, in the sun rather than the face's shadow, and its broad copper patches read through the view's depth blur. `mineSeams` and `mineQuarry` in `src/maps/minePlaces.ts` place them, and `seamRules` in `src/farm/gathering.ts` holds a seam's numbers:

- **A seam** takes 4 swings of the pickaxe and gives 2 to 3 copper ore from the last. It lies as rubble for 90 seconds, then regrows for 90, so it stands whole again 3 minutes on.
- **A quarry boulder** swings by the farm's boulder rules: 3 swings, 2 to 3 stone, back in 2 minutes.
- **The round:** the three seams give 6 to 9 copper ore. The smith's three tools take 32, about four to five rounds, or about 15 minutes of mining.

Copper ore, `FarmItem.CopperOre`, goes to the smith's forge. Once the smith has forged all three tools and the gallery's door stands open, it sells for 10 coins at the stall, at Posy's till less [her wage](harbour.md#the-hill) and to the foundry's ship, so the player never sells what the smith still needs. The mine's inside brings other ores, so the good is named for its metal.

## The mouths

Each mouth is boarded across, and each opens as a door to its own room of the mine's inside, a map of its own, `src/scenes/MineInside.tsx` on `src/maps/mineInside.json`. `src/farm/MineMouths.tsx` draws the boards and `mouthRules` in `src/farm/mineDoors.ts` holds their prices:

- **The main mouth** takes 2 stages of 75 coins, 4 wood and 2 stone, each press that pays a stage taking down two of its four planks, as a house is repaired. Once both stages are paid, its door leads into the copper workings.
- **The west mouth** takes 3 stages of 100 coins, 4 wood and 3 stone, and leads into the flooded drift.
- **The ledge's mouth** takes 3 stages of 150 coins, 5 wood and 4 stone, and leads into the crystal gallery.

Each mouth is its own road in `src/farm/maps.ts`, named by its door, `west`, `main` or `ledge`: its threshold in the mouth, and where the farmer comes out, 2.2 m before it, facing south. Through a door, the next scene opens on black, which lifts on the farmer at the landing at the foot of its tunnel, facing in. `requireRoomDoor` gives the road into a room and `requireRoomWayOut` the way out of the room the player stands in.

## The inside

One map of 66 by 19 cells holds the three rooms apart in rock, west to east, under the kit's cave look with no sun. `src/maps/mineInsidePlaces.ts` holds each room's grid and its spots, each with a stable id, numbered from the room's north-west corner as the design's layouts number them.

The copper workings, 16 by 11 cells, are a loop round a block of rock, lit by torches, with a rail up the east lane to a winch at the north-east turn. Their finds, from `workingsNodes` in `src/farm/mineInside.ts`:

- **Six copper seams** set into the walls, each worked from the floor cell before it: 3 swings, 1 or 2 copper ore, back in 2 minutes.
- **Two coal seams:** 3 swings, 1 or 2 coal, back in 3 minutes. Coal, `FarmItem.Coal`, sells at the stall for 8 coins.
- **Two stone boulders**, on the farm's boulder rules.
- **Rubble** sealing an alcove in the west wall. Three swings clear it once, and the alcove's cache pays 200 coins, once.

Isla's cart stands beside the landing, and her crate beside it, as [Isla, the miner](#isla-the-miner) says. Three free floor spots are the room's geode spots. The south face of the central block is the rock a later update opens into a pocket. [test/maps/mineInsideLayout.test.ts](../../test/maps/mineInsideLayout.test.ts) checks that every node's stance is reachable from the door with every fixture in place, on the map's cells. [test/farm/mineStances.test.tsx](../../test/farm/mineStances.test.tsx) checks the same on the navmesh the room bakes, which a villager walks, with Isla's cart and crate standing: each node's stance holds floor within an order's reach, all on the landing's side. Her crate stands in the bay beside the door, since one on the south lane would cut the landing off from the loop.

### The flooded drift

The drift, 18 by 11 cells behind the west mouth, is a dark cave split by a stream that falls from a pool in its west wall. One plank bridge crosses it. The stream's bed stands a metre under the floor. The layout lays its shores at the water's edge with no bank cell, so `src/farm/MineDrift.tsx` stands an unseen wall over each run of water either side of the bridge. A low unseen wedge at each corner of the bridge's ends turns a farmer who walks at it up to 0.8 m off its middle onto the deck. The far shore, a metre deep, is off the navmesh, so no villager walks there. Its finds, from `driftNodes`:

- **Four iron seams**, three in the far shore's back wall and one by the door: 4 swings, 1 or 2 iron ore, back in 5 minutes. Iron ore, `FarmItem.IronOre`, goes to the shops' second steps, and sells for 15 coins with copper once the smith has forged all three tools and the gallery's door stands open.
- **A coal seam** in the far shore's back wall, beside the westmost iron seam, on the workings' coal rules.
- **Four torches** set in the rock, out at first. A press lights one for good.
- **Five glowcap patches** in the grotto at the east end, which the farmer walks through. A press picks one glowcap, `FarmItem.Glowcaps`, and the patch grows back at the next dawn, however many pass. Glowcaps sell for 12 coins.
- **The grotto's cache**, two rubies, once. With no room in the bag, it opens and waits, and pays at a later press.

Two free spots, one by the water, are its geode spots, and the rock between the bridge and the grotto is its pocket.

### The crystal gallery

The gallery, 14 by 11 cells behind the ledge's mouth, rings a black chasm on two heights: a lower floor by the door, and a ledge a metre up round the back, reached by a stair of two treads on each side. A shaft of daylight falls on the vein by day. Its finds, from `galleryNodes`:

- **Six amethyst clusters** round the ring, glowing violet: 3 swings, 1 amethyst, back in 15 minutes. Amethyst, `FarmItem.Amethyst`, sells for 15 coins.
- **The vein** in the back wall behind the ledge: 6 swings, three with the forged pickaxe, for 4 copper ore and 2 amethyst, and a ruby one time in five. Its load is rolled at the first try of its last swing and kept until the bag takes all of it at once, through a reload too. Cut out, it stands dark until the next dawn. While it stands whole, its light lies gold on the west stair's treads and foot, glinting, by day and fainter by night, so the player sees from the stair's foot whether the climb pays. A ruby, `FarmItem.Ruby`, sells for 60 coins.
- **A stone boulder** by the door.
- **The cracked wall** on the ledge's east end. Four swings open it once, and the niche behind it gives a fossil and 150 coins.

### A geode a day

Each room holds one geode a day on one of its geode spots, picked by the day and the room, so every load picks the same: a round stone broken open over glowing amethyst, which two swings split. It gives amethyst one time in two, three copper ore one time in four, a fossil one time in five, and a ruby one time in twenty, rolled once as the vein's load is. At each dawn an untouched or spent geode moves to the day's spot, and one cut partway stays with its swings until the dawn after it is spent. Missed dawns land as one geode, a reload makes no dawn, and a geode never lands on the spot a farmer stands on.

### The fossil shelf

The miners' hut on the mountainside carries a shelf of six places on its front wall, `src/farm/MineShelf.tsx`. A press with a fossil, `FarmItem.Fossil`, sets it on the next place and pays 50 coins, in the same step. The sixth fills the shelf, its frame turns gold and the farmer cheers, and from then the stall buys fossils for 30 coins.

The bag holds a slot for each good, 23 of them, and the inside's last five goods, iron ore in Materials and the rest in Finds, came with these two rooms. A bag saved with fewer slots loads into the larger one with each of its stacks.

## Isla, the miner

Isla lives in the third hill house on the harbour. Once the drift stands open, her day brings her to her cart in the workings from 06:30 to 21:00, with an hour at noon. A handshake by her cart hires her, its prompt reading "Hire to mine the workings". `src/farm/mineJob.ts` holds her job and `src/farm/Miner.tsx` draws her on both maps.

- **Her sources.** She mines the workings' seams and boulders one at a time, the nearest whole one first, and starts a source at most every 40 s, slower than the player. Only the source she swings at is hers. A source the player has struck stays the player's, and she takes another. Her swings never count as the player's seams for the chapter.
- **Her cart.** She tips six goods at a time into the crate beside the landing, which holds 36. She keeps one of the good the load holds most of as her wage, a tie going to copper, then coal. A load under six at 21:00, or a crate with room for fewer than six, is tipped with no wage, what fits in that order. She starts no source until the crate has room past her cart.
- **Time away.** Off the workings, through a night and while the game stands closed, she works her hours on the jobs' common rules, as every job does.
- **Her road.** Her day's exits join the harbour's mine road end to the workings' landing directly. The kit's exits join two scenes only, so she never shows on the mountainside.

## The mine's chapter

The route's chapter here is "Bring ore to the smith", with six steps, which `src/farm/goalPlate.ts` names. It shows from the walk up the mine's road, once the road stands open. Each step reads a milestone the land save keeps, so the plate shows the first step that is built and not met, in order. A step met out of order stays met, such as a vein cut before the workings.

- **"Mine copper at a mouth"** marks the nearest whole seam on the mountainside. It is done once the player spends a mouth's seam, or once a tool is forged.
- **"Open the workings and mine there"** leads to the main mouth while the bag holds its next board's cost, and to what that board lacks otherwise, then through the main door to the nearest whole seam in the workings. It is done once the main mouth stands open and the player has spent a seam there.
- **"Forge a tool at the smith"** leads down the road to the forge, as [the harbour's page](harbour.md#the-craft-street) says. While the bag holds less copper ore than the cheapest tool takes, it leads to the nearest copper seam on the mine. It is done once the smith forges a tool.
- **"Open the drift and cross its bridge"** leads to the west mouth, then into the drift to the bridge's near end, and from there along the bridge to its far end, so the dog never leads over the stream. It is done once the west mouth stands open and the player has stood on the far shore.
- **"Hire Isla as the miner"** leads into the workings, then to Isla by her cart. It is done once the player has shaken her hand, and stays done if her job later ends.
- **"Open the gallery and cut the vein"** leads to the ledge's mouth, then into the gallery to its vein. It is done once the ledge's mouth stands open and the player has cut the vein out.

Inside, a step whose target stands in another room leads out of the room the player stands in first, then to the door of the room it needs. A step on another map leads out of the room toward that map. The chapter ends once all six are met, and the plate then shows the best-paying order.

The land save keeps each mouth's seam by its name, `west`, `main` and `ledge` in `src/maps/minePlaces.ts`, rather than by its place, so a later layout that moves a seam keeps its state.

The land save keeps the mine's part as it keeps every map's, under the map's name, and a load returns the player to the mine when the save was read there. The mountainside's part keeps each mouth's stage and the fossils on the shelf.

The inside's part keeps each node by its spot's id, with the reward its last swing rolled and the bag has not taken. It keeps each seal's hits and whether it stands cleared, and each cache, whether it stands open and whether its reward is paid. It keeps every torch lit, each glowcap patch's day picked, the day the vein was cut out, each room's geode and the drift's and the vein's milestones.

It also keeps the room the player last stood in, and the door a crossing under way leads through. A load inside returns the farmer to the place the engine kept, or to the landing of that room where that place is no longer ground. The record keeps the door whose threshold the farmer stood on, as the door counts them, and a load from it stands the farmer at that door's landing, facing away from it, once. A farmer a load stood off a door crosses as they first walk onto it. A save taken during a crossing finishes it on load, the farmer arriving at the door's far end as the screen lifts from black. The inside's part also keeps the first seam the player spent in each room, which the chapter's room pips read.
