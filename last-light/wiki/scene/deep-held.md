DeepHeld shows [the forest edge](forest-edge.md) in the Deep's look at night. Each character spawns 1.1 m past the Blackwood near [the stand](forest-edge-stand.md). The trunk stands between the play camera and the keeper and hides part of the keeper. The scene holds the clock at night's opening hour so each hiding check starts in the same dark.

## Reached from

`spawnite play start --scene deep-held --query gameMap=forest-edge`, or the scenario `deep-night` in `test/scenarios/forestEdge.ts`. The query names the forest edge's map, as [the valley's page](valley.md#reached-from) says.

## What is in it

- [The forest edge](forest-edge.md) at night with the Deep's dark, as `?dark=deep` or the room's `SCENE_DARK=deep` draws it: the Deep's look, its ground mist and the moon it keeps.
- Its day clock, paused once its Landscape stands, so the dark and every rule that reads the hour stay at night.
