# Juice Island

Juice Island is a beach market on a tropical island that friends run together. The player steers an islander who picks limes, presses juice and fills the stands. Shoppers step off a ferry, take what they want and pay at the checkout. The player spends the coins by standing on the price mats, which open stands, trees, machines and helpers one after another. Everyone on an island shares its coins and stock, and the island keeps them between visits.

Every page joins the island's room. The room decides every pick, sale and purchase, and each page draws what the room streams.

Juice Island is also a template: `spawnite create <folder> --template juice-island` writes a copy of it to change into your own game. It is a full game, not a starter. To start a new game, use the `minimal` or `example` template, and read this one for its mechanics.

The market is the whole game, and it lives in `src/market/`. Many files outside that folder belong to [an earlier game](#the-earlier-game) that no page opens, so start every change in `src/market/`.

## Run and test it

Run each command in the game's folder. With another package manager, run the same script, such as `pnpm dev`.

- `npm run dev` serves the page and starts the game's room beside it. Open the address it prints.
- `npm test -- test/market` runs the market's tests, and `npm test` runs every test under `test/`.
- `npm run check` runs the type check and the linter.

## The scene

The game ships one scene. The following table lists it:

| Scene    | What the player does                                                                                            | How it ends                                                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `island` | Picks fruit, makes juice and ice pops, stocks the stands, serves shoppers and buys the market's next additions. | It has no end. After the ninth purchase, the upgrade hut also sells more storage and faster work. |

`src/main.tsx` opens the page and `src/app/app.tsx` mounts the scene, `src/scenes/IslandScene.tsx`. The scene's list of `Market…` components is the game's table of contents. `src/game.ts` declares the room, the saves and the plugins.

## Where things live

The files at the root of `src/market/` hold the rules, which run in the room. From here to the end of [Add a good](#add-a-good), a path with no `src/` or `test/` starts at `src/market/`, so `goods.ts` and `cues/goods.ts` are two files. The following table names the ones to read first:

| File           | What it holds                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `market.ts`    | The names of the goods (`MarketProduct`) and of everything for sale (`MarketSite`), the saved state (`MarketTrait`), and the purchase prices. |
| `goods.ts`     | The sale prices, the trees and how fruit grows, the press and the freezer, and what a player picks up and puts down.                          |
| `products.ts`  | Which stand shows each good, and which fields of `MarketTrait` count its stock and its buyers.                                                |
| `customers.ts` | The shoppers: how often they land, what they ask for, the path each line walks, and the checkout.                                             |
| `staff.ts`     | The helpers: the shelf stocker, called `Runner` in the code, and the fruit picker.                                                            |
| `hut.ts`       | The upgrade hut's four tracks, with the price and the value of each level.                                                                    |
| `session.ts`   | `MarketSession`, which runs all of these rules each tick and takes the payments on the mats.                                                  |
| `markets.ts`   | The plugin that runs a `MarketSession` in the room and copies the result to the pages.                                                        |
| `layout.ts`    | Where each stand, mat, tree and machine is, in meters.                                                                                        |
| `records.tsx`  | What the island saves, and the check a saved market must pass.                                                                                |

`shore.ts` and `MarketFloor.tsx` shape the ground and the walls. `MarketBay.tsx` and `MarketBoats.tsx` draw the sea and the players' boats. In `ground/materials.ts`, `createSeaMaterial` feeds each ring's distance from the beach to `stylizedWater` so the surf follows the expanding shore. The ferry and its ripples share `ferryHull` and `ferryRollSpeed` in `layout.ts`. `Wallet.tsx`, `UpgradeBoard.tsx` and `Friends.tsx` draw the HUD.

The following folders under `src/market/` hold the rest of what a player sees and hears:

| Folder      | What it holds                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| `controls/` | The player's islander, its spawn, the camera, the touch stick, the name plates and the goods in hand.         |
| `cues/`     | The goods and coins that fly between hands, the sounds, the sale receipt, and the 3D shape of each good.      |
| `grove/`    | The trees, the fruit trays, the press and the freezer.                                                        |
| `ground/`   | The beach's texture, materials and props.                                                                     |
| `guidance/` | The price mats, the signs above them with each name a player reads, and the arrow that leads to the next one. |
| `stand/`    | The stands, the shoppers and helpers, the pier, the ferry, the order bubbles and the flat picture of a good.  |

The market also uses files outside its folder:

- `src/models.ts` registers the models, and `src/maps/island.json` holds the ground's heights and materials.
- `src/products.ts` lists the outfits and the boat sold for Spawnites, and `src/cosmetics/` matches each one to its model.
- `src/views/woodwork.ts` builds the wooden shapes, `src/views/scatter.tsx` places the plants, and `src/views/look.ts` holds the base of the light. `marketDay` in `src/scenes/IslandScene.tsx` sets the market's own hour, sun and exposure over it.
- `src/hud/` holds the coin, the modal's look and the sign-in button. `src/lobby/lobbyIslands.ts` lists the islands that **Friends** offers.
- `src/land/layout.ts` holds the ground's height as `plateau`, and `src/land/shores.ts` the math of the shoreline.

The tests under `test/market/` mirror `src/market/`. `test/market/session.test.ts` plays the rules with no world or page, through its `play` helper, so copy one of its cases to test a rule you change.

## Change a number

No single file holds every number. The following table says where each one is:

| To change                                      | Edit                                                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What a good sells for                          | `salePrices` in `goods.ts`. The checkout and the wallet's price list both read it.                                                                                                                              |
| What a purchase costs                          | `opening` in `market.ts`, in the order the mats appear, and `orangePlots` for the last two trees.                                                                                                               |
| The coins a new island starts with             | `startingPile` in `market.ts`. It must cover the first three prices in `opening`.                                                                                                                               |
| How long the press, the freezer or a bag takes | `pressSeconds`, `freezerSeconds` and `packSeconds` in `market.ts`. `pressDuration` and `packDuration` in `hut.ts` hold the shorter times that upgrades buy, so keep those below the new value.                  |
| What the upgrades cost and give                | `tracks`, `speedPrices`, `storageCapacity`, `pressDuration` and `packDuration` in `hut.ts`.                                                                                                                     |
| How fast fruit grows                           | The seconds between harvests: `7.5`, twice in `Crop.grow` in `goods.ts`, and `growSeconds` in `grove/harvest.ts`. Then the fruit per minute shown: `16`, in `Wallet.tsx` and `guidance/offers.ts`.              |
| How many shoppers come                         | In `admit` in `customers.ts`, `limit` for how many are on the island at once and `rate` for how often one lands. `maxShoppers` is the most for any crew, and `boat` sets the crowds once an orange tree stands. |
| What shoppers ask for                          | `expandedOrders` and the choice at the end of `admit`, in `customers.ts`.                                                                                                                                       |
| How fast helpers walk and carry                | `walkSpeed` and `carrySlots` in `staff.ts`.                                                                                                                                                                     |
| Where a stand is                               | `marketSpots` in `layout.ts`. Keep it inside `openGround` in `shore.ts`. The shoppers' paths in `customers.ts` and the helpers' `detours` in `staff.ts` are laid around the old place.                          |

For example, to sell juice for 8 coins, set `bottle: 8` in `salePrices` and run `npm test -- test/market`. The tests that play a sale state the coins it pays, so update those to the new price.

Take care with a purchase once players have saved islands. An island saves how many purchases it finished and the coins paid toward the next, so add a purchase at the end of `opening` and never reorder the list. `orangePlots` is counted on its own, so the end of `opening` is safe. To charge more than 255 coins for the cashier or the first shelf stocker, first change `extraPaid` in `market.ts` from `uint8` to `uint16`. `records.tsx` checks a saved market when it loads. An island that fails the check, such as one that already paid as much as a price you lowered, starts again as a new island.

## Change what the market sells

The market sells four goods, each at a stand of its own. The following table lists them:

| Good    | Name in the code       | Its stand              | Where it comes from                          |
| ------- | ---------------------- | ---------------------- | -------------------------------------------- |
| Lime    | `MarketProduct.Lime`   | `MarketSite.Shelf`     | Two lime trees.                              |
| Juice   | `MarketProduct.Bottle` | `MarketSite.Rack`      | The press, which makes a bottle from a lime. |
| Ice pop | `MarketProduct.Pop`    | `MarketSite.PopCase`   | The freezer, which makes a pop from a lime.  |
| Orange  | `MarketProduct.Orange` | `MarketSite.OrangeBin` | Three orange trees.                          |

You can turn one of these goods into another, or add a fifth. The first takes far less work.

### Turn a good into another

To sell a different drink at the juice stand, keep the name `MarketProduct.Bottle` in the code and edit the following places:

1. The price: `bottle` in `salePrices`, in `goods.ts`.
2. The names a player reads: `siteNames` in `guidance/offers.ts`, `benefits` in `UpgradeBoard.tsx`, the rows in `Wallet.tsx`, the hint in `Friends.tsx`, and the receipt in `cues/SalePop.tsx`.
3. The look: `createBottleGeometry` in `cues/goods.ts` for the 3D bottle, `drawBottle` in `stand/pictures.ts` for its picture, `paints` in `stand/fixtures.ts` for the stand's color, and `addSign` in `stand/carving.ts` for the sign carved on it.

### Add a good

A new good needs a stand, stock, buyers and a source. Copy oranges for a fruit, and ice pops for something a machine makes. A good that only feeds a machine still counts as a `MarketProduct`, which shoppers ask for, so a machine that takes limes or oranges is the simplest. Take the following steps:

1. In `market.ts`, add the good to `MarketProduct`, and its stand and any machine to `MarketSite`. Give each a place in `layout.ts`, with the stand and every mat inside `openGround` in `shore.ts`. Add their prices at the end of `opening`. Give `MarketTrait` fields for the stock, the buyers and the sales, and for what a machine holds. An island saved before loads each new field at its default.
2. Run `npm run check`. It names most of the tables that now lack the good, such as its stand in `products.ts`, its price in `goods.ts`, its line of shoppers in `customers.ts`, its sign in `guidance/offers.ts` and its drawings. Fill them in until the check passes.
3. Search `src/market/` for every name of the good you copied, and decide what yours needs at each place. For ice pops, the names are `MarketProduct.Pop`, `MarketSite.Freezer`, `freezerFruit`, `frozenPops` and `popAtSeconds`. For oranges, they are `MarketProduct.Orange`, `MarketSite.OrangeTree` and `isOrangeTree`. The check passes without most of these places, and the table after these steps lists the ones that break the game when you miss them.
4. Copy a case in `test/market/session.test.ts` that sells an ice pop or an orange, and make it sell your good. Setting `market.built` there opens the market up to any purchase.
5. Try it on the page. Your purchases come last, so raise `startingPile` while you test, and put it back after. The dev server keeps islands in `.spawnite/saves`, so to start a new one, stop the server and run `npx spawnite save clear`.

The following table lists the places to check first:

| Place                                           | What to add                                                                                                                                                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goods.ts`, a fruit                             | A row in `trees`.                                                                                                                                                                                                 |
| `goods.ts`, a machine's rules                   | A `Processor` in `Production`, its output in `outlets`, and its input in the `Destination` type, `destination` and `readDestination`. Without the last, the room fails when a player brings goods to the machine. |
| `goods.ts`, a machine's mats                    | Its pickup in `work` and `take`, and its input in the `feed` test in `drop`. Without them, a player cannot collect what it makes, or the room fails at the pickup.                                                |
| `markets.ts`                                    | The time a machine finishes, turned into the page's clock and back beside `popAtSeconds`.                                                                                                                         |
| `customers.ts`, the sale                        | In `shop`, set its buyers to 0 and its entry in `limits` to `Infinity` with the others. In `serve`, count its sales. In `admit`, ask for it only once its stand is built.                                         |
| `customers.ts`, the path                        | The good in `isEastOrder`, when its shoppers use the east side of the pier as juice and orange shoppers do.                                                                                                       |
| `staff.ts`                                      | A machine's output, in the `outlets` of this file, so the shelf stocker carries it. The stand, in `detours`, when it is between two places a helper walks.                                                        |
| `records.tsx`                                   | Its stock in `isPlayable`. In the save's `exclude` list, its buyers and the time a machine finishes. With that time saved, the machine stops after the island reloads.                                            |
| `MarketFloor.tsx`                               | The stand's solid shape, in `displays`. A machine needs none, because it stands behind the walls and the player reaches it from its mats.                                                                         |
| `grove/Workshops.tsx`                           | A machine's drawing. `grove/Freezer.tsx` is the one to copy.                                                                                                                                                      |
| `grove/MarketGrove.tsx`, `grove/FruitTrays.tsx` | A fruit's tree, its ripe fruit and the fruit in its tray. Without them, it draws as a lime.                                                                                                                       |
| `cues/handoff.ts`                               | A machine's input. Without it, the fruit flies to the juice press.                                                                                                                                                |
| `guidance/pictures.ts`                          | A price sign for the stand and for the machine, in `signs`.                                                                                                                                                       |
| `guidance/drawGuidance.ts`                      | The good's picture for the warning a player sees after bringing the wrong good. Without it, the warning shows a lime.                                                                                             |
| `Wallet.tsx`                                    | Its rows in the price list.                                                                                                                                                                                       |

`admit` picks what each shopper asks for. Before the freezer, it picks limes or juice. With the freezer, it follows `expandedOrders`. Once an orange tree is planted, it asks for every member of `MarketProduct` in turn. Skip your good there while its stand is not built, or shoppers wait at an empty spot on the beach.

## The earlier game

This folder also holds the game Juice Island was before the market: an island of plots, presses and a dock that the player ran by tapping. `src/tapGame.ts` defines it and `src/scenes/TapIsland.tsx` is its scene. No page or room opens either one, so a change to them never shows in the game.

The following folders under `src/` are the earlier game's: `brand/`, `controls/`, `devtools/`, `dock/`, `hud/`, `juice/`, `land/`, `lobby/`, `records/`, `scenes/`, `systems/`, `trail/`, `views/`, `weather/` and `workers/`. The exceptions are `scenes/IslandScene.tsx` and the files the market imports. Most tests beside `test/market/` play that game, but `test/app/`, `test/scenes/room.test.ts` and `test/models.test.ts` cover the market.

The market's saves still read the earlier game's record in `src/juice/`, which is how an island from that game opens as a market. So do not delete one of these folders whole. Delete a file only when nothing imports it, together with its test, and run `npm run check` and `npm test` after each step.

The scene also exports `src/leaderboards.ts`. Its one board counts the decorations placed in the earlier game, so nothing in the market fills it. Declare a board of your own in a new file and export that from the scene instead, or remove the export. The earlier game's code reads the old board, so leave its file in place.

## What to copy

Copy the market's split between rules and drawing, and its purchases that players share.

- Rules in a class that needs no world, `MarketSession`, so a test plays minutes of the market in a loop.
- One saved record for the whole island, `MarketTrait`, that the room alone writes and every page reads through `useMarket.ts`.
- One event for everything that moves, `MarketMovedEvent`. The room's records hold the stock and the coins, so a page that misses the event skips only a sound and a flight.
- Prices that keep each payment, so one player can start a purchase and a friend can finish it.

The island's coast, its shoppers' lanes and its props are laid by hand around this one beach. Rebuild them for your own place instead of stretching them.
