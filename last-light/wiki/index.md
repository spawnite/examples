# Last Light

Gather wood and ore by day, build a home inside your lantern's light and defend it through the night. Up to 100 players share a persistent world.

## Where things live

In a copy made with `spawnite create <folder> --template last-light`, run `npm run dev` from the game folder to start the page and its room. Run `npm test` for the tests or `npm run typecheck` to check the types.

`npm test` leaves out the slowest test files, which `test/slow.json` lists. Run `npm test test/` for every file. To run one file, slow or not, name it, such as `npm test test/night/ward.test.ts`.

Start with `src/main.tsx`. It renders the app in `src/app/app.tsx`. Follow the two scene files that connect a player to the world.

- **Page.** `src/scenes/Valley.tsx` opens the valley. It uses `ForestEdge` to draw the forest on the valley map.
- **Room.** `src/scenes/GameMap.tsx` selects the same world for the simulation. It defaults to `Valley` and can select the smaller `ForestEdge` map for a test.

Both use the plugins and saves in `src/game.ts`. The lantern's save migrations live in `src/lantern/save.ts`.

To change where a player can plant a lantern, start with `judgePlanting` in `src/lantern/claims.ts`. The preview in `src/lantern/PlantTool.tsx` and the plant command in `src/lantern/lanterns.plugin.ts` check the same rule. The game registers the `lanterns` plugin in `src/game.ts`. Test the rule in `test/lantern/claims.test.ts`.

For a smaller game, copy the way the page and room share a planting rule and leave out the benchmark scenes.

The other scenes let you isolate a mechanic, inspect a model or measure load. The CLI finds scenes by filename in `src/scenes/`. The benchmark switches in `src/game.ts` let a test configure the same plugins on the page and in the room before either starts. Leave them unset for normal play.

Use this map to find a feature under `src/`.

| Folder            | What to look for                                                                 |
| ----------------- | -------------------------------------------------------------------------------- |
| `app/`            | The scene list, quality settings and entry point for developer panels.           |
| `board/`          | Scores, player totals and rewards still due.                                     |
| `border/`         | The edge of the playable world and its warning effects.                          |
| `camera/`         | Camera distance and field of view.                                               |
| `content/`        | Model definitions and the surfaces that shots hit.                               |
| `creatures/`      | The Ashen, their movement, reactions and attacks.                                |
| `creatures/herd/` | How the page draws groups of Ashen and times their movement, attacks and sounds. |
| `deep/`           | The Deep, healing and knockouts.                                                 |
| `devtools/`       | Playtest actions, fixture data and the voice benchmark.                          |
| `effects/`        | Footsteps, hit effects, embers and light.                                        |
| `forest/`         | Tree placement, region coordinates, canopy light and the planting worker.        |
| `gathering/`      | Resource nodes, tools, yields and materials.                                     |
| `group/`          | Membership, invites and who hears voice chat.                                    |
| `home/`           | Building pieces, placement, storage and the kiln.                                |
| `hud/`            | On-screen panels, controls, lessons, starter objectives and the loading screen.  |
| `inventory/`      | The bag, hotbar, item selection and shared storage rules.                        |
| `items/`          | Item icons and pictures.                                                         |
| `landmarks/`      | Camps, forts, guardians and chests.                                              |
| `lantern/`        | Claims, fuel, level costs and crafting.                                          |
| `map/`            | The map screen, label placement, compass, signals and markers.                   |
| `maps/`           | Terrain data and home plots.                                                     |
| `movement/`       | Keeper speed, sprinting and collision shape.                                     |
| `night/`          | The day cycle, home sieges and load tests for large battles.                     |
| `outfits/`        | The keeper's appearance and outfit previews.                                     |
| `particles/`      | Particle effects and their sprites.                                              |
| `pine/`           | The fort defense and the Warden fight.                                           |
| `pvp/`            | Combat between players and dropped cargo.                                        |
| `quickUse/`       | The quick item wheel, heals and flares.                                          |
| `register/`       | The isolated lighting and art study in `register-test`.                          |
| `rules/`          | Damage rules, expiration, daily limits and room timers.                          |
| `scenes/`         | The page and room scenes, test setups and benchmarks.                            |
| `sound/`          | Audio cues for movement, combat and the world.                                   |
| `weapons/`        | Guns, aiming, firing and reloads.                                                |
| `woodsman/`       | The keeper's body, animations, pack and held tools.                              |

