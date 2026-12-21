HundredBench runs the forest edge with a hundred players spread over it, for the capacity bench at a world's limit, as [the bench of sieges](../mechanics/night.md#the-bench-of-sieges) says.

## Reached from

A rooms file for `spawnite play bench` that names `./src/scenes/HundredBench.tsx`, and a page's `?scene=hundred-bench`.

## What is in it

- The forest edge as the game's own scene draws it, on its own cycle clock rather than the wall's, so an hour a room or a test sets stays where it was set.
- Each room holds its phase with the room's `ROOM_HOLD_HOUR`: 8.4643 mid-day, 16.8214 with the dusk half poured, and 17.5714 half a minute into the night, inside the bell's window.
- The game's siege bench where `BENCH_SIEGES` names a count: by night it rings that many lanterns the bench's builder bots planted at their spread homes, each at level 11, never the spawn's fixture. With `BENCH_HOMES=1` it plants the homes its players lack on a grid of its own, as [the bench of sieges](../mechanics/night.md#the-bench-of-sieges) says.
- The Deep's ceilings where `DEEP_CEILINGS` names them, four counts for Deep 1 through Deep 4 such as `20,27,25,15`, or `none` for one camp per cell round every player. The faster refill where `DEEP_FASTER_REFILL=1`, and a taken camp's wait in seconds where `DEEP_TAKEN_WAIT` names it, 0 for none, as [the Deep's ceilings](../mechanics/deep.md#the-ceilings) say. A page reads `?deepCeilings=`, `?deepFasterRefill=1` and `?deepTakenWait=`.
- The bench's hunters where `BENCH_HUNTERS` names a share of the bots, above 0 and up to 1, such as `0.25` for every fourth. A hunter goes after the nearest Deep shade within 75 m that no other character stands nearer. With none in sight, it walks to a point in Deep 1 through Deep 3 at least 90 m off, a new one each time it arrives or after 90 s. So it clears a camp and walks on past the refill's 80 m clearance, as a player who hunts the Deep does. A room's spread walks each bot to a home of its own instead, so a room with hunters names no spread: its hunters start at the spawn, and its other bots walk to the spawn's lantern.
- The hunters' parties where `BENCH_PARTY` names a size, a whole number from 1, such as `3`, in a room that names `BENCH_HUNTERS`. The hunters form parties in turn: at a quarter, bots 4, 8 and 12 hunt together. A party's lead, its member with the lowest number in the room, walks as a hunter alone does, and passes a shade another party stands nearer. Each other member walks to its own place 3 m off the lead's feet, a member far behind too. A member sees only the characters within the room's 60 m interest reach. A member that loses sight of its lead walks to where it last saw the lead, and the lead walks back to where it last saw the member. Each keeps to that place for at most 90 s, then hunts alone until the party comes into view again. Within 15 m of the lead, a member goes after the shades of the lead's camp, so the party clears it together.
- A player the hunters follow where `BENCH_FOLLOW` names one, in a room that names `BENCH_HUNTERS` and no `BENCH_PARTY`. Every hunter is then a member of the player's party, with the player's character as its lead, so one person playing alone has a companion. The name matches whatever its case and spacing, and `1` follows the first player no room bot plays. Only the bots process reads it, so a running room takes a hunter with no restart. Set `ROOM_URL` to the address of your room, whose port the dev server prints on its `[room]` line, such as 8787:

    ```sh
    ROOM_URL=ws://localhost:8787 ROOM_GAME=./src/scenes/Valley.tsx BOT_COUNT=1 BOT_SECONDS=7200 BENCH_HUNTERS=1 BENCH_FOLLOW=1 nohup node node_modules/@spawnite/room/dist/bots.js > /tmp/hunter.log 2>&1 & echo $! > /tmp/hunter.pid
    ```

    Run it from the game's folder, and stop it with `kill "$(cat /tmp/hunter.pid)"`. `Valley.tsx` exports the bench's bot, which the forest edge's own scene does not. The hunter joins at the spawn and finds the player within the 60 m interest reach. Until then, and 90 s after it loses sight of the player, it hunts alone.

- The timeline every row prints: the sieges, their creatures, the watchers, the deepest wave, every shade in the world, and the Deep's shades. In each of Deep 1 through Deep 3 it also prints the Deep's standing camps, its shades and its emptied camps, as `deepCamps1`, `deepShades1` and `deepEmptied1` to the third's. `deepCrowd` is the mean count of players within 80 m of each emptied camp at its last kill, the crowd the faster refill's wait reads. `partyApart` is the party members standing more than 60 m from their lead, so a party row shows whether its parties held together.
- The camps a player met, found and cleared of their last shade, as `deepMet1`, `deepFound1` and `deepCleared1` to the third's, which the bench reads by their rise, as [a counter's line](https://wiki.spawnite.com/engine/testing/capacity/) says. A player meets a standing camp once its middle comes within the Deep's 60 m wake distance, once a player until the camp stops standing. Found counts the same, but a camp that went and stood again while the player stayed within reach is not found again, as when the ceiling takes a camp to make room: found is met less its turnover.
- What players meet of the Deep, the guard of a change to the ceilings, read each step:
    - `deepCoverage`: the mean over players of the standing camps whose middle lies within 60 m.
    - `deepBare`: the share of players with none within 60 m.
    - `deepChasing`: the Deep's shades chasing a player.
    - `deepHunted`: the share of players at least one of them chases.
    - `deepStood1` to `deepStood3`: the camps that started standing, a counter whose rise is each depth's turnover.
- Met rises nearly one for one with the camps that stood, since a camp the ceiling took and stood again is met anew. Found does not count a camp again for a player who stayed within reach, but does for one who left and came back. So a change to the ceilings reads the coverage and the chases, not met or found.
