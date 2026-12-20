import { ForestEdge } from "./ForestEdge";
import { SceneTime } from "./sceneTime";

//  A room and `spawnite play bench` load this file alone, so it exports the
//  game's plugins, whose siege bench `BENCH_SIEGES` turns on: it rings the
//  bells of the lanterns the bench's builder bots planted at their spread
//  homes, and with `BENCH_HOMES=1` plants the homes they lack. Each room
//  holds its phase with ROOM_HOLD_HOUR.
export { game } from "../game";
export { bot, timeline } from "../night/bench";

/** The forest edge on its own cycle clock, not the wall's, so an hour set
 *  on it stays, for the capacity bench's hundred: the bots plant a lantern each at their
 *  spread homes, and by night the bench rings `BENCH_SIEGES` of them. */
export function HundredBench() {
    return <ForestEdge time={SceneTime.Night} spawn={readBenchSpawn()} />;
}

/** The environment a room gives: none on a page. */
const env: Record<string, string | undefined> =
    typeof process === "undefined" ? {} : process.env;

/** Where `BENCH_SPAWN`, `x,y,z`, stands every player's character as it
 *  spawns, such as a bot's home, whose lantern the bench rings first, so a
 *  page that joins later stands at a siege's post; the forest edge's own
 *  spawn without it. */
export function readBenchSpawn() {
    const text = env.BENCH_SPAWN;
    if (text === undefined) return undefined;
    //  Number("") is 0, so an empty field is refused before it converts.
    const fields = text.split(",").map((field) => field.trim());
    const position = fields.map(Number);
    if (
        fields.length !== 3 ||
        fields.some((field) => field === "") ||
        !position.every(Number.isFinite)
    )
        throw new Error(
            `hundred-bench: BENCH_SPAWN=${text} is no point: give x,y,z, such as -137.3,16.9,-123.9.`,
        );
    return {
        position: position as [number, number, number],
        facing: (200 * Math.PI) / 180,
    };
}
