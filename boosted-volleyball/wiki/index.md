# Boosted Volleyball

Boosted Volleyball is two-on-two volleyball played with cars on a walled beach court. Each player drives a car that boosts, jumps, flips, climbs the walls and rolls into the ball, and each side gets three touches before the ball must cross the net. It plays on a computer, with a controller or a keyboard and mouse.

Every page joins a room. Each party has its own lobby room, which holds the home screen, each player's practice court and a custom match. The Quick Play and Ranked queues fill a match room for each match. The room decides every hit and every point, and each page draws what the room streams.

Boosted Volleyball is also a template: `spawnite create <folder> --template boosted-volleyball` writes a copy of it to change into your own game. It is a full game of over 500 source files, not a starter. To start a new game, use the `minimal` or `example` template, and read this one for its mechanics.

## Run and test it

Run each command in the game's folder. With another package manager, run the same script, such as `pnpm dev`.

- `npm run dev` serves the page and starts the game's room beside it. Open the address it prints.
- In a copy, `npm test` skips the slow files listed in `test/slow.json`. To run one of them, name it, as in `npm test test/practice/lessonSteps.test.ts`.
- `npm run check` runs the type check and the linter.

## How long the tests take

Before you publish, run `npm test test/` to check every file. In one comparison on a busy computer with 24 threads and six test workers, `npm test` took about 4 minutes and the full run took about 8 minutes. Your times depend on how many workers you use and what else is running.

## The scenes

The game ships one scene. The following table lists it:

| Scene   | What the player does                                                                                                              | How it ends                                                                          |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `court` | Picks Quick Play, Ranked, Practice or a Custom match on the home screen, then plays two-on-two matches, drills or flight courses. | It has no end: each match ends on its results screen and returns to the home screen. |

`src/scenes/CourtBench.tsx` is not a scene the page opens. It wraps the court with practice's bench rule, for `spawnite simulate` and `spawnite play bench` to load on their own.

Some code runs on the dev server alone, behind `import.meta.env.DEV`, and no player meets it:

- The proof route in `src/hud/proof/` draws the HUD's and the menus' states from fixtures. Open it with `?proof=<state>` in the address, or the playtest action `Proof <state>`. `src/hud/proof/proofState.ts` lists the states.
- The `?carSkin=` and `?boostEvery=` address switches stage a car skin, and every car's boost drawn lit, for a profile.

## Where things live

Each area of the game keeps its plugin, its views and its devtools in files of its own, so a change to one area seldom edits another's. `src/game.ts` is the game's table of contents, which lists every plugin, and `src/room.ts` declares the room kinds and the two queues.

The following table gives one line for each folder under `src/`:

