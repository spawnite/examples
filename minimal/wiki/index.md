# The minimal game

The minimal game is the game `new_game` writes from the `minimal` template: one scene where the player walks a character on a plain grid. It has no goal and no ending, and a new game starts from it.

| Scene  | What the player does                     | How it ends    |
| ------ | ---------------------------------------- | -------------- |
| `play` | Walks and jumps the character on a grid. | It has no end. |

## Where things live

- `src/game.ts`: the game's plugins and its maps, which the page and the room both load.
- `src/main.tsx` and `src/app/`: the page's entry, the app that mounts the scenes, and the devtools it loads in development.
- `src/scenes/`: one file per scene. `Play.tsx` is the one scene that ships.
- `src/entities/`: one file per entity. The folder first appears when you add an entity. `spawnite add entity Coin` or the MCP tool `add_entity` writes the file there.
- `src/hud/` shows the controls throughout play. On a computer, the guide shows whether camera lock is on. Press Shift to toggle it. On a phone, the guide shows the touch controls and gestures in the upper right.
- `src/behaviours/`: `StillDay`, which holds the time of day still.
- `src/devtools/`: the Character panel and the playtest actions it shows as buttons, which `spawnite play action` runs by name.
- `src/models.ts`: the models the game registers. The bake writes `src/models.json` from `public/assets/`.
- `test/`: the tests, in folders that mirror `src/`.

## Change the controls guide

Add or remove a `HintRow` inside `HintPanel` in `src/scenes/Play.tsx`. Give the row a label and an `InputPrompt` for the action. On touch screens, the prompt already names the control, so the row hides its label. `CameraHint` supplies the camera rows.

To fade the guide after a few seconds of play, set `hintSeconds` for a mouse or `touchHintSeconds` for touch in `src/hud/HintPanel.tsx`. Leave either value at `null` to keep the guide visible on that device.

## One edit, end to end

Move the start one square sideways: change the first value of `spawnPosition` in `src/scenes/Play.tsx` to 1, a metre along x. On the page, walk away, then choose Back to start in the Character panel: the character returns to the new start, where x is 1, not to the centre. The scene places the character at `spawnPosition`, and the Back to start action in `src/devtools/playtestActions.ts` puts it back there. `src/app/devtools.tsx` registers that action, and `test/devtools/playtestActions.test.ts` tests it.

The scripts in `package.json`, run with your package manager, such as `npm run dev`:

- `dev` bakes the models and serves the game.
- `test` runs the tests.
- `check` checks the types and the lint.
- `build` bakes the models and builds the game for production.
