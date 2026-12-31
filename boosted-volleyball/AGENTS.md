# boosted-volleyball

A game on Spawnite, written by `spawnite create` from the boosted-volleyball template.

## Rules

- Prefer what the engine ships over code you write, such as `Particles` and `Emitter` for an effect: look the mechanic up in the index below before you build it.
- Read a page from the path in the index; it matches the installed engine.
- The engine's types are in `.d.ts` files in folders under `node_modules/@spawnite/engine/dist/` and `node_modules/@spawnite/engine/readable/`, where an entry such as `@spawnite/engine/matches` keeps its own, so search both: `grep -rn Name node_modules/@spawnite/engine/dist node_modules/@spawnite/engine/readable --include='*.d.ts'`. Quote the pattern, or zsh expands it. In PowerShell, which has no `grep`: `Get-ChildItem node_modules\@spawnite\engine\dist, node_modules\@spawnite\engine\readable -Recurse -Filter *.d.ts | Select-String -CaseSensitive Name`.
- With the Spawnite MCP: `list_wiki`, `search_wiki`, `read_wiki`.
- Run `pnpm run check` before you say a step is done. It checks types, lint and message catalogs. Fix the errors it reports.
- [wiki/index.md](wiki/index.md) maps this game's folders: read it before you add a file, and keep it true when you add a folder.
- While you work, run the test files you changed with `pnpm run test <file>`, or all but the slow files listed in `test/slow.json` with `pnpm run test`. Before publishing, run all tests with `pnpm run test test/`, which can take many minutes for a large game. [How long the tests take](wiki/index.md#how-long-the-tests-take) gives measured times.
- A `ponytail:` comment marks a deliberate limit and names what would lift it. Write one where you leave a limit on purpose.
- When an error comes from Spawnite rather than the game's code and no guide page explains it, read the guide page `learn/report-a-problem`. Search https://github.com/spawnite/feedback by the symptom and the error's text first, closed issues included, and show the creator anything you would post there, a report's complete draft, a comment or a reaction, and post it only once the creator approves. Private details go to creators@spawnite.com, never into a public report.
- When a command or a tool's reply ends with a line saying a newer Spawnite is out, run `pnpm exec spawnite upgrade` before you build more: it moves every `@spawnite` package together and prints each name that changed and what to write instead.

## How to work

Finish one small change and see it work before you start the next. The tools named here belong to the Spawnite MCP. Without the MCP, run `pnpm exec spawnite --help` to list the commands that do most of the same steps.

When your session has no Spawnite tools, say so to the creator in one sentence before you build. Say what is missing, that `pnpm exec spawnite plugin install` adds it for their next session, and that you go on with the commands, which cover most of the tools. When the Spawnite server is set up and failed to connect, give the creator its error and the fix the error names instead. Missing tools never mean a step is not allowed, and never a reason to write by hand a file that a command writes. When a step has no command, say so too before you write its file by hand.

1. Say what done looks like before you build.
    - For a rule, write the test first and watch it fail.
    - For a look, write one sentence and pick the camera you will shoot from. If the game has a shot list and no reference yet, take a baseline before you edit. Start a headless playtest as in step 3 and check the opening view with `screenshot`. Call `compare_shots` with `accept: true` and open the reference images it names. Leave out `session` when the screenshot used `start_playtest`. With no `session` and no `director` session running, `compare_shots` starts a session of its own beside the playtest and stops it after, which a room game's shots need, or use a fresh `director` session for each accept or compare.
        - Without the MCP, run `pnpm exec spawnite play start`, then `pnpm exec spawnite play compare --accept`, then `pnpm exec spawnite play stop`, and the same with `compare` in place of `compare --accept` after the edit: a room game's shots compare only after a fresh start.
        - A shot that holds something moving between runs, such as a spinning object, can fail past 1%: frame the shot away from it, or give that shot its own `share` in `test/shots.json`, such as `0.08` for 8%.
2. Build it, and mount it in a scene.
3. Run it and look.
    - For a rule, run the test. A test that fails with "a borrowed record ends with its entity's trait" read a trait's values after removing that trait or destroying its entity: copy what the rule needs into variables before the removal. The game's `test/setup.ts` makes the tests catch this as a playtest's room does, so keep it in the Vite config's `setupFiles`.
    - For a look, call `start_playtest` with `tab: false`, then `screenshot`.
    - For anything that moves, run `pnpm exec spawnite play start`, then `pnpm exec spawnite play timeline` with the control that starts it, such as `KeyE`: the `timeline` tool refuses a room game.
    - For anything a second player meets, call `start_playtest` with `pages: 2`, two players in one room, then `send_input` on one page and `screenshot` on the other: `page: 2` names the second player's. Without the MCP, run `pnpm exec spawnite play start --pages 2`, then `pnpm exec spawnite play screenshot --page 2`.
    - For a model's rig or clips, call `check_model` as `make_model`'s reply names it, and report every fault the sheet shows.
    - For an avatar you add or change, or an item a hand holds, call `check_model` on the `.vrm` with `hands: true` without being asked. Look at each finger and the palm on both hands, and report every fault. Then `screenshot` the hand round the item in the game, close up.
    - For hit zones that follow a model's bones, run `pnpm exec spawnite play hit-zones` on the playtest and report its worst gap. It fails where a drawn zone stood off where shots are judged for too long, and says not checked where it could not compare such a model: fix the cause it names, or bring a body of the model into view, and run it again.
    - For something that first appears or changes in play, such as an enemy, an item, a placed piece or a HUD effect, profile its first use: a frame that waits on a shader or an effect as it first builds is a stutter every player meets. Adapt `pnpm exec spawnite play profile --drive idle --hitch 25 --press KeyE@1` to the controls that reach it, adding `--trace` for a HUD effect, and check that the action happened, such as by a `spawn` mark in the output. Read the hitches after the loading screen lifts as the guide page `engine/testing/hitches` says, and report an action the run did not reach as untested.
    - For the moment the loading screen lifts, act on a line in a reply that says `A picture took` or `built in the first 5 s`: a new player's picture can freeze there. `pnpm exec spawnite play profile` says pass or fail for it on an empty shader cache, or not read on a busy machine, and the guide page `learn/troubleshooting` has the fix, under A freeze after the loading screen.
    - When the result is wrong, call `describe_entity` and `read_console`.

    Say what passed, what failed, and what is unproven.

4. Fix it and shoot again from the same camera. When the result is right, keep it:
    - For a rule, keep the test.
    - For a look with `test/shots.json`, call `compare_shots` after each change. Call it with `accept: true` to keep an intentional change after you inspect the frame.
5. Stop after three tries that get no closer, and ask the creator. Show the shots, say what still differs, and offer choices.

## Check the frame before publishing

Do this before the first publish, and before a later one that adds to what a scene draws.

1. Reach busy gameplay, such as the largest fight or the fullest view, and profile it at Low: `pnpm exec spawnite play profile --quality low --no-cpu --render`. Get there with `--scene`, `--until` or `--press`. Add `--drive idle` when one of those already brings you there, so the last shot shows what you measured.
2. Open the last shot, the `-last.jpg` file the reply names, and confirm it shows that scene. If it does not, change the route and run again.
3. Read the reply's last lines: the frame time first, then the draw calls, which are commands sent to the GPU. When they name a next command, run it to find the cause. Then, or when they name something to try, go to step 4. When they name neither, go to step 5.
4. Before you change anything, record the route three times, because times move between runs. Give each run its own file: `--out .spawnite/profile/before/<run>.json`, with 1, 2 and 3 for `<run>`. The guide page `engine/testing/keeping-content-cheap-to-draw` says what makes a scene cheaper, such as one material shared by many objects. Change one thing, and record it three times into `.spawnite/profile/after`. Compare the last shots, then the draw calls in the replies, which barely move. Set the folders side by side with `pnpm exec spawnite play profile compare <before> <after>`. Keep the change when the picture holds and the draws or the main thread's time fell.
5. Tell the creator what you measured and what you did not. Low on a computer does not show that a phone keeps up, so call phone performance untested until someone plays it on a phone.

## The store page

In `package.json`, set `spawnite.store.name` to the title players see on the loading screen. It starts as the folder name. Set `spawnite.store.capture.file` to the image to show behind it.

In `spawnite.store`, set `genre` and up to five ordered `tags` (at most one second genre) using exact ids from [Publishing](https://wiki.spawnite.com/platform/publishing/store-page/#pick-a-genre-and-tags). Pick what the player spends most of a full session doing. If two fit the same play, take the narrower one, and you may put the other in `tags`. On a tie, ask the creator.

- Placing towers is Strategy. Winning aim duels is Shooter.
- Keeping yourself alive is Survival. Directing others to hold out is Strategy.
- Choose Party when a crowd competes over short obstacle courses and the slowest drop out each round. Choose Platformer when clearing the course is the challenge. This line never overrides Shooter for a battle royale with guns.
- Long fights whose gear serves the next fight are Action, with `rpg` in the tags.
- Action, Adventure and Arcade are for a game no other line fits.
- Where a game has two separate modes and neither fills most sessions, that is a tie. Ask the creator, and with nobody to ask take the first mode the game offers a new player, and say which you picked.

## Playing the game

- As soon as the game plays, and before you change it, start `pnpm run dev` in the background so it keeps running, unless it already runs. On Windows, start it from PowerShell with no window: `New-Item -Force -ItemType Directory .spawnite | Out-Null; Start-Process cmd.exe -ArgumentList '/c','pnpm run dev' -WindowStyle Hidden -RedirectStandardOutput .spawnite\dev.log -RedirectStandardError .spawnite\dev-errors.log -PassThru`. It prints the process id. Its output, the address included, goes to those two logs in `.spawnite`, which git leaves out, and `taskkill /PID <id> /T /F` stops it. Give the creator the address it prints in one sentence: they can keep that tab open to watch each change land. Leave it running until they ask you to stop it. Start it when the creator is away too, and give the address again when you hand back: only a creator who says they do not want to watch gets no server.
- For a room game, `pnpm run dev` starts its room and stops it when the dev server stops.
- Another game's dev server may already hold the usual ports. Then `pnpm run dev` takes the next free page port, such as `http://localhost:5174/`, and a free port for the room, and its output says so. Give the creator the address this game's dev server printed, never one from memory.
- Your own checks run on a headless page, `start_playtest` with `tab: false`, never on the creator's tab, in rooms of their own. So after a change, before you tell the creator to look, read the dev server's output: an error, or a `[room]` line that says the room failed or stopped, means the creator's page is broken too.
- The creator judges how the game feels on the dev server's page that `pnpm run dev` serves, which runs React's production build, the build players get. `pnpm exec spawnite play start` and your playtests serve React's development build, with React's warnings, for debugging a component. `pnpm exec spawnite play start --person` opens a separate playtest on the build players get. Set `SPAWNITE_REACT_BUILD=development` before `pnpm run dev` for React's warnings.
- On the dev server, F8 marks a moment the creator wants you to see; read it with `replay`. A built page keeps no replay.
- The key left of 1 opens the devtools: on the dev server, at the address `pnpm exec spawnite build --serve 4510` prints, and on the published game for the creator alone, signed in. They hold a free camera, the light at any hour, the world's time and weather, and the game's own panels. `?devtools=off` in the address shows a page as a player gets it.
- The devtools guide page, `engine/testing/devtools`, lists the tools on each page and how to add a panel, an action or a command only the creator may send.
- After you change the map for the creator, such as a prop moved or a hill flattened, offer the editor in one line, once a session: on the dev server's page, the **spawnite** button, then Map, changes the map by hand. The guide page `learn/edit-your-map` says how. Make the edit the creator asked for first, never in place of it. A spot the creator sends from the ground's menu reaches you with its coordinates.

## Backup

Nothing backs this project up until it is pushed: the platform keeps the builds a creator publishes, never this folder. When the project has no remote yet, offer the creator a GitHub repository for it. Before you make one, name where it goes, whether it is private or public, and that it holds every file the commits hold, then create it only on their yes, private by default, such as with `gh repo create --private`. Keep an existing remote as it is. Push after each session's work.

A commit needs a name and an email in git's config, and a fresh install of git has neither. Where `git var GIT_COMMITTER_IDENT` fails, ask the creator for their name and email, then run `git config --global user.name "Their Name"` and `git config --global user.email "their@example.com"`.

## The engine's guide pages

<!-- BEGIN:spawnite-engine-index -->
`pnpm install` writes the index of the installed engine's guide pages here.
<!-- END:spawnite-engine-index -->
