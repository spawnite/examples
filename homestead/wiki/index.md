# Homestead

Homestead is a farm in a pixel diorama that grows into a village. On the farm, a farmhouse stands beside the head of a path, with a plot of wheat before it, a market stall across the path, and a locked plot the player buys at its sign. The player builds a mill and a bakery that turn the wheat into bread, and fills the villagers' requests on a board for coins and reputation. Once the reputation reaches a mark, a villager moves into a cottage, and a handshake gives her the farm's standing job, which opens the road to the village.

Homestead is also a template: `spawnite create <folder> --template homestead` writes a copy of it to change into your own game.

| Scene                         | What the player does                                                                                                                                                                                                                                                       | How it ends                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [`farm`](scene/farm.md)       | Sows and harvests wheat, buys the meadow plot, chops and mines the stand, builds the mill and the bakery, bakes bread, sells it, fills requests and gives Hazel her job.                                                                                                   | Hazel takes the job, the villagers cheer, and the road to the village opens.             |
| [`village`](scene/village.md) | Repairs the village's houses for villagers who run its fields, woodlot and bakery, and fills the bakery's larder.                                                                                                                                                          | Elsie bakes, the cart runs, Merrow's order is filled, and the road to the harbour opens. |
| [`harbour`](scene/harbour.md) | Sells at the market square's stall, fills its board's special requests, and builds [the quay](scene/harbour.md#the-quay), whose ships take timed orders, and [the craft street](scene/harbour.md#the-craft-street), whose shops sell upgrades. The hill houses stand shut. | It has no end yet: the hill houses open in a later layer.                                |
| [`mine`](scene/mine.md)       | Walks the mountain's yard, its three mine mouths and its quarry, laid out for the mining a later layer brings.                                                                                                                                                             | It has no end yet: the road to it opens in a later layer.                                |
| [`town`](scene/town.md)       | Meets the other players in the shared town's square, sees them walk with their names over their heads, and talks to them in the chat.                                                                                                                                      | It has no end: the road home leads back to the player's own farm.                        |

## Where things live

Homestead combines a farm you play alone with a town where players meet and trade. To build a game with both, copy the scene switch in `src/scenes/FarmOrTown.tsx` and choose your own progression instead of copying the farm's sequence of lessons.

In a copy, run `npm run dev` to play and `npm test` to run the tests. In the platform repository, run `pnpm dev:homestead` and `pnpm nx test @spawnite/homestead` from the root.

In a copy, `npm test` leaves out the slowest test files, which `test/slow.json` lists. Run `npm test test/` for every file. To run one file, slow or not, name it, such as `npm test test/farm/customers.test.tsx`.

Start at `src/main.tsx`. The page and the town room share the plugins in `src/game.ts`. The room starts at `src/room.ts`, and `src/products.ts` lists what the shop sells.

- `src/app/` mounts the game, registers the scenes, and preloads their art.
- `src/scenes/` ships the glade, farm, village, harbour, mine, and mine interior (`mine-inside`). In a room, `FarmOrTown` opens the shared town.
- `src/maps/` holds each map's ground, objects, and positions for the scenes to use.
- `src/farm/` runs the single-player maps, including crops, villagers' jobs, travel, and the land save.
- `src/farm/guide/` checks costs, finds goods, and chooses which lesson to show. Its `hud/` draws the goal card, and `views/` picks a seat for the dog.
- `src/farm/jobs/` defines how a villager reads the land on the current map or a map the player left.
- `src/farm/saves/` keeps the save clock and the migrations for earlier farms.
- `src/farm/worldMap/` finds the goods on each map. Its `hud/` folder draws the map, landmarks, and goods.
- `src/town/` handles visits, each visitor's bag, and trades.
- `src/combat/` holds weapons, enemies, and the damage a hit does to the surroundings.
- `src/combat/damage/` defines the marks that hits leave and which props break.
- `src/christmas/` sets the season for decorations and places them on the maps.
- `src/views/` draws the farmer, villagers, and the grave where the farmer fell.
- `src/kits/` holds the village kit that supplies the buildings, characters, and farming systems.
- `src/assets/` holds the game's own art and sounds.
- `src/devtools/` holds playtest actions and starting saves for each stage of the farm.
- The repository also has a `workspace/` folder under `src/` for the Gatewick test area. A created game leaves it out.
- `test/` groups tests by the features they cover.

To change how much wheat the mill grinds, edit `mill.input.count` in `src/farm/workshops.ts`. The same file lists `mill` in `farmWorkshops`, which `src/game.ts` passes to `workshops`. Run `test/farm/workshops.test.tsx` to check what the mill takes and produces.

## How long the tests take

Measured on a computer with ten cores, `npm test` took about 4 minutes when little else ran as it began, and about 8 minutes while other work shared the computer. The slow files, which `npm test test/` adds, took 11 minutes in one run and 20 minutes in another, both while other work ran. A long test can pass its time limit on a busy computer, so run its file again on its own before you look for a fault.

## The horse

The shop sells a horse for 500 Spawnites. Its preview shows the farmer in the saddle, in the outfit the player wears. A player who owns the horse calls it with H, or with the round button at the bottom right, which shows the horse's head. The horse canters in from behind the farmer in 0.6 s, the farmer held still meanwhile, and then carries him at 7 m/s, where he walks at 2.2 and runs at 4. Its hooves sound on the three beats of each stride, sharper on cobbles than on dirt and grass.

The same key or button gets the farmer off, and the horse canters back the way it came. A press at any prompt also gets him off and then acts on foot, so one tap at a plot tills it. Any act that holds the farmer still plays on foot too, such as the forge's handover, which its panel's button starts. The horse never comes through such an act, through the night, or at a press on the same step. A signpost and a road keep him in the saddle, and he arrives mounted on the next map. The mine's inside is the one map the horse never enters: a mine mouth's walk-in arrives on foot, the button is hidden there, and H plays the refusal sound and says the horse waits outside. A load and a wake start on foot, because no save keeps the horse's state.

## Signposts

A signpost stands by each outdoor map's first road, a few steps from where a walk in arrives: the farm's by its road to the village, and the village's, the harbour's and the mine's by their roads back toward the farm. A press or a tap at the signpost opens a card for each other outdoor map the player has stood on at the foot of the screen, and a last card for [the town](scene/town.md) every player shares, where a move there can run. A signpost with nothing to list offers no press. A click, a tap or the key on a map's card takes the player to that map's signpost, with the coins, the bag and the hour along, as a walk by the road takes them. A map the player has never entered is not listed, and the mine's inside is reached through its mouths. A save from before the signposts kept no visits, so it loads with the farm, the map it was saved on and each outdoor map whose road the player had opened, entered or not.

A second press at the signpost, its ✕, Escape or a press beside the cards closes them, and the bag or the book opening does too. A press beside them on the world or on a plate does nothing else, and a press on another control also does what it says.

The town's card, last on the list with the next key, takes the player to the town's road with the outfit they wear, and the road home brings them back to the farm. Visit the town, under Play in the game's menu, does what the town's card does from anywhere the player stands.
