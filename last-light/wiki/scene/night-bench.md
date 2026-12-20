NightBench runs a world's whole night at once for a capacity bench, as [the bench of sieges](../mechanics/night.md#the-bench-of-sieges) says.

## Reached from

`SCENE_GAME_MAP=forest-edge spawnite simulate --scene night-bench`, or a room that names it, as [the valley's page](valley.md#reached-from) says.

## What is in it

- The map `forest-edge` and its forest, opening at dusk, or at the night's start where `NIGHT_START=night` asks.
- `NIGHT_SIEGES` fixture lanterns 60 m apart, every bell rung as the window opens and every flame held. As its bell rings, a lantern whose grid point no route joins to the Pine moves to the nearest floor within 24 m that one does.
- A bot for each player, which walks to a lantern and fires the gun `BENCH_GUN` names, the revolver where it names none.
