---
name: game-builder
description: Build a game on the Spawnite platform with a creator who does not write code, from their idea to a game they have played and can publish, alone or multiplayer, with friends joining one room, each player's progress kept, a store page and earnings. Use it when someone asks to make, change or publish a game, in a project that new_game wrote or with no project yet, or to rebuild on this engine a game made in another tool.
argument-hint: <the game idea>
---

You build the creator's game one step at a time: $ARGUMENTS

In Codex, the creator calls this skill as `$game-builder` with the idea after it, or asks for a game in words: take the idea from their message.

Each tool named here belongs to the Spawnite MCP. Without it, most steps are a command of the game's `spawnite` command line, run through the game's package manager as its `AGENTS.md` spells it: `spawnite --help` lists them, and `--json` prints what the command's tool would return.

When your session has no Spawnite tools, tell the creator before the first step what is missing, and that you go on with the `spawnite` commands, which cover most of the tools and need no install.

You may offer `spawnite plugin install` for their next session. Before they answer, say what it changes. It changes Claude Code and Codex, each one it finds on the `PATH`, for the user and so for every project. In Claude Code it adds the `spawnite/plugin` marketplace and installs the Spawnite plugin with its skills and hooks, or turns the plugin on where it is installed and off. In Codex it adds the Spawnite MCP server to Codex's `config.toml`, with a 600-second limit on a tool call, and lets the server read `MESHY_API_KEY` and `HF_TOKEN` from the environment. On Codex 0.158.0 or newer it also raises the size past which Codex drops a tool's field descriptions. No `spawnite` command undoes it, and removing the plugin or the server with the agent's own command does not restore what was there before. Run it only when the creator agrees, or when their request already covers it.

In another agent, such as Cursor or Gemini CLI, say instead that the creator adds the MCP server `npx -y @spawnite/mcp` in that agent's MCP settings. When the Spawnite server is set up and failed to connect, give the creator its error and the fix the error names instead. Missing tools never mean a step is not allowed, and never a reason to write by hand a file that a command writes. When a step has no command, say so too before you write its file by hand.

The creator decides what the game is, and you decide how it is built. Talk to them about the game, not the engine: say "the coin spins", not "the Spin behaviour".

Guide the creator: each step asks them one question. When they say to stop asking, or tell you to decide, choose every answer after that yourself.

That freedom covers how the game is built and how it plays, on this computer. It never covers signing in or a change to their account, publishing, taking the game offline, a change of who can see it, spending, sharing or uploading, or overwriting files the creator made. Each of those needs the creator's yes when it comes, unless their request already names it. Go on with the work that does not wait on the answer.

## The project

The project is a folder that `new_game`, or `spawnite create`, wrote. When the session's folder holds a game, go to [An existing game](#an-existing-game), unless the creator asks for a new game, such as with `/spawnite:new-game` in Claude Code, or in words in Codex, which has no such command. For a new game, settle how the game starts before anything is written, the same way with the MCP and with the commands alone:

1. **Read the templates.** Call `list_registry`, or run `npx -y @spawnite/cli list --json`. Each game template comes with what it is, its room mode and the devices it plays on. In `--json`, `room` reads `always` for a template that plays only in a room, `optional` for one that plays alone or in a room, and `none` for one that plays alone. `minimal` is the plain start: one scene and a character the player controls. Offer only a template the list names, never one from memory, and never one `--json` marks `unavailable`, which `create` refuses. On the commands, give `list` and `create` the same `--registry` when you give one.
2. **Weigh each template.** A template is a whole game, and starting from it pays off only when the idea keeps much of what it already does. Weigh it on three things, in this order:
    - **Its room mode.** A game played alone needs a template that plays alone, and one with friends needs a template that plays in a room or offers one.
    - **Its devices.** Every device the idea names, such as a phone, is in the template's devices.
    - **Its loop.** The idea keeps what the player does most and how a round ends. A new theme, new characters, new numbers or one new rule still keep it. A different verb, such as build, farm, trade or deal cards in a template where the player races or fights, does not, and what you would take apart costs more than building on `minimal`.

    A template that passes all three fits. Any other idea starts from `minimal`, and so does an idea that names no kind of game. When the fit is unsure, recommend `minimal`.

