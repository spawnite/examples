---
name: sprite-builder
description: Turn one picture of a character into an animated sprite sheet for a 2D game with sprite-gen, on the creator's own Codex login, and declare it in the game. Use it when someone asks for a character's sprite, its idle or attack frames, or a sheet from a picture, in a project that new_game wrote.
argument-hint: <the character and its picture>
---

You make the sprite sheet the creator asked for: $ARGUMENTS

[sprite-gen](https://github.com/aldegad/sprite-gen) turns one picture of a character into a sheet. Codex's image generator draws each state, such as `idle` or `attack`, as one row of poses, and sprite-gen's own code cuts the rows into frames and composes the sheet. The drawing runs on the creator's own Codex login and uses their ChatGPT plan's image generation.

The name is lowercase words joined by dashes, such as `fire-imp`. It names the run, the sheet's files and the sheet the game declares.

## Before you install or draw

First look at the creator's picture, as step 1 of [Run sprite-gen](#run-sprite-gen) says. Then, before step 3 below, tell the creator what the route does and wait for their yes, unless their request already covers it:

- **What it installs.** sprite-gen at one pinned commit, in a virtualenv in their home folder, `~/.spawnite/sprite-gen/4.3.0`, outside every game. It stays there after the sheet is done.
- **Where the picture goes.** Codex sends the picture and each state's request to OpenAI's image generation, on the creator's own Codex login.
- **What it uses.** Each state is one image, drawn on their ChatGPT plan's image allowance. A redraw with `--force`, or a `gen-set` run again after a failure, is one more image. Name how many images you will draw, redraws included, and draw no more than they agree to.

When the creator says no, install nothing and draw nothing. Offer art they already have, a sheet from the asset library, as `engine/graphics/sprites#start-from-the-library` says, or a sheet painted in code, as `engine/graphics/sprites#paint-a-sheet-in-code` says.

## Check and install

1. Find a Python of 3.12 or later: try `python3.14`, `python3.13`, `python3.12` and `python3` with `--version`, and take the first that answers 3.12 or later. On Windows, `py --list` lists the installed versions: take the newest of 3.12 or later, as `py -3.13`. sprite-gen 4.3.0 needs 3.12, though its package says 3.11. When none does, ask the creator to install Python 3.12 or later from [python.org](https://www.python.org/downloads/), and stop.
2. Check the login with `codex login status`. Only `Logged in using ChatGPT` draws on the creator's plan. Anything else, such as `Logged in using an API key`, would bill that key for every image, so stop: the creator runs `codex login` themselves, with the ChatGPT account whose plan should draw.
3. Install sprite-gen once per machine, into a virtualenv outside every game. Always this commit, the one sprite-gen's tag `v4.3.0` names, never a branch or a tag, which can move. `PYTHON` is the interpreter step 1 found, such as `python3.12`:

    ```sh
    SPRITE_GEN="$HOME/.spawnite/sprite-gen/4.3.0"
    test -x "$SPRITE_GEN/bin/sprite-gen" || {
        "$PYTHON" -m venv "$SPRITE_GEN" &&
        "$SPRITE_GEN/bin/pip" install "sprite-gen @ git+https://github.com/aldegad/sprite-gen@6d8c987c635fd9491019b329576a3a0153b7607a"
    }
    "$SPRITE_GEN/bin/sprite-gen" --help
    ```

    On Windows, make the virtualenv with the launcher and the version step 1 found, such as `py -3.13 -m venv "$SPRITE_GEN"`, in place of `"$PYTHON" -m venv`. Its programs are in `Scripts\` rather than `bin/`, so the commands below take `Scripts\pip.exe` and `Scripts\sprite-gen.exe`.

## Run sprite-gen

Each command below prints JSON, with `"ok": true` when it worked. When one prints `"ok": false`, read its errors, fix what they name and run it again. A `gen-set` run again draws again, so it counts against the images the creator agreed to. A run lives in `.spawnite/sprite-gen/<name>/`, which a game's `.gitignore` already leaves out.

1. Take the creator's picture: one character, whole and uncropped, standing in the pose and style the sheet should keep. A picture that does not fit makes every row wrong, so ask for another rather than running on it.
2. Prepare the run. A state's name becomes its clip's name and sprite-gen's file names, so it takes lowercase letters, digits and dashes alone, such as `cast` or `spin-attack`. A character the player moves takes `idle`, `walk`, `run`, `jump` and `fall` for its movement, which the engine plays by those names, and a name of the creator's own, such as `cast`, for each act. sprite-gen's simple states are `idle`, which loops, and `attack`, `jump` and `wave`, which play once. Four frames each is the stable count. Walking and running are experimental in sprite-gen, so say so when the creator asks for them.

    ```sh
    "$SPRITE_GEN/bin/sprite-gen" prepare --out-dir "$PWD/.spawnite/sprite-gen/<name>" \
        --character-id <name> --base-image /absolute/path/to/picture.png \
        --request-json '{"states": {"idle": {"frames": 4, "fps": 4, "loop": true, "action": "subtle breathing"}, "attack": {"frames": 4, "fps": 8, "loop": false, "action": "windup, strike, recovery, no detached effects"}}}'
    ```

    The cell is 256 pixels unless `--cell-size` says otherwise. For pixel art, add `--fit-pixel-unfake` and a cell near the art's own size, such as `--cell-size 64`.

3. Draw the rows, naming the provider so a run never falls back to a paid API: `"$SPRITE_GEN/bin/sprite-gen" gen-set --run-dir <run> --provider codex`. It makes one image per state, and each takes about a minute.
4. Cut the frames: `"$SPRITE_GEN/bin/sprite-gen" extract --run-dir <run>`.
5. Compose the sheet: `"$SPRITE_GEN/bin/sprite-gen" compose-atlas --run-dir <run>`. Open `<run>/sprite-sheet-alpha.png` and look at every frame. A pose that lost the character's face, colours, proportions or size beside the other rows is a row to draw again: run `gen-set` with `--states <state> --force`, then steps 4 and 5.
6. Export the JSON: `"$SPRITE_GEN/bin/sprite-gen" export-aseprite --run-dir <run>`.

## Bring it into the game

1. Copy `<run>/sprite-sheet-alpha.png` to `src/sprites/<name>.png`, and `<run>/exports/aseprite.json` to `src/sprites/<name>.json`.
2. Read the section with `read_wiki`, page `engine/graphics/sprites#make-a-sheet-from-one-picture`, and declare the sheet in `src/sprites/index.ts` as its sample does. Each state the request gave `"loop": false` takes `loop: ClipLoopMode.Once` in `clips`, since the JSON's tags keep no loop. Set `pixelsPerMetre` as that section says, and `filter: TextureFilter.Linear` unless the art is pixel art.
3. Draw it. A character the player moves takes `CharacterSprite` as its view, as the page's section `engine/graphics/sprites#draw-a-character-as-a-sprite` says, and plays each act with `playClip`. Anything else draws as `<Sprite sheet={...} clip="idle" />` on its entity. Then `screenshot` it in the game.

When it is done, show the creator the sheet and the screenshot, and name each clip with its frame count and whether it loops.
