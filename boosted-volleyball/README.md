# boosted-volleyball

This game started from the `boosted-volleyball` template on Spawnite.

Run these commands from this folder. If you cloned the project or skipped installation, run `pnpm install` first.

- `pnpm run dev` starts the game. Open the address it prints in your browser.
- `pnpm run check` checks the code for type and lint errors.
- While you work, run the test files you changed with `pnpm run test <file>`, or all but the slow files listed in `test/slow.json` with `pnpm run test`. Before publishing, run all tests with `pnpm run test test/`, which can take many minutes for a large game. [How long the tests take](wiki/index.md#how-long-the-tests-take) gives measured times.
- `pnpm exec spawnite play start` starts a headless playtest. End it with `pnpm exec spawnite play stop`.

[AGENTS.md](AGENTS.md) tells your agent how to work on the game. The [game wiki](wiki/index.md) maps the project.

## [Template license](https://github.com/spawnite/examples#license)

The template's code is under the MIT No Attribution License (MIT-0), as [LICENSE](LICENSE) says.

> Each file a game's `catalog.json` lists keeps the license its row names, whether it comes from the shared asset library or from the game itself.
