ForestEdgeStand is the forest edge by day with every character spawning at the stand, (20, 60) on the slope, facing 129 degrees into the stand. It is the place the performance rounds' stand walk reads, under the running day. The hiding check's day stand reads [the same stand under a held noon](forest-edge-stand-noon.md).

## Reached from

`spawnite play start --scene forest-edge-stand --query gameMap=forest-edge`, or the scenario `stand-walk` in `test/scenarios/forestEdge.ts`. A session runs the game's room on the scene's file. A room places its players where its scene spawns them, so a scenario on Last Light names this scene rather than a position. The query names the forest edge's map, as [the valley's page](valley.md#reached-from) says.

## What is in it

- [The forest edge](forest-edge.md), whole, with its spawn moved to the stand.
- Its clock opens at the noon look's hour whatever the wall clock or `SCENE_TIME` says, and runs on from there.