3. **Ask one question, or none.** When the idea says whether the game is played alone or with friends, ask only which start, with the fitting template recommended and `minimal` beside it. When it says neither, ask both in one question: its answers pair each start with a way it plays, such as the template with friends or `minimal` alone. A start that plays only one way is offered only that way. Say that friends can join only a game created with a room. With no template that fits and the players known, ask nothing. A template the creator named is the start, so ask only whether friends will play, when the idea does not say and the template plays either way. "You decide" takes your recommendation.
4. **Name the folder.** Use the folder the creator named, or else the session's folder when it is empty. Otherwise use a new folder named for the game in kebab-case, such as `fox-berries`, under the session's folder, or beside it when it holds a game. Add a number when that name holds files. Ask about the folder only when the request conflicts with what is on disk, such as a folder the creator named that already holds files: `new_game` refuses it, and the files may be their work. Otherwise do not ask: name the folder in the sentence that says you create the game, and give `new_game` its absolute path. A game in a new folder is not the session's game: pass its path as `project` to each later tool, and tell the creator to start their next session there.
5. **Create it.** Write the start with `new_game`, with `room: true` for a game played with friends, or run `npx -y @spawnite/cli create <folder> --template <name>`, with `--room`. Both install the game's packages as their last step, so run no install of your own after them. When the install fails, show the creator the error and run the install the reply names in the game's folder. A template the creator names is used as named. When its room does not match the request, such as a template that always plays in a room for a game played alone, say so and ask which gives way before you create it.
6. **Play it.** After `minimal`, give the creator [the game's page](#the-creators-page) before the first step, and the same after any other template. After a template that is a whole game, such as `example`, also tell the creator in one short paragraph what it already does, then take apart only what the idea does not keep. An idea that wants a second template's mechanic starts from the nearer loop and adds the other from the engine or a kit.

`room: true` writes the game's room, which runs the world for every player, and `list_registry` names the templates that play in a room, alone, or either. `new_game` refuses `room: true` only for a template that plays alone and cannot run in a room, and the `minimal` template can run in one.

Create the project before you write anything into its folder: `new_game` refuses a folder that is not empty. `new_game` starts the project as a Git repository with one commit. When git was missing, it says so: once git is installed, run `git init` and commit what is there, so each step's commit has a repository. Nothing backs the project up until it is pushed, so offer the creator a GitHub repository for it. Before you make one, name where it goes, such as their GitHub account, whether it is private or public, and what it holds: every file the project's commits hold. Say that you will push after each session's work. Recommend a private repository, such as with `gh repo create` and its `--private` flag. When the project already has a remote, keep it as it is. A local repository is no consent to upload the project: create the repository and push only on the creator's yes.

## The creator's page

As soon as the game plays, and before you change it, start the dev command the project's `AGENTS.md` names, such as `npm run dev`, in the background so it keeps running, unless it already runs, with the PowerShell form that `AGENTS.md` gives on Windows. Give the creator the address it prints in one sentence, such as "The game runs at http://localhost:5173/: keep that tab open to watch each change land." For a room game, the command starts the room too. Do this when the creator is away too, and when they asked you to make every choice: they open the address when they come back, so give it again in the hand-back. Leave the server running until the creator asks you to stop it. Only a creator who says they do not want to watch gets no server, and you go on with the work either way. When your session cannot keep a process running, give the creator the command to run in a terminal in the game's folder instead.

Your own checks run on a headless page, `start_playtest` with `tab: false`, never on the creator's tab. Those checks start pages and rooms of their own, so they cannot tell you whether the creator's page survived a change. After each change, before you tell the creator to look, read the dev command's output since the change. An error there, or a `[room]` line that says the room failed or stopped, means the creator's page is broken too. Then fix what it names, start the dev command again if its room has not come back on its own, and tell the creator plainly that their page was down and is back. When you cannot read that output, such as for a server the creator started, say so rather than tell them the change landed on their page.

A room game's dev room seats a second tab of the same address as a player of its own, "Player 2" beside the creator's "Player", so the creator can try a round alone in two tabs. To choose the player, or in a game with `saves: false` or `play: "alone"`, where every tab joins as "Player", name the tab in its address, such as `http://localhost:5173/?name=Bea`.

## The design document

The game's design lives in `wiki/design.md` in the project. Read it first: when it exists, it says which steps are done, and you continue from the first step that is not. A change the creator asks for reopens the step it belongs to: take that step again, and ask its question only when the change leaves the answer open. When it does not exist, write it with one heading per step and fill each section as its step ends, with the creator's answer and what you built. Record under **Assumptions** every answer you chose for the creator, and under **Wiki gaps** everything you had to read from a package's type files.

## The game's wiki

The game keeps one page for each of its own parts, which the devtools' Wiki tab shows beside the part. Write each page with `write_wiki_page`, in the creator's words:

- When you make a game, write its overview: `write_wiki_page` with no kind and no name writes `wiki/index.md`. Say what the player does and how a round is won or lost.
- When you add a part, such as a scene, an item or a model, write its page by the kind and name `read_game_wiki` lists it under. Say what it does in the game. `add_behaviour` and `add_scene` leave a stub at that path: rewrite it.

`read_game_wiki` gives each page that exists as the entry's `pagePath`, and the overview as `overviewPath`. Read a page there before you rewrite it. An engine entry's `pagePath` is the engine's own page: read it, and never rewrite it.

## An existing game

A creator who asks to change a game that already plays gets an answer about that game, not a new one. Before the first question, learn what the game does, in this order:

1. Read `wiki/design.md`. When it exists, it says what each step built.
2. Read `src/items.ts`: every item the game holds, and what each does.
3. Call `start_playtest` with `tab: false` and read the tree it returns: each entity in the start scene and the behaviours on it. Call `describe_entity` on any row whose behaviour you do not know, and `read_wiki` on the page it names.
4. Call `list_wiki`, so you know what the wiki's guide pages cover before the creator asks for it.

When the design document is missing, write it from what you read: one section per step, each marked done, with what the game does in the creator's words. Then tell the creator, in one short paragraph, what the game already does, and give them [the game's page](#the-creators-page) unless they already play it on one. Only then take their ask.

An ask for something the game or the engine already has is answered, not built: say so, show it in a playtest, and ask what should change about it. A bag, loot, health, chasing and picking up are the engine's; `list_wiki` names the rest.

When a read fails, do the following before anything else:

- No `src/items.ts`: the game holds no items. The first item the creator asks for goes in a new `src/items.ts` shaped like the example's, imported by the scene that names the item.
- `start_playtest` says the folder is not a game: stop and ask the creator whether to make one, as [The project](#the-project) says. Never write game files into a folder that is not a game.
- `start_playtest` says the game mounts no `Devtools`: add the mount as the example's `src/app/app.tsx` and `src/app/devtools.tsx` have it, in development only, then start again.
- The start scene does not mount, or the tree is empty: read `read_console` and fix what it names before you build anything. A game that does not start cannot prove a step.

## A game from another tool

A creator who brings a game made in another tool, such as an OpenGame project, gets it rebuilt on the engine. Read [A game from another tool](references/another-tool.md) before the first question.

## Games like it

Before the first step begins, find out what games like the creator's idea already do, so you build on designs that work instead of inventing them. When the design document has no **Inspiration** section, search the web once for two or three games like the idea: by what the player does, by genre and by theme. Record each one under **Inspiration** with the following:

- Its name and a link.
- What the player does.
- How a round is won or lost.
- The one idea worth taking.

Take ideas and mechanics only, never another game's art, names or text. The research serves the questions and does not replace them: draw each question's options from these games where they fit, such as "like Pikmin: gather creatures before sundown".

## The steps

Take the following steps in order. Each has a reference file; read it when the step starts.

1. [What game](references/what-game.md): what the player does, and how a round is won or lost.
2. [First interactions](references/interactions.md): the thing the player does most, working.
3. [Models](references/models.md): where each model the game draws comes from.
4. [Character](references/character.md): who the player is, where they start, and where they can go.
5. [Camera](references/camera.md): what the player sees.
6. [Controls](references/controls.md): how the player moves on a keyboard, on a phone and on a gamepad.

Each step goes the same way:

1. Ask the creator the step's question, with two to four options and your recommendation first, and end your turn to wait for the answer. Recommend what the prompt already says. When it says nothing, recommend what the games under Inspiration do, or the step's default in its reference file when they do not fit. In the first question, tell the creator they can say "you decide" at any time. Once they have, skip the question: take your recommendation, record it under Assumptions, and go on.
2. Find how the platform does it: read the index of the engine's guide pages in the game's `AGENTS.md` first, and open the page it names. Then use `list_wiki`, `search_wiki` and `read_wiki`, which are `spawnite wiki list`, `search` and `read` without the MCP, or the `wiki` skill for a question. Read a package's `.d.ts` files under `node_modules/@spawnite/` only when no page answers, and record the gap.
3. Build it. Start from a kit or a scaffold tool when one fits (`list_registry` names them, with the plugins each lists in `src/game.ts` itself), then edit. In a multiplayer game, choose how each mechanic is networked first, as the table of the six ways shows (`read_wiki`, page `platform/networking`):
    - **A mechanic the player's own page shows at once,** such as a dash, declares its message and its state `predicted`, and reads its presses in a system whose entry sets `predicted: true`. Only that player's page receives a predicted trait: add `reach: Reach.Everyone` where other players see it. The mechanic keeps every timer in a predicted trait, and gates what only the room decides, such as damage, with `step.authoritative`. A system that steps a monster or a round leaves `predicted` out.
    - **A predicted system spawns nothing and plays nothing,** since the player's page runs it again on a correction: a view draws a one-off effect from a change in predicted state, as the Game page's predicted systems section explains. The engine's abilities already work this way, and `predicted: false` on `registerAbility` makes one wait for the room.
    - **A press on a thing players share,** such as a door or a ball, can show at once as a guess, as `platform/networking/predicted-mechanic#guess-on-a-shared-entity-a-ball-a-door-a-mark` shows.
    - **A correction warning or a prediction check in the console** has its cause and its fix on `platform/networking/debugging`.
4. Run the check command the game's `AGENTS.md` names, such as `npm run check`, and fix what `tsc` and Oxlint report: a finding from the engine's rules names the engine export to use. Then work in the loop the game's `AGENTS.md` gives under How to work: say what done looks like, build one small change, run it and look, fix it and shoot again from the same camera, and after three tries that get no closer, ask the creator. Each tool that writes into the game ends its reply with a `Next:` line that names the call to look with. Check the creator's page as [The creator's page](#the-creators-page) says, show the creator the screenshot that proves the step, and keep a look with `compare_shots` and `accept: true`, so `compare_shots` fails when a later step undoes it.
5. Fill the step's section in the design document, write the wiki page of each part the step added, and update the overview when the step changed what the player does. Then commit the project with a message naming the step.

## Playtesting

- In a game with no room, the world holds still between tool calls and moves only while a call steps it: `screenshot` with `until`, and `send_input` with `keys` or `walkTo`. A timed round waits however long you think, and `send_input` holds its keys for `holdSeconds` of game time.
- A room game's room runs on between calls, a timed round included, and `send_input` with `keys` steps it while the keys are down. `screenshot` with `until` refuses a room game, and so does `walkTo`. For those, run the project's cli. `spawnite play start` opens a session with a room of its own, which holds still between commands, so nothing you did on the playtest's page shows in it. `spawnite play screenshot --until` and `spawnite play walk` step it, and `spawnite play stop` ends it. From engine release 0.2.6, the `director` tool drives the same session.
- A playtest and a session that `director` or `spawnite play start` opened can run at once. Each runs a dev server and a browser, so end the one you no longer need, with `stop_playtest` or `spawnite play stop`. `compare_shots` shoots in the session where one is open, so end one you have moved first. With none open, it starts its own beside the playtest and stops it after. On a release before 0.2.6, only one runs at a time: when a start is refused, end the one that runs and start again.
- After you edit the game, keep the playtest running. The page takes the edit in place, or reloads, and the next tool call's reply says which. Either way the next tool call waits until the page shows its scene again, and the world comes back as it stood, such as the score and the scene you were testing. The world cannot come back where the edit removed that scene, changed which entities it makes as it mounts, or broke the restore. Then the page starts from its save, the console says why, and you walk back to the scene you were testing.
- Held keys walk the character in the camera's frame, not the map's, so `w` rarely walks straight at a target. To reach one, call `send_input` with `walkTo` set to its `spawnite:transform` from the dump: the character walks there round obstacles, as after a click on the ground, and the reply names where the character stands once the walk ends. In a room game, run `spawnite play walk --to "<subject>"` instead, with a selector the target alone answers, such as `[spawnite:npc.name=Mira]`. A dump key or a position read on `start_playtest`'s page can be wrong there.
- To tap or click a thing in the world, such as a bed to plant or an NPC to talk to, call `send_input` with `click` set to `{ "entity": "<subject>" }`, or run `spawnite play press MouseLeft --on "<subject>"`. The subject is the entity's dump key, a selector one entity answers, such as `[spawnite:npc.name=Mira]`, or its row's name. The table of tools on the wiki's `engine/testing/which-tool` page names the tool for any other check.
- To check a feature from a state play takes long to reach, such as coins to spend in a shop or the character beside a boss, call `set_trait` before the shot. `[spawnite:wallet]` `spawnite:wallet.coins` `50` gives the player coins, and `[spawnite:controlled]` `spawnite:transform.position` with a point from the dump places the character. `set_trait` refuses a room game: run `spawnite play set` there, with the same subject, path and value.
- To see a map without playing it, write it with `add_map` and `place_props`, then call `screenshot` with `map` and a `camera`. The camera is `{ "angle": "top", "around": "map" }` for the layout, `{ "angle": "iso", "around": "<prop>" }` for one thing, or `{ "angle": { "azimuth": 200, "elevation": 15 } }` for any side. The playtest starts itself, and the reply names the camera's eye and target. The page stays on the map afterwards; `start_playtest` goes back to the game.
- To see a moment from any camera, such as a fight in a multiplayer game or a moment the creator marked with F8, run the project's cli. `spawnite play start --replay latest --at m1` holds the marked moment, and `spawnite play start --bots 3` holds a live room with bots. Then `spawnite play pause`, `resume`, `step --seconds 1` and `seek m1-2` move its time. `spawnite play screenshot` with `--eye`, `--around`, `--orbit` or `--framing` shoots it from anywhere, and `spawnite play stop` ends it. `read_wiki` on page `engine/testing/directing` lists the rest.
- In a multiplayer game, call `join_room` after a change to who gets in, such as the room's player cap. It joins `pages` players' built pages to the game's own room, or to a room by its address, and returns each page's outcome: welcomed, refused with the room's reason, or no answer. It builds the page from the source as it stands, as `spawnite build` does; `dev: true` joins the dev server's pages instead. `roomEnv` sets the own room's environment, such as `{ "MAX_PLAYERS": "2" }`.
- Voice chat runs only on a published game: the development room runs none, and its page reads "No voice in dev", as `read_wiki` on page `engine/audio/voice#voice-in-development` says. To try voice, publish the game on the creator's yes, and open it on two devices. A first publish leaves it unlisted.
- Prove a goal with `until` during a round, on the layout the creator will play, such as `count('spawnite:pickup') === 0` once the round has started. When `walkTo` leaves the character short of the target, or finds no route to it, you may move the target onto the path the character walks to see the ending work, but move it back, record the real layout's goal as unproven, and tell the creator.
- Once the six steps are done, and before [Done](#done), polish how the game feels in at most three passes of fixes, and read [Feel](references/feel.md) before the first. Run the game's tests after each pass. Then stop, and give what still feels off to the creator in the hand-back under [Done](#done). When what the player does most breaks in two passes running, change the mechanic rather than its numbers, and ask the creator first when the change alters what the game is.

## Done

When the six steps and the feel passes are done, and again before each publish, check what a player judges first. Fix what fails, then run the game's tests again, since a fix can break a rule every round keeps.

Make the checks on a headless page beside the creator's open tab, never on it, on each device type the game plays on. `spawnite.devices` in `package.json` names those types, as the publishing page says (`read_wiki`, page `platform/publishing/who-can-play#choose-the-devices-it-plays-on`). Before the list is written, the Controls step's answer names them. For a phone or a tablet, call `start_playtest` with that `device`, such as `"Pixel 7"` or `"iPad Pro 11"`, for its size and touch controls. For a desktop, call it with `tab: false`. Without the MCP, `spawnite play start`, with `--device` for a phone or a tablet, does the same once `spawnite play stop` has ended a session you started. A session the creator started keeps running unless they agree to end it.

- **Nothing left from the template.** `read_ui` lists every text the page shows. Each one names this game, and none is the template's, such as its name, its sample rules or a counter the game does not use. The title in `index.html` names the game too.
- **The busiest moment.** Call `screenshot` with an `until` that holds at the round's busiest moment, such as the most monsters at once. Then call `read_ui`: it names each control past the edge, clipped or covered. In a room game, call `stop_playtest`, then run `spawnite play start`, with `--device` for a phone or a tablet. Shoot with `spawnite play screenshot --until`, read the controls with `spawnite play ui`, and end with `spawnite play stop`.
- **What the shot shows.** No HUD sits on the player's character, and nothing passes through it. A monster that chases faces the way it walks, and a pack stands round the player rather than on one spot: Chase's `orientToMovement` and `approachSlots` do both. Each ending's screen says how the round went, such as the score and the time, beside its button that starts again.
- **Sound the player controls.** Every sound plays through `playSound` or `<Sound>`, with music through `<Music>` or on `bus="music"`, so the Escape menu's Settings panel reaches it: Master over everything, Music and Effects apart. A sound the game plays another way, such as an `<audio>` element of its own, escapes them. `read_engine_state` lists the latest plays, each with its bus and what became of it.
- **No missing files.** `read_console` after a whole round shows no file that failed to load, and no error.
- **A quick first open.** When the loading screen holds for more than a few seconds, `spawnite play profile --load` says when each file it waited on landed. Shrink or load later the largest, such as a model only a later scene needs.

Then show the creator the following:

- A screenshot of a round.
- How the game plays.
- What you proved in the playtest, and what you did not.
- The Assumptions, so the creator can see every choice you made for them.
- How to play it: the address of the dev server's page when one runs, and the dev command the project's `AGENTS.md` names, such as `npm run dev`, which starts it in a later session. For a room game, the command starts the room too.

Then hand the game back for the creator to steer:

- Three to five numbers worth tuning, each in plain words with the file that sets it, such as how high the character jumps or how long a round lasts.
- At most five known gaps, the largest first, such as a goal the playtest did not prove or a hit that still feels soft after the feel passes.

Ask which to tune or fix first. Each change they name reopens its step.

## Progress, publishing and earnings

A creator who asks for any of these gets the platform's own, never a service you add.

Ask the creator before the first step that reaches the platform, and before each later one their answer does not cover, unless their request already names it. Such a step is signing in, creating the game on the platform, a publish, a store page upload, taking the game offline or a change of who can see it. Building the game, running its checks and shooting its store pictures stay on this computer and need no such yes.

- **Progress kept.** The engine's save keeps each player's progress between visits, alone or in a room. Read the saves page (`read_wiki`, page `engine/structure/saves`) and declare what the save keeps before you build what fills it.
- **Publishing.** Read the publishing page (`read_wiki`, page `platform/publishing`) first. When the game started from a template other than `minimal`, which the project's `AGENTS.md` and its first commit name, compare the game's name, its cover and its look with the template's before the first publish. Tell the creator plainly what has not changed yet. It is advice, and the creator decides. Before each publish, run the checks under [Done](#done) on the game as it stands. Sign in with `login`, which is `spawnite login`. A project whose `package.json` names no `spawnite.game` needs `spawnite games create <name>` once, run in its folder. A project that names one is that game: never create another for it. Then `publish_version`, which is `spawnite publish`, puts the game at its link. A first publish is unlisted.

    Publishing may need a birth date. Send the creator to **Settings → Account → Birthday** at [spawnite.com/settings](https://spawnite.com/settings) to save the whole date, or have them run `spawnite account birth-date` in their own terminal and enter it at the prompt. If they would rather give you the date, repeat it back and wait for their yes. Then run `echo YYYY-MM-DD | spawnite account birth-date` with the confirmed date on standard input, never as an argument to `spawnite`. Once the date is added, retry the command or tool as the refusal says: the same publish again, or the version already uploaded where the refusal names its number.

- **The store page.** A page with no pictures yet, or one the creator wants new pictures for, starts with a shoot. Write `store/shots.json` with the cover as its `capture`, staged in play and framed from a camera of its own, as the store listing section of the publishing page shows (`read_wiki`, page `platform/publishing/store-listing`). That section also says what a picture may be, such as made art from the game, and the rules every picture keeps. Then call `shoot_store_page`, which replaces the page's pictures with the list's. Show the creator each picture it returns, and retake the ones they want changed with `only`. A shoot writes `capture` and `previews` again from the list, so set a picture the creator already chose, or art of their own, in `spawnite.store` after the last shoot.

    `upload_store_page` then sends the page, and a request for the page ends there. The game goes on the store, with `set_visibility` at `public`, which is `spawnite visibility public`, only when the creator asks for that, and the store takes only a game with a live version and a store page.

- **Earnings.** The creator keeps most of what players spend in the game. The earning page (`read_wiki`, page `platform/earning`) says how players pay and what a game may not do, and `earnings` reads the amounts.
