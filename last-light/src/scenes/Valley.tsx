import { NavMeshAround } from "@spawnite/engine";
import { readBenchSpawn } from "./HundredBench";
import { valleySpawn } from "../lantern/valley";
import { ForestEdge } from "./ForestEdge";

//  A room and `spawnite play bench` load this file alone, so it exports the
//  game's plugins and the capacity bench's bots, as HundredBench does.
export { game } from "../game";
export { bot, timeline } from "../night/bench";

/** Last Light's forest on the 2.4 km valley at the design's own distances.
 *  The forest edge's scene runs on the valley map, with the
 *  navmesh built round its characters and chasers, rather than the whole
 *  2.4 km baked before the first step. The
 *  game's start, so the rules read the valley's line, bands and roads
 *  with nothing named. `BENCH_SPAWN` stands every character at a point,
 *  as on the hundred's bench. */
export function Valley() {
    return (
        <ForestEdge
            map="valley"
            navMesh={{
                around: NavMeshAround.Invokers,
                buildOnClient: false,
            }}
            spawn={readBenchSpawn() ?? valleySpawn}
        />
    );
}
