---
name: model-builder
description: Bake light for a still scene or make a 3D model for a game in Blender, such as a character, a creature, a prop or a building, as a script the game keeps. Use it when someone asks to make or change a model, such as "make a knight model", in a project that new_game wrote, or when a game needs a model the asset library does not have.
argument-hint: <the model>
---

You make the model the creator asked for: $ARGUMENTS

When the creator gives a picture of the model, such as a concept or a photo, and asks for that thing, and their Hugging Face account can run it, you may make it with `make_model_from_image` instead. The game-builder skill's models reference says which accounts are expected to.

The picture then leaves this computer, so first tell the creator where it goes: Microsoft's TRELLIS.2 demo on Hugging Face, on their own account through its `HF_TOKEN`, where each run uses one GPU task of the account's daily allowance. Say how many runs you will make, a run again after a failure included, and run no more than they agree to. Offer this skill's route beside it, which builds the model in Blender on this computer. After the tool, look at the picture it returns and at the model in the game, as [See it in the game](#see-it-in-the-game) says. When their account cannot run it, or the creator says no, stay here, or offer the other model sources that reference lists.

Stay here for a model the picture does not show, or one that needs clips. To polish a model from a picture, such as turning it upright, write a `models/<name>.py` that imports its `public/assets/<name>.glb` with `bpy.ops.import_scene.gltf`, as the Models page's "Polish it in Blender" shows, and run `make_model`.

## Bake light for a still scene

For soft shade under roofs and colour bouncing off walls, bake the whole place on this computer. Keep moving models separate. Use only trusted files. Blender 5.2.x needs a Cycles GPU. Set `BLENDER_PATH` if the tool cannot find it.

1. Save `models/market.blend` in metres with packed dependencies and one render layer. Give each face a material. Keep textures on one UV set. Convert curves and text to meshes. Put objects that only cast shade in `Context`. Linked meshes become sets of copies.
2. Call `director` with `action` set to `start`. Open the intended scene and hour with one visible sun and one sky. The sun stays live. Other Blender lamps contribute to the texture, so avoid lighting the scene twice.
3. Call `bake_light` with `{"name":"market","at":[-12,0,-8],"live":["flame"],"samples":64}`. Use the actual scene origin and omit `live` unless a material should keep its live light. For a final bake omit `samples`. Use `wait: false` and `read_run` for a long job.
4. Keep edits outside `models/bakes/market/`. The next bake replaces its files. Copy the GLBs and PNGs unchanged to `public/assets/` or the configured model folder. Copy all the `.baked.ts` files together beside the scene. Run `spawnite model bake` to refresh the manifest.
5. Place each model using its module's comment. Keep `seat="origin"` on sets. A scene with only sets has an index in `market.baked.ts`. A fully live model needs no light texture. Check obsolete paths before removing old copies and imports.
6. Check the game from several angles. Bake again after changing a model, its placement or the light. Commit the placed files so the game builds and runs without Blender.

## Make one model

A model made here is two files in the game. `models/<name>.py` is a Python script that builds the model with Blender's `bpy`, and `public/assets/<name>.glb` is the model file. You write the script, and `make_model` runs it in the creator's Blender with no window, exports the file and renders a still. The script is a Blender model's one source, so never write its GLB another way.

The name is lowercase words joined by dashes, such as `fire-imp`. It names the script, the file and the model the game places.

## The loop

1. Read the Models page with `read_wiki`, page `learn/models`: the contract every model meets.
2. Write `models/<name>.py`. Before the first script, read [references/finished.md](references/finished.md). For a model that moves, read [references/rig.md](references/rig.md) too.
3. Call `make_model` with the name. When the script throws, the reply is Blender's traceback, which names the script's line: fix it and call again.
4. Look at the still it returns, then at the model in the game, as below. Check the reply's triangles and clips against the contract.
5. Change the script and go back to step 3 until the model looks finished from every side the game shows.

When it is done, show the creator the still and the game screenshot, and say what the model has: its height, its triangles and its clips.

## The script

