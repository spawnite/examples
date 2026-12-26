# The example

The `example` template opens on a robot in a meadow. Choose **Play** to kick a ball through three rings. If you play alone, you can also choose **Platforms** to climb five steps.

```mermaid
flowchart LR
    lobby -->|Play| run
    lobby -->|Platforms| platforms
    run -->|Back to lobby| lobby
    platforms -->|Back to lobby| lobby
```

You can return to the lobby from either result or from the menu during play. Press Escape or Start, or tap the menu in the top left. In a room the round continues for everyone. Choose **Play** to see its current score or result.

The wallet in the top right shows your coins across scenes. A coin adds to your wallet. Only a new ring adds to the shared score.

## Where things live

- `src/game.ts`: the game's plugins and its save, which the page and the room both load.
- `src/main.tsx` and `src/app/`: the page's entry, the app that mounts the scenes and the coin readout, and the devtools it loads in development.
- `src/scenes/`: one file per scene. `Lobby.tsx`, `Run.tsx` and `Platforms.tsx` ship.
- `src/entities/`: one entity a file: the ball, the coin, the platform, the ring, the robot and the tree.
- `src/hud/` shows the ring count, result and controls. `BackToLobby.tsx` adds the menu entry and the result button.
- `src/views/` draws the lobby trees, frames the course and plays the kick and goal sounds.
- `src/behaviours/`: the ball's roll, `StillDay`, which holds the time of day still, and the plugins for kicking, scoring goals, and counting wins.
- `src/models.ts`: the models the game registers. The bake writes `src/models.json` from `public/assets/`.
- `src/assets/`: art the game imports. It starts empty.
- `test/`: the tests, in folders that mirror `src/`.

To play a created copy, run `npm run dev`. Run `npm test` to test it. With another package manager, run the same scripts from `package.json`.

- `check` checks the types and the lint.
- `build` bakes the models and builds the game for production.

## Move a ring

1. Change one entry in `ringPositions` in `src/scenes/Run.tsx`. Keep its opening within reach of the ball before the 6 m return boundary.
2. The scene places a `Ring` for each entry inside `Match`. The list's length sets the winning score. `src/entities/Ring.tsx` gives every ring its own `scored` flag.
3. The `runs` plugin in `src/behaviours/runs.plugin.ts` checks the crossing after physics. `src/game.ts` registers the plugin for both solo and room play.
4. Run `npm test -- test/balance.test.ts`. Its winning route kicks the ball at each ring where you put it, from behind the ball. If a kick misses, the failure names the ring. Try that shot in play: move the ring if you can't make it either, or change the route in the test if you can.

## Change the controls guide

Edit `MeadowControls` in `src/hud/CameraHint.tsx` for the lobby and the run, or `src/scenes/Platforms.tsx` for the climb. Add or remove a `HintRow` inside `HintPanel`. Give the row a label and an `InputPrompt` for the action. On touch screens, the prompt already names the control, so the row hides its label. `CameraHint` supplies the camera rows in both meadow scenes.

To fade the guide after a few seconds of play, set `hintSeconds` for a mouse or `touchHintSeconds` for touch in `src/hud/HintPanel.tsx`. Leave either value at `null` to keep the guide visible on that device.