## How long the tests take

Measured on a computer with 16 threads, `npm test` took about 5 minutes when little else ran as it began. `npm test test/` took about 43 minutes with four workers, while other work shared the computer.

## Scene guide

The page registers every scene below except `night-bench`. Use that scene for headless benchmarks.

| Scene                    | What it is                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `deep-held`              | The Deep at night, held, behind a dark trunk, which the hiding check's Deep reads.          |
| `forest-edge`            | The forest edge in its painted look, the old slice, opened with its map's setting.          |
| `forest-edge-stand`      | The forest edge by day, spawning at the stand the checks read.                              |
| `forest-edge-stand-noon` | The stand under a held noon, which the hiding check's day stand reads.                      |
| `gathering`              | Gathering on the forest edge, on placeholders.                                              |
| `night`                  | The night on the forest edge, with a stand-in lantern at the spawn.                         |
| `night-held`             | The whole night, held past its twilight, which the hiding check's night edge reads.         |
| `register-test`          | A one-day style test of the painted register, with no gameplay rules.                       |
| `twilight-held`          | The night's twilight, held, which the hiding check reads.                                   |
| `night-bench`            | A world's whole night at once, for a capacity bench. No page opens it: `simulate` names it. |
| `hundred-bench`          | A hundred players spread over the forest edge, held in one phase, for the capacity bench.   |
| `keeper-fixture`         | The keeper on level ground for animation and held-item checks.                              |
| `rock-preview`           | Mineable rocks at different stages on the valley map.                                       |
| `valley`                 | The forest on the 2.4 km valley at the design's distances, which the page opens on.         |

For the smaller test map, see [how to open the forest edge](scene/valley.md#reached-from).

## Simulation and rendering

The room runs 20 ticks a second and sends an update after each tick. You can find the rate in `src/game.ts`. Every speed, cycle time and timer in the game is counted in seconds, so none changes with the rate. The night's spawns are bounded per tick, 8 creatures and 8 spawn checks with a route search across the room, so a burst of siege spawns comes out over 1.5 times as long at 20 ticks as at 30 ticks. A 32-creature wave at the Pine comes out over 4 ticks, 200 ms against 133 ms at 30 ticks, with 150 ms from its first creature to its last against 100 ms at 30 ticks. A top home siege's wave of about 60 takes 8 ticks, 400 ms against 267 ms at 30 ticks. Route searches and other sieges that share those ticks make each longer.

[The frame](performance.md) gives the GPU frame at each quality level and what each part of it costs, for a look pass to weigh a new element against, and the CPU frame at night.

## Mechanics

The mechanics each have a page: [the lantern](mechanics/lantern.md), [the group](mechanics/group.md), [the home](mechanics/home.md), [gathering](mechanics/gathering.md), [the night](mechanics/night.md), [the Deep's rules](mechanics/deep.md), the knockout, the cargo bag, the ember coal and the healing, [the landmarks](mechanics/landmarks.md), [the PvP rules](mechanics/pvp.md), [the PvP zone](mechanics/wedge.md), [the weapons](mechanics/weapons.md), and [the outfits](mechanics/outfits.md). The play check's tools have a page too: [the playtest actions](mechanics/playtest.md). [The look](ui/style.md) says how every card, strip and result is drawn, with its frames. So does the world's daily fight: [the Pine's event](mechanics/pine.md). [The economy](economy.md) shows every resource, recipe and level cost in one view.

## On a phone

The touch buttons stand in the bottom-right corner, two to a row from Jump in the corner, and hold only what can act now. That is the tool in hand's verbs, the lantern in reach, the night's orders where they could do something, a revive where one would act, and the quick item's two buttons where one is at hand. Crouch stands beside Jump and toggles, one tap down and the next up, where the keyboard's C holds. Above them a row of smaller buttons holds the three tools that change what the thumb does: Hammer, Plant and Map. `src/hud/TouchLayout.tsx` lays them out.
