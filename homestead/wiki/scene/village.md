The village scene is the farm's second map, Brook Crossing, 80 by 56 cells, a road's walk south of the farm. A brook splits it into a farming bank to the west and a living bank to the east, joined by three bridges. It holds the crops, trees and animals the farm gave up, and the houses that wait for villagers. The scene is `src/scenes/Village.tsx`, on the map `src/maps/village.json`. The places the scene's code stands its pieces at, which the map file draws no object for, are one table in `src/maps/villagePlaces.ts`. The barn and the orchard's trees are read from the map file by name.

## Reached from

The farm's road, at the south end of its path, once Hazel runs the farm, as [the farm's page](farm.md) says. The character walks onto it, the page switches to this scene, and the character arrives a few steps in from the village's road at its north edge, facing south. That road leads back to the farm.

## What is in it

- The cart road, cobbled in the square's cobble from the road's arrival at the north edge, over the cart's bridge, to the square. Every other lane is dirt.
- The brook, which a character crosses only at a bridge: the cart's bridge carries the road from the farm, the middle footbridge leads from the cart road to the fields' lane, and the lower footbridge leads to the woodlot's lane. Its banks stand a wall no one walks through, and the villagers' routes cross at the bridges too. A low unseen wedge at each corner of the two footbridges' ends, from `src/farm/BridgeMouths.tsx` as the mine's drift uses, turns a player who walks at one up to a metre off its middle onto the deck.
- On the farming bank, three open plots along the fields' lane. Their crops are wheat, carrots and corn, each plot's chosen at its stake, and each harvest is 35.
- Two locked plots along the lane south of the plots, each fenced with its price on a sign at its gate: the stony plot for 250 coins and the woods plot for 350. A press at the sign buys it, as the farm's meadow plot.
- The village's stand on the meadow west of the first plots, past the end of the fields' hedges: three oaks in a row with two boulders before them, as the farm's stand. An oak gives a sure 2 wood and a boulder 2 or 3 stone, so one round pays the farmhand house's 6 wood and 3 stone. Each comes back as the farm's do: an oak in three minutes, a boulder in two. `villageStand` in `src/maps/villagePlaces.ts` holds them.
- The woodlot at the south-west, by the lower bridge, locked the same way for 150 coins. Once bought it opens into six spots in two rows. A tree seed planted at a spot grows through a sprout, a sapling and a young tree to an oak in three minutes, which the player fells for 1 or 2 wood. Seeds come from the seed bin at the farm's stall, for 8 coins, and a felled oak drops one half the time.
- On the living bank, the barn north-east of the square, with two hens and a cow in its fenced yard. Three sheaves of wheat at the trough feed them, and at the next dawn eggs lie in the yard and two pails of milk stand at the door, which one press gathers.
- The orchard in the south-east, four apple and pear trees inside a fence on ground of its own. A press at a bearing tree picks its three fruit into the bag, and it bears again a day of the clock later.
- The square, with its well, benches and lampposts. The baker's house stands on its north side, east of the cart road, the farmhand's house on its west, and the player's own house for sale on its east. The inn stands east of the barn yard, on a lane from the square's north-east corner. The village bakery's site lies on the grass south-east of that lane, with a short path to its door. No house stands over a lane, so every lane reads from the camera. The woodcutter's house stands south of the square by the lower bridge, and the cart driver's house by the road's arrival, north of the brook. The inn stands lit and signed, and the player's house boarded, with its price on its sign.
- Each open plot's stake at its south-east corner, on the lane's side, whose board shows the crop. The player and the farmhand both sow the crop it sets, as [A plot's crop](#a-plots-crop) says.
- The fields' crate where the fields' lane meets the lane between the plots, the woodlot's crate north of its gate, and the bakery's larder and the baker's crate before its front, east of the door.
- The elder at the well, who greets the player, as [The elder](#the-elder) says.
- The farm's HUD, guide, menu, camera and look, and the card that says what a map ran while the player was away.
- The inn's door, which sells a night's sleep, as [The inn](#the-inn) says.
- The player's own house, bought at its sign and repaired in stages, whose door then sleeps the night for nothing, as [The player's house](#the-players-house) says.

## A plot's crop

Each open plot keeps one crop, set at the stake on its soil. To change it, take these steps:

1. Walk to the plot's corner by the stake. A prompt reads "Next crop", and a row of cards grows down from the stake's foot.
2. Choose a card with a click, a tap or its key: 1 for wheat, 2 for carrots, 3 for corn and 4 for Most needed. Each press of Space moves the choice on one card instead.
3. To give every open plot the same crop, choose All plots, or press 5.

Each crop's card shows what one sells for and its seconds to ripe. Most needed is the choice the code calls Auto, which [Auto](#auto) defines, and its card shows the crop it sows now. A new plot starts on it.

A plot already growing keeps its crop until its harvest. While its stake is set to another crop, an arrow and the next crop's picture stand over the stake. The land save keeps each plot's choice, as it keeps the rest of the plot.

## The elder

Elder Wynn, a villager who never left Brook Crossing, keeps a post east of the well on the square and turns to the player as they come near. The guide's first goal on the village is the walk to them, a milestone in gold, its card a speech bubble and a house. As the player comes within 2.5 m, the marker steps aside and the elder says "Empty houses. Help us fill them?" in a speech bubble for 4 s, once. Once the line is said, the guide leads to the farmhand's house, whatever its repair lacks, until the player first reaches it. A player who has already made any village house whole skips the walk and its line, and the guide goes on at the first goal not yet met.

A house's repair or the village bakery short of wood or stone for its stages left leads to the village's stand. While each of its sources grows back, it leads to a villager's crate that holds the good, such as the woodcutter's. With no such crate it leads down the road to the farm, to its nearest wood or stone, and back once the bag holds enough for the next stage, so a later stage can take another trip. While every such source on the farm grows back too, the marker leads back up the road while a villager's crate on the village holds the good, else waits by the nearest. From the farm, a stage short of its coins leads to the stall first while the bag holds something to sell.

A lesson yields the marker to a build. For a repair short of wood, the woodlot's lesson takes the marker to the sign while the wallet buys the woodlot and still pays the stage, and to a grown tree once one stands. While the bought lot has nothing to fell, the stand's wood leads, then the farm's.

The village's orchard, barn, locked plots and woodlot are each a lesson taught when it first matters. The barn's lesson, and any goal that waits on eggs or milk, leads to the wheat while the bag holds less than the feed: a villager's crate that holds some first, else the farm's wheat, since the farmhand works the village's plots. On the farm the lead stays on the wheat, waiting by wheat growing, until the bag holds the feed, and only then turns back up the road. A plot whose sign sows another crop is no wheat. Where neither map shows wheat the player can take or work, on the village the marker rests over the trough. Off the village the lead waits where the player stands, and the plate says no wheat is to be had now. With the feed in the bag it leads to the trough. Once the barn is fed, from bedtime it leads to a bed the wallet covers, whose sleep brings the dawn. The greeter's place, look and line are their row of `greeters` in `src/farm/greeters.ts`.

## The inn

From 18:00 until 6:30 a press at the inn's door sleeps the night through, as a press at the farmhouse door does, for 20 coins, a loaf's price at the stall. A night at the farmhouse stays free. The prompt reads "Sleep" with the coin and the price, and the coins held over the price while the wallet is short of it. A press short of the price sleeps nothing: the prompt shakes, the refusal sounds and the corner's coins pulse. By day the door offers no sleep.

From 18:00 the corner's dial shows the bed on the village too. At the first bedtime on the village, the guide's marker and dog lead to the inn's door, with the coins and the bed on the goal card. They lead there over any goal the guide holds but the walk to the elder and the first 8 s of the house's lead after it. A short wallet is led to the coins first. A player who walks home instead is led to the farmhouse door. The lesson ends at the first night slept anywhere once its marker has stood over the inn's door, so a short wallet that saw only the coins meets it again the next village evening.

A night at the inn runs every map on, as a night at the farmhouse does: the village's own timers through the hours skipped, and the farm's time away. The coins leave the wallet as the screen goes dark, so a game closed during the fade keeps them. The report card shows the bed with the night's price under the day's sales and requests. The farmer wakes on the inn's step facing out. The price is `innNightPrice` in `src/farm/sleep.ts`.

## The player's house

The house east of the square, south of the bakery's site, is the player's to buy, and no villager moves into it. It costs less than the nights at the inn it replaces, as Graveyard Keeper and most role-playing games set a free bed at home beside a paid inn:

1. Its sign shows its price, 80 coins, faint with the coins held while the wallet is short. A press at the sign buys it, and the sign goes. A press short of the price is refused, as at a locked plot's sign.
2. Bought, the house is repaired in three stages, as the villagers' houses are, for 60 coins, 6 wood and 3 stone between them: 20 coins a stage, the wood and stone dealt as the kit's `readStageCost` deals them. Its press's prompt shows what the next stage takes.
3. Whole, the boards come off and its lantern lights. From 18:00 its door sleeps the night through for nothing, and the farmer wakes on its step.

The house's 140 coins are seven nights at the inn, one of the farm's seven-day seasons, so it pays for itself within a season and every night after saves the inn's 20 coins. Its numbers are `homeRules` in `src/farm/home.ts`.

The guide offers the house at the first bedtime on the village, whether or not the inn is paid, as a milestone in gold with its star. It takes the marker only from a goal that waits on a stretch of farming. By day its marker leads to the sign, a short wallet to the coins first, then to the repair, fetching wood, stone or coins first as a house goal does. From the farm it leads to the stall while the coins it still takes fall short, then down the road. From bedtime on the village it leads to tonight's bed: the inn until the house stands whole, then the house's door, its card showing that bed. The lesson ends at the first night slept in the house. The inn's own lesson also leads to the house's door once the house stands whole. The save keeps whether the house is bought and its stage, and a save from before it loads the house for sale. A record of a repair on a house not bought, or past its stages, is refused.

The playtest steps "At the house for sale" and "Own the house" stand the character before it and buy and repair it outright.

## The houses and their villagers

Each house stands boarded, and a press at it pays one stage of its repair, as the mill and the bakery rise. While the farmer stands near and in front of it, a tag over it shows what the repair still takes. From behind or beside the house the tag would stand on the farmer, so it shows only from in front. The boards come off at the last stage, and its villager moves in: the window lights and the chimney smokes. Each house's cost and stages are in `src/farm/houses.ts`:

| House       | Villager | Coins | Wood | Stone | Stages |
| ----------- | -------- | ----- | ---- | ----- | ------ |
| Farmhand    | Rowan    | 150   | 6    | 3     | 3      |
| Woodcutter  | Alder    | 200   | 4    | 4     | 3      |
| Baker       | Elsie    | 300   | 10   | 6     | 4      |
| Cart driver | Tobin    | 400   | 12   | 8     | 4      |

A villager with a job takes it at a handshake, as Hazel takes hers, and runs it with no further input from then on, as [the farm's page](farm.md) says of Hazel's: no control ends a job. Each stacks what they make in their job's crate, whose tag counts each good, and a press at the crate takes all the bag has room for. Each keeps one unit in six of each harvest or fell, rounded down, as their wage, so a fell of 1 or 2 wood keeps none. A full crate stops the job until the player takes from it.

- **Rowan, the farmhand,** tills, sows, waters and cuts every open village plot the player leaves to them, each to its stake's crop, and stacks each harvest of 35 in the fields' crate, keeping 5. The crate holds 180, six harvests. A plot set to Most needed leaves the crop to them, as [Auto](#auto) says. A crop the player sowed stays the player's.
- **Alder, the woodcutter,** works once the woodlot is bought. They plant every empty spot without a seed of the player's, fell each tree they planted once it stands grown, and stack its wood and the seeds its fells drop in the woodlot's crate, which holds 36. A tree the player planted stays the player's.
- **Elsie, the baker,** works once the village bakery stands, as the next section says.
- **Tobin, the cart driver,** carries the farm's bread to the village bakery's larder, as [Tobin's cart](#tobins-cart) says.

Rowan, Alder and Elsie keep a day by the clock, so the player finds them by the hour:

| Hours          | Rowan                   | Alder                   | Elsie             |
| -------------- | ----------------------- | ----------------------- | ----------------- |
| 6:30 to 12:00  | The fields              | The woodlot             | The bakery's path |
| 12:00 to 13:00 | Before the inn          | Before the inn          | Before the inn    |
| 13:00 to 21:00 | The fields              | The woodlot             | The bakery's path |
| 21:00 to 22:30 | A bench at the fire pit | A bench at the fire pit | Indoors, at home  |
| 22:30 to 6:30  | Indoors, at home        | Indoors, at home        | Indoors, at home  |

Each goes in and comes out by their house's door. At the fire pit Rowan sits on the square's west bench and Alder on its south one, each facing the fire, once they reach it. They keep facing it while a player stands near, and at 22:30 they stand and walk home. On a day Alder calls at the bakery after work, his evening at the fire runs from 22:00 to 23:30.

Marigold, who keeps the farm's stall, lodges at the inn: she comes in off the farm's road after 21:00 and goes in by the inn's door, and leaves by it at 6:00 for the farm, as [the farm's page](farm.md) says. A job gives work only in its villager's hours: outside them the villager walks to the next place with what they carry, and the work waits for the morning. A night or the time away runs the job through the same hours, from the hour the span began, so a night that falls outside them gives no work. The hours are `jobHours` in `src/farm/days.ts`, and the places `brookPlaces` there. Tobin keeps the cart's day, as the next section says.

Once the elder's line is said, the guide leads through the village's chapter, "Get the village running", in the houses' order above. Each house's repair comes first, its card showing what the repair takes, then its villager's hire, the marker over them. A villager moves in only as the repair ends, so the plate names each house by what stands beside it. The dog names the work only within 8 m of the house, and leads on with "This way!" from farther. The village bakery comes before Elsie's house, since her job needs it, and Tobin's hire before the cart's first run and Merrow's order, as [The road to the harbour](#the-road-to-the-harbour) says. The chapter's six pips are Rowan at work, Alder at work, the bakery built, Elsie baking, Tobin's cart running and the pastry order filled.

## Tobin's cart

Tobin pulls a handcart between the farm's bread crate and the village bakery's larder, over the farm's road. A press on him gives him the job with a handshake, on either map, once his house stands whole and Hazel holds the farm's job; until then his prompt and the posts say which of the two is missing. Like Hazel's, his job stays once given, and his line takes no press.

The cart's numbers are `cartRules` in `src/farm/cart.ts`, and its hours come from `jobHours` in `src/farm/days.ts`:

| What                 | Value                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Loaves a trip        | 12, half the farm's crate, then 18 and 24 as the harbour's cartwright sells a bigger cart |
| Trips leave the farm | 9:00 and 15:00                                                                            |
| On the road          | 1 hour, back empty once all goes in                                                       |
| Tobin's wage         | 1 loaf in 6 of each load                                                                  |
| Waits at the crate   | from 2 hours before each trip                                                             |

The cart's bed shows the loaves it carries, and it trails behind Tobin as he walks. A post at each end, beside the farm's crate and beside the bakery's crate, shows the load, the next trip's hour and where the cart is. A trip that cannot run is missed, and both posts say why until the next trip runs: "No bread" in the farm's crate, or "No room for bread" on the larder's bread shelf. An unload puts in what the larder has room for and keeps the rest on the cart for the next trip. Tobin's wage comes off the cart with the bread: one loaf for every five that go in, so two full trips of the first cart's 12 put 20 loaves in the larder and pay him 4. What is still due on a load is paid as its last loaves go in.

After a missed trip Tobin keeps a second day, `tobinMissedDay` in `src/farm/days.ts`, with the farm's crate in place of the larder. He waits there with the cart through the trip's hours, then keeps his noon at the inn, until a trip loads and his own day takes him to the larder again. An unload with no room is a missed trip too, so he takes the cart back to the farm's crate. The cart's saved record sets the day again after a load.

A map the player left stands still, so the cart reads the far end's crate or larder as that map's kept land holds it. Hazel's job runs on for the cart meanwhile:

- As the player leaves the farm, the land keeps the pace Hazel works at. Each trip first runs her job over the kept crate up to the trip's hour, inside her hours and the crate's room, then loads what the crate holds.
- A crate full at a trip's hour stops her until that trip takes from it, and she starts a round of her plots again then. Her first bake after the player leaves lands as late as any time away lands one: by our measure 130 s of play from empty soil, about two and a half hours of her day, with the meadow open or not, her labour in them inside her hours. A trip before it loads only what the crate held and what she carried, and says "No bread" of an empty one.
- As the player walks back onto the farm, her job runs only the rest of the time away, so the trips and the crate together hold no more than waiting gives. The arrival's card counts every loaf she stacked, the carted ones among them.
- The farm's sprinklers bought meanwhile speed her from the arrival on, and larger crates hold what she bakes from the purchase on. A land from before this rule loads the kept crate as it stands until the next visit to the farm.

A load moves the farm's clock on by the time the game stood closed, up to 3 farm days, so the cart runs each trip of it, after the map's jobs have run through the same time.

The night's card counts the loaves the cart delivered, and the land save keeps the cart: the job, the load on the road, the next trip and the last missed one.

## The village bakery

The player builds the village bakery on its site in five presses, as the farm's mill and bakery rise, for 240 coins, 8 wood and 6 stone. It bakes four pastries, six to a batch, each in 30 s. A press with a pastry's every input in the bag bakes the dearest the bag holds, so the player bakes by hand until Elsie moves in. The amounts and prices are in `src/farm/workshops.ts` and `src/farm/items.ts`:

| Pastry        | One takes                 | Sells for |
| ------------- | ------------------------- | --------- |
| Bread pudding | 1 bread, 1 milk, 1 egg    | 48        |
| Corn muffin   | 1 flour, 2 corn, 1 milk   | 34        |
| Carrot cake   | 1 flour, 2 carrots, 1 egg | 20        |
| Apple pie     | 1 flour, 2 apples         | 14        |

Each sells for about 1.4 times the stall's price of what it takes, flour counted at its two sheaves. The harbour's board asks for each of them.

At the built bakery's door its prompt shows, and its card lists each pastry with what one takes, the one a press would bake lit. Any plate of another thing steps back while the player stands at a press, such as the cart's card, the crate's card and the house sign's price, so that press's prompt and card show alone. At the larder's press the crate's card keeps only the larder's goods. On a phone the card leaves out the pastries' names and keeps their pictures. Held sideways on a screen about 800 px wide or more, its rows stand two by two, so it stays low, clear of the character. On a narrower one held sideways it keeps only the pastry a press would bake, and the book holds the rest.

The larder before the bakery's front holds 60 goods. A press fills it from the bag with bread, flour, eggs, milk and apples, as many as fit, each good to 24 at most. Where the larder is full, or the bag holds none of those goods, a press gives its goods back instead, as many as the bag has room for. A press with only a good that has its 24 puts nothing in and takes nothing back. Elsie takes each batch's carrots and corn from the fields' crate and the rest from the larder, so her bakery runs on what the player brings and what Rowan grows. She bakes the pastry the harbour's pinned requests need most, less what her crate holds, and otherwise the dearest she can, a full batch where the goods allow. She gathers the next batch while one bakes, keeps one pastry in six, and stacks the rest in her crate, which holds 30. A batch of the player's in the oven stays the player's, and she waits on an empty larder.

## The bakery's customers

While Elsie works the bakery, Rowan and Alder buy from her crate with no press, as Littlewood's market sells to visitors on its own. Each keeps one visit a day, walks to the stand east of the crate, takes one pastry and pays its stall price into the player's wallet. A customer takes their favourite where the crate holds one, and otherwise the dearest pastry it holds. The customers and their favourites are in `src/farm/customers.ts`, and their days in `src/farm/days.ts`:

| Villager | Visit       | Favourite   | Pays |
| -------- | ----------- | ----------- | ---- |
| Rowan    | 12:00, noon | Corn muffin | 34   |
| Alder    | 21:00       | Carrot cake | 20   |

Rowan spends the noon break at the bakery in place of the inn, and Alder calls after work on the way to the fire. A customer who finds the crate empty leaves with nothing, and so does one whose visit ends before they reach the crate, held up on the way or kept indoors. The day counts each miss with its reason. A visit settles once, bought or missed, whatever loads, returns or dawns pass while it stands. The bakery's one card, over the crate, shows the larder's goods, then the crate's pastries, then the day's visits, one line a customer with the pastries and the coins. A miss reads in red, such as "Left with nothing: the crate was empty" or "Left with nothing: did not make it in time". The night card's "Sold at the village bakery" row shows the same lines, and its coins count toward the day's earnings. A customer carries the pastry for 20 s after buying it.

Through a night or the time away, each visit that arrives inside the span buys in time order with the batches Elsie's job lands. A visit chooses its pastry and pays as its walk along the map's paths from the stop before reaches the crate. That second matches live play's walk to within a few hundredths of a second: Rowan's noon walk reaches the crate at 34.53 s live and 34.56 s through skipped time, and Alder's at 31.67 s and 31.63 s. So the run pays what waiting pays, unless a batch lands inside those hundredths.

A visit under way through a slept night walks in a straight line from where the customer stands. On a map walked back onto, or a load, the customer stands anew, so the visit walks from its stop's start. Where the walk does not fit in its stop, it counts as one that did not make it in time.

Each of her shifts through skipped time starts after her walk from the stop before it, the inn or her door, as live play's does, so the run lands no batch of hers before live play would. Once the crate is empty, every visit before the next batch counts a miss. A visit still on the way as the span ends is left to live play. A visit takes only while Elsie holds her job, so a bakery that opens mid-span sells only from its opening.

## The road to the harbour

The village's road east past the inn bends south and runs through the trees to the map's south edge, where a gate stands shut across it until three steps are met, as Stardew Valley's boat and Hay Day's dock wait on goods the player gathers. While the gate is shut, the book's Route tab names the three, each ticked as it is met, and once the guide is done the goal plate on the village names the first not met. A player who walks into the gate reads that first step over it:

1. **Elsie's job.** Elsie holds the village bakery's job, by her handshake.
2. **The cart.** Tobin's cart has unloaded into the larder once. A trip leaves only while he holds the job, so every unload ran with no press of the player's.
3. **The order.** Once the first two are met, Merrow, the harbourmaster, stands on the road by the gate with one large order. A press at him with the bag holding it hands it over, pays it, and opens the road.

The order's numbers are `harbourOrder` and `harbourOrderBonus` in `src/farm/harbourRoad.ts`, each a first pick to tune after playing:

| What  | Value                                     |
| ----- | ----------------------------------------- |
| Goods | 10 bread puddings, two of Elsie's batches |
| Pays  | 720 coins, the stall's 480 and half again |

His prompt shows the bag's puddings over the order's ten, in red while short. A press short of it shakes the prompt and reads how many more for a moment, such as "4 more". Each of the bakery's customers takes a pudding only where the crate holds none of their own favourite, so at most two puddings leave the crate a day.

As the road opens, the route shows over the map with the village handed over and the harbour next, until "Continue" closes it or the player leaves the map, and petals fall over the gate as its tune plays. The gate and Merrow go. The guide reaches Elsie's job after her house, and the cart and the order after Tobin's hire, its marker over the cart's post, then Merrow, with the bakery's crate first while the bag lacks puddings, and then down the new road. While the larder lacks a pastry's milk or eggs and the bag holds them, the order and a tracked pastry lead to the larder from either map, and otherwise to the barn's lead. The land save keeps no field of its own for the road: Elsie's job, the cart's deliveries and the opened road are already kept.

A ready batch of the player's own leads where it stops a villager the step waits on. At the order, one in Elsie's oven leads to the oven, since she bakes nothing until the player takes it out. At the cart's first run, one in Hazel's bakery leads there, or down the road to the farm, while the cart, her crate and her bag hold no bread. A batch still baking keeps the wait.

## Auto

Auto, Most needed on the stake's card, sows the crop needed most, less what the fields' crate already holds, and corn, which pays most a second at the stall, where none is needed. A crop is needed by the requests pinned on the farm's board and the harbour's, a pastry request by the crops its pastries take. A request counts less what Elsie's crate holds. While she works, a crop is also needed for the pastries her bag and the larder hold the other goods for, up to a batch each. Those goods go to the requests' pastries first, then to the dearer pastry, as she bakes them.

## Playtest steps

The game's devtools hold twelve steps on the village, for the houses, the bakery, the inn, the cart and the road to the harbour:

- **At the village houses** stands the character on the square before the baker's door.
- **Repair the village houses** repairs every house outright, and each villager moves in at the next step.
- **At the village bakery** stands the character before the bakery's door.
- **Open the village bakery** builds the bakery outright and stocks its larder with a batch of each pastry's goods.
- **Stock the bakery's crate** fills Elsie's crate with four corn muffins, four carrot cakes, two bread puddings and two apple pies, for the customers to buy from.
- **Hire the villagers** gives each villager whose workplace stands their job, as a handshake does: the farmhand always, the woodcutter once the woodlot is bought, and the baker once the bakery stands.
- **At the inn** stands the character a few steps south of the inn's door.
- **Hire Tobin** gives Tobin the cart's job, as a handshake does.
- **Fill the farm's crate** fills the farm's bread crate to its room.
- **Fill the larder with bread** fills the village bakery's larder with bread to its room, so the next trip is missed.
- **Send a trip now** runs the cart's next trip at once.
- **Meet the harbour road's steps** gives Elsie her job, counts one unload of the cart, puts the order's ten bread puddings in the bag and stands the character at Merrow, whose press opens the road. It needs "Open the village bakery" and "Repair the village houses" first.

**Morning** sets the clock to 9:00 on either map, for a shot by day, and **Evening** to 18:00, bedtime.

## Its land

The village keeps its own part of the land save, as the farm keeps its own. A save read on the village loads on the village, with the farmer where they stood. A night slept on the farm counts toward the village's time away, as a night at the inn counts toward the farm's, so its plots, trees, barn, orchard and villagers' jobs run on through it while the player is home. The card on the way back counts each villager's goods after their name.

It keeps each house's repair stage, each plot's crop choice, the larder's goods, Tobin's cart, and each job with what its villager carries, the plots, trees and batches that are the job's, and its crate. Hazel's job on the farm's part also keeps her run for the cart. The day's tally keeps the bakery's visits, so the night card shows them after a load. The land keeps each customer's last settled visit, by the farm's day and the stop, so a load never sells one visit twice. A save from the layout before Brook Crossing moves each of its places to the new one, its crops, trees, barn and repairs kept.

Through a night or the time away, every villager's job counts whole batches at its pace, read from the map as it stands, in the villager's hours alone. A batch is one round of every plot, tree or workshop the villager works, and the baker's is one bake, its goods taken from the larder and the fields' crate as it counts. It takes the longer of the villager's labour, the acts and the walks between stations along the map's paths at 1.6 m/s, and the round's own waits, such as a crop's growth. The first round takes only the crops and trees of the villager's own still growing as the run began: the villager starts once the last of them has grown, then counts each cut or fell. Empty stations wait for the round after, which counts each whole. With nothing growing, the first round is a whole one. Hazel's round, Elsie's oven and bag, and Hazel's work under way go as below.

Hazel's round keeps the order of her day. Her first bake waits for the walk to her plot, the plot's round, its grind and the flour's way to the oven, with one order at a plot while the mill grinds. While a bake is in the oven she takes her wheat to the mill and works the nearest plot. So each later bake goes in once the one before is in the crate and its own flour is at the oven: a fetch from the mill, or at once for flour left in her bag.

By our measure from 13:30 and empty soil, the first round's full bakes land 1 to 5 s after live play's, on the home plot and with the meadow open. The last loaf of the meadow's round lands 4 to 7 s after. Later full bakes land up to 11 s after, and a loaf of flour left over can wait for the full bake after it. None lands sooner. A noon break inside the round makes a bake later: from empty soil at 11:00 the first lands 26 to 30 s after, and at 8:00 the second lands about 68 s after.

None lands sooner either from work she had under way at 13:30: flour in her bag or at the mill, wheat in her bag, a ripe plot, or a bake in her oven. Its bake lands 5 to 12 s after live play's, and the first full bake of the round after it 8 to 15 s after, since that round runs beside the bake. One start is later: with a loaf's wheat in her bag and the meadow open, the round lands about 54 s after. Live play's Hazel may cut the meadow just before that grind is done, and the run counts on the grind being done first. From the other starts, later full bakes land up to 20 s after.

A loaf of flour left over can land after a full bake that live play lands behind it, so a count of loaves can lag further. With flour at the mill at 13:30 and the meadow open, her crate reaches 22 loaves about 47 s after live play's.

A night lands a round of Hazel's ready by its end but scheduled after it at the end, since nothing but her trip to the crate is left of it. Such a round is one whose last bake ends past 21:00 and would land at her next shift. Its landing and this end both read her last bake's times, with each bake put in once she has collected the one before. A settle while the player is away, the walk home and a load credit each bake only once she has collected it, on those same times. A settle keeps the round for the next run, which lands it at its second. A batch in an oven goes as the paragraphs below say. The run stacks batches in the crate up to its room, and the land the job holds runs on by the land's own timers.

As the run hands the map back, the stations its last batch worked stand worked: the woodlot's trees felled to stumps, the seams of the miner's last load spent, and each sown plot cut to stubble but one that stood ripe as the run began. The first round's landing cuts or fells what it took from the ground. So a player who leaves never comes back to more than one who waited, give or take one batch. The growth left counts no watering, so a short trip can give a little less than waiting.

Elsie the baker's run starts from her oven and her bag as the player left them. Her batch in the oven holds it only for the bake it had left, so her next bake goes in once that batch is out and she has walked back. Goods she carries take no walk to fetch. For the rest she walks where she would by day: the fields' crate for a crop it holds, else the larder. A spare she carries costs the run its walk to the larder where the shelf has room, and stays in her bag until she puts it back by day.

A bake she starts from a standstill, such as once a visit frees room in a full crate, goes in as soon as she has fetched its goods. It lands after she takes it out and carries it to the crate. Through skipped time that lands about 3 s after live play's, since the run walks each leg to the spot she works a station from, where live play's Elsie works it from as near as her reach.

A walk home or a load while a batch the run put in still bakes finds it in her oven with the bake it has left, as hers. She takes it out at the bake's end, so it lands about 4 s after waiting's. A batch she baked before it that still stood in the oven goes to her crate, her wage kept, and what the crate cannot hold to her bag. A batch not in the oven yet gives its goods back to her bag.

A walk home or a load during a round of Hazel's finds each bake she has collected in her crate, and the bake she waits on in her oven where it is in by the return. The oven holds it until the run's landing less her walk from her post and her collection, so live play lands it no sooner than the run would. A bake ready past her shift waits there for her next one. Each bake goes in once she has collected the one before, so a collection that waits for her shift after her noon break or the night delays every bake after it. A collection she finishes past 21:00 puts the next bake in at her next shift. The run's bakes land a few seconds after live play's, so no bake lands sooner than waiting's would.

A bake that fills her crate stops the round there, as live play's Hazel stops at a full crate, and she carries the loaves it has no room for.

After a return, Hazel goes on with the bakes of her round that are not in the oven yet. Their flour stands as far along her chain as she could take it without landing a loaf sooner than the run would:

- In her bag, for flour the grind before left over, or where the run had her at the oven with it.
- At the mill, where she collects it once the bake in her oven is out.
- As wheat in her bag, for a grind she had not loaded yet, or flour that must wait longer than a grind takes.

A return stands her at her post, so she walks to the mill for that flour again. By our measure from 13:30, a return between two bakes lands the next one up to about 51 s after waiting would. If the player leaves again before she takes that flour up, the next time away bakes it too, before a round from her plots. A second return before that bake lands it up to about 50 s after waiting would. A round still at its plots starts again, and so does the first round of a time away before its first bake goes in.

Hazel's batch in her oven as the player leaves the farm, ready or baking, lands in her crate once a settle reaches the second she would have stacked it. That second is the later of the bake's end and her walk to the oven from where she stood, with the act she was in, then her trip to the crate. The oven empties as it lands, and she keeps her wage of it then, so the walk home finds it once and pays her once. With no goods in hand, her round runs beside that bake, held up by her trip to the oven and the crate. A bake of goods she holds starts after that trip. A crate short of room takes what fits, and she carries the rest until room frees. A full crate leaves the batch in the oven, and a settle after Tobin frees room lands it once her trip to the oven and the crate is done.

Every run of the farm, a night, a settle and the walk home, first bakes what Hazel had under way, a bake at a time, once her own batch is out of the oven. It takes them in her order: the flour in her bag, her flour at the mill, the wheat in her bag, then her ripe plots. The flour in her bag bakes even while the player's grind holds the mill. A grind of hers still running as the span began bakes from the second it is done, and she waits for it rather than starting a round from her plots. A crop bakes from her order only where it stood ripe as the span began. Wheat of hers growing then is her first round's, cut as it ripens. Every run collects her own batch in the oven first, once its bake is done inside her hours, and her next bake waits behind it. A bake that ends after her shift waits in the oven for her next one, but a run that hands the farm back to live play takes one done by its end into her crate there, as she would first thing.

Each bake takes its goods from her bag, the mill or her plots as it starts. A return while it bakes finds it in her oven with the bake it has left, as hers, and a return before it is in gives its goods back, so the walk home finds them once. They go to her bag. On a walk home, flour she would bake from her bag sooner than the run would goes back to the mill or to wheat instead. It stays flour while the mill holds a batch, the player's or her own. A bake counts her walks from the crate by each station, her hand-overs, her work at each ripe plot, and the grind with an order she could take while it works.

While that bake is in the oven she loads the mill, from a plot first where she holds no wheat, and she collects the bake once she is back. The round after it starts as the bake goes in, so its first bake waits only for that one to land and for its own flour. More flour at the mill or more ripe plots wait for that landing instead. A night counts the grind, the bake and an order after each as her work, so her shift's end stops them and no round runs beside them. With 16 flour in her bag and her oven idle at 13:00, the 15:00 trip loads her 7 loaves.

## Compare a job's time away with waiting

`test/farm/jobTimeline.test.tsx` runs a villager's job twice from one start, waited on and left, and prints both on one timeline. Run it from the game's folder, with the starts to compare in `JOB_TIMELINE`:

```sh
JOB_TIMELINE=bag,plot npx vitest run test/farm/jobTimeline.test.tsx
```

It prints each change of the villager's order, bag, plots and workshops in live play, with the second and where the villager stood. Under them it pairs each landing in the crate with the time away's, and marks one that came before live play's with `SOONER`, since a time away should land nothing before waiting does. Without `JOB_TIMELINE` the file is an ordinary test and prints nothing. `test/farm/jobTimeline.extended.test.tsx` tests a whole comparison.

| Variable               | What it sets                                                                                 | Left out  |
| ---------------------- | -------------------------------------------------------------------------------------------- | --------- |
| `JOB_TIMELINE`         | The starts, separated by commas, from `JobStart` in `test/farm/jobTimeline.tsx`              | No report |
| `JOB_TIMELINE_MEADOW`  | `1` opens the farm's meadow plot                                                             | Shut      |
| `JOB_TIMELINE_HOUR`    | The hour the runs start at                                                                   | 13.5      |
| `JOB_TIMELINE_SECONDS` | The seconds of play to compare                                                               | 300       |
| `JOB_TIMELINE_RETURNS` | Seconds at which a player who left comes back, such as `45,100`, each played on in live play | None      |

Every second counts from the start, before the walk off the map, and every run is read to the same end. A return comes before that end, and no sooner than the walk off the map and back takes, about a second. Live play is read at every tick and the time away each 0.5 s, so a landing of the time away reads up to 0.5 s late. The time away is also read at the last tick before each landing of live play, so `SOONER` holds to a tick. `UNSURE` marks a return's landing within a tick of live play's. To compare another start, add it to `JobStart` and to the table under it.
