# Spawnite examples

This repository holds the games you can start a Spawnite game from, one project per folder, for you and your agent to read, copy and build on. Each folder is the project that `create` writes from the template of the same name at release 0.2.4 of the `@spawnite` packages.

Spawnite is the multiplayer game engine and platform built for your agent. Your agent writes the game in TypeScript and React on the Spawnite engine, and runs it headless from the command line to step it, take screenshots and test it. You publish the game to players on the web. A game for several players runs in a room the server steps, and a game for one player needs none.

## Start a game

To start a game from one of these folders, run the following command:

```sh
npx @spawnite/cli@0.2.4 create my-game --template minimal
```

Replace `minimal` with any folder name from the table below. The command runs the release that wrote this repository, so the table and the templates match. `create` writes the game into `my-game` and installs its packages from npm. Then run `npm run dev` in `my-game`, which prints the address to open in your browser. [Install Spawnite](https://wiki.spawnite.com/learn/install/) lists the Node version and the tools you need, and what else `create` takes, such as `--room` for a game friends join.

## The games

Start your own game from `minimal`, the smallest, or `example`, which shows the engine's features. The others are complete games: play them, read them for their mechanics, or start from one that is close to yours.

Each row is a folder of this repository, and `--template` takes its name:

| Folder | What it is | Players |
| --- | --- | --- |
| `example` | Kick a ball through three rings or climb five platforms in a meadow. | Alone, or in a room with `--room` |
| `homestead` | A farm in a pixel diorama: plant a wheat plot, watch it grow, harvest it and sell it at the market stall. | Alone |
| `juice-island` | A busy beach market on a tropical island friends run together: pick fruit, press juice, stock the stalls and serve the customers. | In a room |
| `last-light` | A persistent world where players gather by day, build homes in their lanterns' light and hold them through the night. | In a room |
| `minimal` | One scene on a plain grid with a character the player controls. | Alone, or in a room with `--room` |
| `boosted-volleyball` | 2v2 car volleyball on a beach court at sunset: drive, boost, jump, climb and roll into the ball. | In a room |

`npx @spawnite/cli@0.2.4 list` prints the same templates with the parts `spawnite add` writes, which [spawnite/templates](https://github.com/spawnite/templates) holds.

Each release replaces every folder here whole, so a change sent to this repository does not last.

## License

The code in this repository is under the MIT No Attribution License (MIT-0), as [LICENSE](LICENSE) says. You may copy it, change it and ship it, with no credit required.

The following parts keep their own licenses:

- **Models, pictures and sounds.** Each file a game's `catalog.json` lists keeps the license its row names, whether it comes from the shared asset library or from the game itself. A `cc0` file is free for any use. A `platform` file is free to use in a game that runs on the Spawnite engine, and goes nowhere else. A copy you pass on in a game's source or a template keeps its `catalog.json` row with it, as [the `platform` license](https://wiki.spawnite.com/platform/assets/#the-platform-license) says. The games' MIT-0 license does not reach these files.
- **The `@spawnite` packages.** Each game installs them from npm under the [Spawnite License 1.0](https://spawnite.com/license/1.0). It lets you build and test your games for free, and you publish a game that uses the engine through Spawnite. [License](https://wiki.spawnite.com/platform/license/) summarizes it in plain words.

## Learn more

- [Wiki](https://wiki.spawnite.com): how the engine works, and how to build a game with your agent.
- [spawnite/plugin](https://github.com/spawnite/plugin): the plugin that gives Claude Code the Spawnite tools and skills.
- [Spawnite](https://spawnite.com): the published games, to play in your browser.
