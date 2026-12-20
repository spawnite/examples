import { defineGame } from "@spawnite/engine/core";
import { game as courtGame } from "../game";
import { courtsBench, courtsBenchBot } from "../practice/bench";
import { Court } from "./Court";

//  A room, `spawnite simulate` and `spawnite play bench` load this file
//  alone, so it exports the game it runs: the court's, with the bench's
//  rule that opens Practice and sets the drills' own courts by
//  `BENCH_COURTS`. `bench/courts.json` runs it.

export { products } from "../products";
export const bot = courtsBenchBot;
export const game = defineGame({
    name: courtGame.name,
    start: courtGame.start,
    room: courtGame.room,
    plugins: [...courtGame.plugins, courtsBench()],
});

/** The court, as the game's own scene draws it. */
export function CourtBench() {
    return <Court />;
}