| Folder      | What it holds                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/`      | `app.tsx`, the game's mount with its one scene, and `devtools.tsx`, which joins each area's devtools in a module players never download.                           |
| `arena/`    | The walled court's numbers, its rounded surface, the flat pieces the ball bounces off, the coast's shape, and the practice courts that share one place.            |
| `ball/`     | The ball plugin: its flight, each contact and hit, the set, and the refusals a hit command returns.                                                                |
| `bots/`     | The bots that fill empty seats: how each one plans, drives, meets the ball, sets and celebrates.                                                                   |
| `car/`      | The car plugin: the driver's inputs, the sprung car's step, boost, jump, flip and air control, and the car's look.                                                 |
| `devtools/` | Each area's dev panels and playtest actions, in a file each, such as the tuning panel.                                                                             |
| `hud/`      | Everything drawn over the scene: the home screen, the match HUD, practice and lessons, the garage, shop and paint, ranks and results, parties and the UI kit.      |
| `lobby/`    | The lobby room: the home screen's modes and words, parties and invites, the search, the match room's record, ranks and voice.                                      |
| `maps/`     | `court.json`, the court's map, which `game.ts` registers by its file name.                                                                                         |
| `practice/` | Practice: the drills, the lessons, the flight courses over the bay, the player's progress, and the bench rule.                                                     |
| `rules/`    | The match: the serve, the rally and its touches, the referee, the score, the sides and roster, stats and the end. `rallies.ts` is its plugin.                      |
| `scenes/`   | `Court.tsx`, the one scene, and `CourtBench.tsx`, the bench entry.                                                                                                 |
| `settings/` | The player's settings the room keeps and the page reads: the camera, the controls and what is saved.                                                               |
| `sound/`    | The sound cues and what plays them: the car's engine and boost, the ball's bounces, the count, the music and the match's end.                                      |
| `tuning/`   | `defaults.ts`, every number of the game with its range, step, unit and panel group, and the plugin that applies it.                                                |
| `views/`    | The 3D the page draws, a folder for each area: `ball/`, `camera/`, `car/`, `carEffects/`, `court/`, `effects/`, `light/`, `lobby/`, `practice/`, `set/`, `venue/`. |

At the root of `src/`, `main.tsx` is the page's entry, `game.ts` and `room.ts` declare the game and its room, `products.ts` holds the paid looks, and `styles.css` holds the styles. `npm run models` writes the `models.*` files from the models in `public/assets/` and the `models` field of `package.json`, and `npm run dev` runs it first, so never edit those files by hand. The tests under `test/` mirror the folders under `src/`, with shared helpers beside them and profile scenarios in `test/scenarios/`.

To change the drive lesson, start with the ring positions in `src/practice/lessonPose.ts`. The room checks each ring in `src/practice/lessons.ts`, and `src/views/practice/LessonMarks.tsx` draws the same rings. The `drills` plugin in `src/practice/drills.ts` registers the lesson judge. Find the plugin in `src/game.ts`. Check the ring order in `test/practice/lessonSteps.test.ts`.

Within `src/views/`, start with the part of the scene you want to change.

| Folder        | What it draws                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ball/`       | `BallViews.tsx` mounts the flight marks in `BallMarks.tsx` and the contact flash in `HitFlash.tsx`.                              |
| `camera/`     | The view from the car, the ball camera and the cameras for the menus and match results.                                          |
| `car/`        | The car body, paint, wheels and shadows.                                                                                         |
| `carEffects/` | Boost and tyre effects. `skinTrails.ts` tracks each car's trails and `skinDrawing.ts` draws them.                                |
| `court/`      | The floor, boards, glass, net and stands. Start with `CourtView.tsx` for the playing surface and `EndStands.tsx` for the stands. |
| `effects/`    | Particle emitters in `courtEffects.ts`, their materials and fades in `particleLook.ts`, and the bursts at a point or a win.      |
| `light/`      | The light and sky colors shared across the court and beach.                                                                      |
| `lobby/`      | The beach and parked cars behind the menus.                                                                                      |
| `practice/`   | Lesson marks, flight rings and landing pads. `CoursePadView.tsx` draws the pads and finish line.                                 |
| `set/`        | The reach of a set and the cues for a lift.                                                                                      |
| `venue/`      | The shore, rides and town. `seasideAssembly.ts` combines the scenery into meshes that `Venue.tsx` mounts.                        |

## What to copy

Copy Boosted Volleyball's area layout, its one tuning table and its headless tests of the rules. Its large view files are dressing, not a size to aim for.

- One plugin for each area, listed once in `src/game.ts`, with a comment wherever the order matters.
- Commands that the room decides, each with a typed set of refusals, as in `src/ball/balls.ts` and `src/rules/rallies.ts`.
- One tuning record that gives every number its range, unit and panel group, in `src/tuning/defaults.ts`.
- Rules written as pure functions, tested headless without a world, as in `test/rules/referee.test.ts`.
- Devtools kept in one file for each area and joined in a module players never download.

Two parts fit this game alone. The practice courts share one place, which holds only because their bodies never collide, as `src/arena/courts.ts` says. The sprung car in `src/car/sprung.ts` steps a car against this arena's own surface. It is game code because the engine has no vehicle a page can roll back, so a car that needs no rollback can use the engine's physics or its track mover.
