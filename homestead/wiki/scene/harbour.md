The harbour scene is the farm's third map, the harbour market town, 80 by 64 cells, a road's walk east of the village. Its market square trades from the first visit. The quay opens once the player builds it, as [the quay](#the-quay) says, and the craft street the same way, as [the craft street](#the-craft-street) says. The hill opens once the player opens its bridge, as [the hill](#the-hill) says. The inn's beds come in a later layer. The scene is `src/scenes/Harbour.tsx`, on the map `src/maps/harbour.json`. The places the scene's code stands its pieces at are one table in `src/maps/harbourPlaces.ts`.

## Reached from

The village's cobbled road runs on from its square past the inn, bends south and runs through the trees to the map's south edge, where a gate stands across it, face on to the camera, shut until its three steps are met, as [the village's page](village.md#the-road-to-the-harbour) says. The character arrives a few steps in from the harbour's road at its west edge, facing east. That road leads back to the village. The playtest step "To the harbour" opens the road past its steps and takes the player there from any map.

## What is in it

- The cobbled road from the west edge into the square, lamps and flower beds beside it and kitchen gardens south of it.
- The market square, cobbled, open to a bay of still sea behind a stone harbour wall. The market hall and the inn front it on the north, a house either side of the road in on the west, and two houses on the east. Seven market stalls stand round it, most in two rows with lamps between them, and an eighth in the middle with benches facing it. The well stands at the square's south-east corner, before the east house. Lamps light the square and the promenade along the harbour wall, where four benches face the bay.
- A sand beach west of the square with a fire in a stone ring and seats round it, stepping down to its shore at the water, a stand of trees behind the market hall and the inn, and the forest round the north, west and east.
- Three districts, each shut at first and showing its building sites behind. The player builds the quay and the craft street and opens the hill, as [the quay](#the-quay), [the craft street](#the-craft-street) and [the hill](#the-hill) say:
    - The quay, on the headland east of the bay, behind a gate across its lane, with two warehouse sites and a plank pier, cargo stacked on both and two rowing boats moored at the pier. Built, its gate opens, its warehouses stand whole and a ship moors at the pier's head.
    - The craft street, north from the square's north-east corner, behind a builders' fence, with three workshop sites. Built, its shops stand along the lane, each on a dirt apron from the kerb to its door, and the forge stands east of the lane on packed ground. Its lane runs on north through the trees as the road to [the mine](mine.md), shut by a gate at the map's edge until [its three steps](#the-road-to-the-mine) are met.
    - The hill houses, across the stream in the north-west on higher ground, behind a fence across their bridge, with three boarded houses. The stream winds down from the north edge and turns west under the bridge, leaving by the map's west edge.
- A meadow east of the craft street's fence, under the pines of the east forest, with three oaks the player chops for wood, standing as a loose group in its open middle. Each takes the swings, the wood, the seed and the regrowth of [the farm stand's](farm.md) oaks, and the land save keeps each one's swings taken and its regrowth in the harbour's part.
- The farm's HUD, guide, menu, camera and look, and the card that says what a map ran while the player was away.

## The harbour's chapter

The guide's chain leads through the harbour as its third chapter, "Get the harbour running", in `src/farm/guide.ts`, with the plate's words in `src/farm/goalPlate.ts`. Each step reads what the save keeps, so a player who did a thing before has it done at load:

1. **Meet the harbourmaster.** Merrow the harbourmaster waits on the road's south kerb opposite the signpost, a few steps from where the farmer arrives from the village, and says "Ships need a quay. Build us one?". A quay at any stage counts too.
2. **Build the quay**, then **load the first ship**, which the ship's lesson marks done, so a veteran who loaded one is never asked again.
3. **Open the hill**, then repair Posy's house and hire her, Corin's and hire him, and Isla's, which counts once she lives in it.
4. **Build the craft street.**
5. **Let Corin load a ship.** The land save keeps `isShipLoadedByHand`, set at Corin's first load of a docked ship, live or through the time away. The step ends as [the road to the mine](#the-road-to-the-mine) opens, so while one of its other steps lapses, such as Posy's job, the plate shows that step again.
6. **Take the road to the mine**, done on arriving there.

The chapter's six pips stand for the quay, the first ship, the hill, the hill houses filled, the craft street and the ship Corin loads. A site short of stone leads down the road to the farm's stand, as the harbour has no boulder, and from another map a site leads to what it lacks, then up the road.

**Past the last chapter.** The plate then shows the best-paying order, from `src/farm/bestOrder.ts`, as a side activity that any lesson takes the marker from. On another map its title names the harbour, as in "Fill Odell's harbour request":

- An order counts when the land can make every good it still asks from the buildings that stand. The orders are each board's pinned requests, on any map, and the docked ship's order while it stands at the berth before its hour. No shop takes goods for coins yet, so the shop's hours rule nothing today.
- The order that pays the most wins: a request's coins, or what the ship still pays with its bonus. A tie goes to the order nearer filled, by the bag and what the ship holds already, then to the one on the map the player stands on.
- At night the plate keeps the order it showed at dusk while that order still counts.
- With none, it reads "Visit the market", with the stall's marker, or the road toward the farm's from the village.

## Trade

The stall price stays steady, and a special request pays a bonus on top of it.

- **The stall.** The bread stall on the square's north row buys the player's goods at the farm's prices, from `itemPrices` in `src/farm/items.ts`, so a good sells for the same on every map. Its keeper, Perrin, stands at its west end and hands the coins back, as Marigold does at the farm's stall.
- **The board.** A request board east of the stall pins three special requests from the harbour's own givers: Perrin, Odell the innkeeper and Merrow the harbourmaster. Each asks for what the village makes, mostly its pastries, and pays the stall's price for them and half again, from `readBonusOrderCoins` in `src/farm/orders.ts`. A special request earns no reputation.
- **When one pins.** The board asks only for what the player can make now, as the farm's does: a request for bread waits for the farm's mill and bakery, and one for a pastry for the village's bakery, read from the land each map keeps. A harbour opened by its address on a new farm pins nothing.
- **The guide.** At the first special request the player meets, the guide's marker stands over the board, and its card shows the goods the request asks for and the coins it pays, until one is filled.

An emptied slot waits 45 seconds for the next request, as the farm's board does. The land save keeps the board's requests and waits in the harbour's part.

The land save keeps the harbour's part as it keeps every map's, under the map's name, and a load returns the player to the harbour when the save was read there.

## The quay

The quay's numbers live in `quayRules` and `shipRules` in `src/farm/quay.ts`, and the view in `src/farm/HarbourQuay.tsx`.

- **The site.** A press at the gate across the quay's lane raises the site a stage, four stages for 600 coins, 16 wood and 10 stone in all, as a village house's repair is paid. The two warehouses east of the lane rise with it, and at the last stage the gate opens.
- **The ships.** A ship docks at 07:00 each farm day and sails at 19:00 at the latest. A full ship sails at once with its bonus, and the next docks at the next 07:00. It moors along the pier's west edge, its ropes to two posts and its gangplank down to the boards. It sails in from the south with its sail set, furls it once moored, and takes no load until then. A ship that sails turns about and sails out, and the next docks only once it has sailed clear. The first ship docks as the quay opens, whatever the hour, and stays up to 12 hours. Where it still holds the berth at 07:00, the day's ship comes in once it has sailed clear.
- **Orders.** Each ship asks for crates of the village's goods, the day's order of four in turn by the farm's day. The board at the quay's head shows the hour the ship at the quay sails, or the hour the next one docks.
- **The foundry's ship.** Once the smith has forged all three tools and the gallery's door stands open, the foundry's order joins the turn as a fifth: 8 copper ore, 4 coal, 4 iron ore and 3 amethyst, 217 coins as it loads and 434 full. A ship already at the quay keeps the order it docked with, and the store keeps back for the next ship the order it will bring. `isFoundryOpen` in `src/farm/foundry.ts` reads the rule, and `foundryOrder` in `src/farm/quay.ts` holds the order.
- **Loading.** A press at the pier's head loads what the bag holds of what the order still asks. With none of it in the bag, the press says so instead, from `readBerthRefusal`. Each crate pays the stall's price at once, and the last crate pays the bonus: the stall's price again over the whole order, from `readBonusOrderCoins`. The ship's crates show on its hatch as it fills. The night's report counts the crates loaded and their coins on a line of the ship's, apart from the stall's sales.
- **The ship's card.** While the player stands at the pier's head, the card under the goal plate shows the order's title and the hour it sails. Under them it shows each good with what is loaded of it, and what the full ship pays. `ShipOrderPanel` in `src/farm/ShipCard.tsx` places it.
- **The folded card.** At large text the whole card would reach down over the farmer and the berth's press plate, on a desktop as on an upright phone, where it takes the whole row under the coins. So it stands folded to one line: the title, the crates loaded of all the order asks, and the sail hour. A press opens the goods and what the full ship pays under the line, and a second press folds them. It starts folded each time the player comes to the berth. With a pad in hand the line ends in the d-pad's glyph: the d-pad steps onto it as onto any card row, A opens and folds it, and B steps off, so A loads the ship everywhere else.
- **Time away.** A ship sails at its hour whether the player is there, asleep or away, with what was loaded, already paid. Through the time away or a slept night, each ship docks, berths and sails at its own hours, and Corin, the quay hand, loads each one from the store as he would with the player there, never more. The day's ship docks as the player comes back within its hours, and stands moored as though it docked at 07:00, or as the last ship cleared the water where that was later. A load moves the farm's clock on by the time the game stood closed, up to 3 farm days, so the quay meets the ship of the hour it lands at.
- **The guide.** At the first ship, the guide's marker stands over the berth, and its card shows the order's goods and the coins it pays, until a crate is loaded. While the bag holds none of what the ship still takes, the marker leads to the first good's source on the map, or down the road toward a map that makes it, and from that map on to it rather than back up the road. Bread leads through the flour and wheat it takes, and a pastry away from the village through its inputs. A source on the map that gives later is waited on before a road away. A crate loaded while the guide's goal holds the marker leaves the lesson for when the marker reaches the berth.

The land save keeps the quay's stage, the ship at the quay with its order, its hour and what was loaded, and the day the last one docked, in the harbour's part.

## The craft street

The street's numbers live in `craftStreetRules` and `forgeOffers` in `src/farm/craftStreet.ts`, and in `upgradeRules` in `src/farm/upgrades.ts`. The view is `src/farm/HarbourCraftStreet.tsx`, and each shop's card is `src/farm/ShopPanel.tsx`. The forging lives in `src/farm/forge.ts`, and the forge's card is `src/farm/ForgePanel.tsx`.

- **The site.** A press at the fence across the street's lane raises the site a stage, four stages for 900 coins, 24 wood and 16 stone in all, as the quay's is paid. The three shops rise with it, and at the last stage the fence opens and the forge's fire is lit.
- **The shops.** Each shop sells one kind of upgrade, a step at a time and in order, for coins. Standing at a shop's counter opens its card, which lists each upgrade with its next step's price, lit where the wallet and the bag cover it. A press on a lit offer, or its number key, buys it, and an offer the wallet does not cover stays dim and takes no press. Each step changes one rule the farm reads:
    - The cooper, Hollis, sells a bigger larder for 400 coins, and then for 900 coins, 4 iron ore and 2 coal. It raises the village bakery's larder to 90 goods, 36 of one kind, and then to 120 and 48. Bigger crates, 500 coins and then 1,100 coins, 4 iron ore and 2 coal, raise every job crate's room by half and then to double. A second step's card shows its bill in goods and where each comes from nearest, and a step bought before the goods were asked stays bought.
    - The cartwright, Dunstan, sells a bigger cart: 600 coins for room for 18 loaves a trip, and then 1,200 coins for 24, the crates' half again and double. A trip still loads no more than the village bakery's larder has room for, so two trips empty a day of Hazel's crate only while the larder has the space. `readCartRoom` in `src/farm/cart.ts` reads the step bought.
    - The tinker, Ivy, sells sprinklers: 450 coins for the farm's plots, and then 1,000 coins, 6 iron ore and 3 coal for the village's. A sprinkler stands at each plot's corner and waters each stage of its crop as the stage begins, so a sprinkled plot never waits for a can, and a villager tending it pours nothing. `sprinklerTiming` in `src/farm/sprinklers.ts` switches it to water only in the morning's first hour instead.
- **Hours.** The keepers keep the villagers' working hours, 6:30 to 21:00 with an hour off at noon. A shut shop's card says when it opens.
- **The forge.** Garrick the smith works at the anvil through the same hours, hammering there about every two seconds, and lodges at the inn. A card over the forge lists what he forges, and walking up to the anvil opens the same three tools at the foot of the screen, where a click, a tap or the tool's key forges one. Each is forged once for the mine's copper ore and coins:
    - **A pickaxe,** 12 copper ore and 200 coins: each swing at a boulder or a seam lands two hits, so a boulder splits in 2 swings, not 3, and a seam in 2, not 4.
    - **An axe,** 12 copper ore and 200 coins: each swing at an oak lands two hits, so it fells in 2 swings, not 4.
    - **A wide can,** 8 copper ore and 150 coins: a pour also waters every thirsty plot whose soil lies within 4 m of the poured plot's, so a row of plots takes one pour.

    The villagers keep their own tools. A forging takes the copper ore and the coins together, or neither, and a short bag or wallet shakes the anvil's prompt. The land save keeps the tools forged beside the upgrades.

The land save keeps the street's stage in the harbour's part, and the upgrades bought beside the maps, since they are the player's and not one map's.

## The road to the mine

The craft street's lane runs north to a gate shut across the road to the mine until three steps are met. My Time at Portia's bridge opens a new worksite on a civic project in the same way, and Stardew Valley's mines open as the town's need for ore shows. While the gate is shut, the book's Route tab names the three in the harbour chapter's words, each ticked while it is met, and once the guide is done the goal plate on the harbour names the first not met. A player who walks into the gate reads that first step over it:

1. **Fill the hill houses.** Posy holds the stall's job and Corin the quay's, and Isla lives in her house. Isla's job is the mine's, hired inside it, so she needs only to have moved in.
2. **Build the craft street.** The street stands, so the smith at the forge asks for ore.
3. **Let Corin load a ship.** Corin has loaded a docked ship once with no press of the player's.

The rule is `src/farm/mineRoad.ts`, and it reads each step from any map, since Corin loads through the time away too. The road opens the step the three are met together, wherever the player stands, and stays open whatever the town does after. As it opens, the route shows over the map with the harbour handed over and the mine next, until "Continue" closes it or the player leaves the map, and petals fall over the gate as its tune plays. The gate goes, and the guide leads up the new road. While the road is shut, the book's Route tab lists its three steps under the mine's card, ticked once met. Once it opens, the card lists the mine's six chapter steps, each coming in an update until it is built. The land save keeps no field of its own for the road: the jobs, Isla's house, the street, Corin's load and the opened road are already kept.

## The hill

The hill's numbers live in `hillRules` and `hillHouseRules` in `src/farm/hill.ts`, the store's in `storeRules` in `src/farm/larder.ts`, and the two jobs' in `src/farm/harbourJobs.ts`. The view is `src/farm/HarbourHill.tsx`.

- **The bridge's fence.** A press at the fence across the hill's bridge takes it down a stage, three stages for 300 coins, 10 wood and 6 stone in all, as the quay's gate is paid. At the last stage the bridge opens.
- **The houses.** Three boarded houses stand on the hill, each repaired in four stages as a village house is, and each villager moves in at the last stage:
    - Posy the stallkeeper, in the west house, for 450 coins, 12 wood and 8 stone.
    - Corin the quay hand, in the east house, for 500 coins, 14 wood and 10 stone.
    - Isla, in the north house at the lane's head, for 550 coins, 16 wood and 12 stone. She moves in, and her job is the copper workings', as [the mine's page](mine.md#isla-the-miner) says.
- **The store.** Once the quay stands, its north warehouse is the town's store, with a box on the lane at its west end that the player fills by a press, as the village bakery's larder is filled. It holds 60 goods, at most 24 of one, of any good the stall buys, so copper and iron ore only once the smith has forged all three tools and the gallery's door stands open.
- **Posy.** From 06:30 to 21:00, noon off, she fetches up to 6 goods a walk from the store to the produce stall on the square, and sells one every 30 seconds at its east end. She leaves in the store what the day's ship still asks.
- **Corin.** In the same hours, he carries what the docked ship still asks from the store to the berth, one good a load and up to 6 of it, as the player loads it.
- **Pay.** Every sale and every load pays the player's wallet at once, as the stall and the ship pay the player, less one coin in six, the villager's wage. The ship's bonus is paid as its last crate loads, whoever loads it. The night's report counts what each sold and its coins.
- **Time away.** Through a slept night or the time away, Posy and Corin work at the same rate they work in play, so the time away never earns more than waiting would. Posy sells what she carries at the till's pace, never all at once, the first sale as she reaches the till. Each ship of the span docks, berths and sails at the hours of [the quay's timetable](#the-quay), and Corin loads each one between its berthing and its sail hour, its bonus paid where he fills it. Posy leaves in the store what the ship of each hour still asks, or the day's whole order before its ship docks. With no player on the land, neither sells nor loads. What they sell and load through the time away shows on the arrival card, and in the next night's report where its own hour falls after the last wake.
- **The guide.** The harbour's chapter opens the hill and repairs its houses as [its steps](#the-harbours-chapter) say: the bridge's fence a milestone in gold, then each house in turn, Posy's, Corin's and Isla's, each hire after its house.

The land save keeps the hill's bridge, each house's repair stage and resident, the store's goods and Posy's and Corin's jobs, in the harbour's part.

The devtools steps "Open the hill" and "Stock the store" open the bridge and fill the store, and "Hire the villagers" hires the standing map's villagers.
