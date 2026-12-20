# Juice Island

## Where things live

In this cooperative tycoon, a crew grows fruit, presses juice and sells bottles to expand a shared island. The island keeps its progress between visits.

In a created copy, run `pnpm dev` to start the page and room, `pnpm test` to run the tests and `pnpm check` to check types and lint. Use the equivalent scripts if you chose another package manager.

- `src/main.tsx` opens the page. `src/game.ts` lists the plugins and saves that the page and room share.
- `src/app/` mounts the game and loads the development tools on demand.
- `src/scenes/` holds the only shipped scene, `island`, in `IslandScene.tsx`, and the stations and characters it mounts.
- `src/lobby/` shows other islands over the running scene and handles travel between them.
- `src/maps/` defines the ground, water and scenery in `island.json`.
- `src/land/` locates the plots and presses, sets the level goals and opens land for building.
- `src/juice/` defines fruit, recipes, upgrades, stations and sales. Start in `chain.ts` for the systems that run them.
- `src/workers/` assigns orders and chores to the crew's islanders and workers, and tracks hired pickers, pressers and bottlers.
- `src/controls/` maps taps to targets and guides the player through the first orders.
- `src/dock/` runs boat orders, dock tasks and the weekly fruit festival.
- `src/brand/` stores the island's name, label palette and signature juice.
- `src/cosmetics/` matches equipped products to outfits and boats.
- `src/weather/` tracks the island clock and the effects of rain and heat.
- `src/trail/` lays out the boardwalk and tracks each tide's finds.
- `src/records/` defines the island settings, log, contributions and player progress.
- `src/systems/` moves the islanders and coordinates their work at the stations.
- `src/views/` draws the island, its workers and goods, and controls the camera.
- `src/hud/` draws the shop, guides, order cards and crew menus.
- `src/devtools/` pairs playtest actions with the commands that stage the island.
- `public/assets/` holds the game's art and asset catalog.
- `test/` mirrors the features. `test/island.ts` opens a saved or fresh island for a test.

To set the length of a tool loan, change `toolSeconds` in [helpers.ts](../src/workers/helpers.ts). `lendTools` uses it in [tools.ts](../src/workers/tools.ts). [game.ts](../src/game.ts) registers `toolRack`. [tools.test.ts](../test/workers/tools.test.ts) exercises the loan and its expiry.

Copy how the page and room share the plugin list and how the tests reopen a saved island. Choose your own orchard layout and prices to fit your game's pace.