- Blender starts from an empty scene, and `make_model` exports the whole scene. Build the model and nothing else: no camera, no light, no floor.
- Blender is Z up. Face the model toward −Y, Blender's Front view, and stand it on the origin, in the middle of its footprint.
- End the script with the model built. Do not export, and do not call `sys.exit` or `quit_blender`: that ends Blender before `make_model` exports, and the reply says so.
- A run stops after 5 minutes.
- Build a model a player walks into, such as a house, hollow, with its door open: the bake then keeps its mesh, so a walker goes in, where a closed one bakes to a solid block. The bake prints the collision it chose for each model, and `models.collision` in `package.json` changes it in one line, as [the collider shapes page](https://wiki.spawnite.com/engine/physics/colliders/#a-placed-models-collider) says.
- Write for Blender 5, whose Python differs from most examples online. A new material has its node tree already, so leave `use_nodes` alone. An action keeps its F-curves in layers, so `action.fcurves` fails: [references/rig.md](references/rig.md) says how to reach them.

## See it in the game

Look at the model on a map of its own, so the game's own levels stay as they are. Take the following steps:

1. Write a map named `showroom` with `add_map`, once. When its reply gives lines to paste, paste them where it says.
2. Stand the model on it with `place_props`: `{ "<name>": { "model": "assets/<name>.glb", "position": [0, 0] } }`. A model named by its file needs no registration.
3. Call `screenshot` with the map `showroom` and the camera `{ "angle": "iso", "around": [min, max] }`, then the angles `front` and `back`. `min` and `max` are the model's `bounds.min` and `bounds.max` in `src/models.json`. Frame the box rather than the prop's name, which frames a 4 m box whatever the model's size.

The still shows the shape and each material's base colour, and no roughness, metal or glow. The game shows what the player sees: the engine's light, roughness and glow, and the model's size.

A map's props play none of a model's clips, so the showroom stands the model in its rest pose. In the game, an entity loops one clip by its name: `<Entity model="assets/<name>.glb" animation="walk" />`. Tell the creator which clips the file has, and that the game plays each one by that name.

## Watch it in Blender

Build in the creator's open Blender only when they ask to watch the model take shape there. Their request to make a model is not that ask. Then build it there too, with the `blender` server of the `blender-live` plugin. [Blender](https://wiki.spawnite.com/learn/blender/#watch-a-model-being-built) on the wiki says how the creator sets it up. The server runs your code in the creator's Blender with no guard, so touch nothing of theirs: while you build, when the creator says no, when a step fails, and when you finish. Delete nothing in their Blender, not even an object or a scene whose name matches one of yours. The model's script makes its own objects and materials in your scene, and removes or changes none it did not make.

1. Check the server. Call its `get_blendfile_summary_path_info` tool, and use that server's tools for every step below. Find the server by that tool rather than by its name: another Blender server can also be named `blender`, and it has an `execute_blender_code` of its own. When no such tool is listed, tell the creator to set up live mode from the wiki page, and build with no window as usual. When the call fails with `Cannot connect to Blender`, ask the creator to open Blender, with the MCP add-on's Auto Start ticked.
2. Keep the creator's work. The same call returns `filepath` and `is_dirty`. When `is_dirty` is true, the creator has unsaved work: ask them to save it from Blender's File menu, and build nothing until they answer. Then call the tool again and build only once `is_dirty` is false, or once the creator says to go on without saving. A file with no `filepath` has never been saved, so ask the creator to save it from Blender's File menu the same way.
3. Build in a new scene of your own each time. After each `make_model` that succeeds, run the script with the server's `execute_blender_code`, giving the script's absolute path:

    ```python
    import bpy

    base = "<name> (model-builder)"
    name, number = base, 1
    while name in bpy.data.scenes:
        number += 1
        name = f"{base} {number}"
    scene = bpy.data.scenes.new(name)
    window = bpy.context.window_manager.windows[0]
    window.scene = scene
    with bpy.context.temp_override(window=window, scene=scene, view_layer=scene.view_layers[0]):
        exec(open("<absolute path of models/<name>.py>").read(), {})
    result = {"scene": scene.name, "objects": sorted(obj.name for obj in scene.objects)}
    ```

    This makes a scene under a name no scene holds yet, and shows it in the creator's window. It removes nothing, so a scene of theirs that shares the name stays as it is. The override gives the script that window, without which operators such as `bpy.ops.object.mode_set` fail with `Context missing active object`. When the script fails, tell the creator, and leave the new scene as it is: delete nothing to clean up.

The game's file still comes from `make_model`, and the loop still checks its still and the game. When the model is done, tell the creator the name of each scene you made, that the scene menu at the top of Blender's window switches back to their own, and that the scenes are theirs to keep or delete.
