import {
    createQuery,
    findCharacter,
    readEach,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readTickIndex,
    readUnixSeconds,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { arrival, departure } from "../night/arrival";
import { GroupTrait } from "../group/group";
import { foundGroup } from "../group/membership";
import { LanternTrait, readLightRadius } from "../lantern/lantern";
import { readCalledNight } from "../lantern/rise";
import {
    fitsHomeNight,
    hasBellWaits,
    readHeldPlaces,
} from "../night/admission";
import { readNightKnobs } from "../night/knobs";
import type { NightKnobs } from "../night/table";
import { spawnLantern } from "../lantern/lanterns.plugin";
import { readGroundHeight } from "../night/ground";
import { ringBell } from "../night/lanterns";
import { isBenchRingHeld } from "../night/pineHold";
import {
    endSiege,
    isRunning,
    offerClockBells,
    SiegeStage,
} from "../night/siege";
import { readSceneSetting } from "../scenes/sceneTime";
import {
    listBenchHomePieces,
    mostBenchPieces,
    standBenchPiece,
} from "./benchBuilt";
import { HomeFadeTrait, HomeGoneTrait } from "./traits";

//  A measuring setting: one home's night, from its bell until its pieces
//  stand again. It plants one home for the first player with a character
//  that the night bench leaves free,
//  at `BENCH_SWEEP_AT`, stands its pieces round the lantern,
//  linked to it, rings its bell once they settle, and ends the night held
//  a set time after the bell.
//  The room's log marks the four moments by step: the bell, the last piece
//  gone, the night's end and the last piece standing.

/** The sweep bench's settings. */
export interface SweepBench {
    /** Pieces in the home, from 0. */
    pieces: number;
    /** Seconds the home stands before the bench may ring its bell. */
    settleSeconds: number;
    /** Seconds from the bell to the night's end. */
    nightSeconds: number;
    /** Where the home stands, x and z in metres: by default a bench home
     *  place 34 m west of the valley's spawn, inside a page's interest. */
    at: [number, number];
}

/** Blocks across a sweep home at most: 24 m, inside a lantern's land, so
 *  a large home rises rather than spreads past the sweep's reach. */
const widestBlocks = 6;

/** The room's `BENCH_SWEEP`, such as `300`, with `BENCH_SWEEP_SETTLE` and
 *  `BENCH_SWEEP_NIGHT` in seconds. */
export function readSweepBench(): SweepBench | undefined {
    const setting = readSceneSetting("benchSweep", "BENCH_SWEEP");
    if (!setting) return undefined;
    const pieces = Number(setting.value);
    if (!Number.isInteger(pieces) || pieces < 0 || pieces > mostBenchPieces)
        throw new Error(
            `${setting.name} stands one home of that many pieces, from 0 to ${mostBenchPieces}, such as 300, not ${setting.value}.`,
        );
    return {
        pieces,
        settleSeconds: readSeconds(
            "benchSweepSettle",
            "BENCH_SWEEP_SETTLE",
            20,
        ),
        nightSeconds: readSeconds("benchSweepNight", "BENCH_SWEEP_NIGHT", 30),
        at: readPlace(),
    };
}

function readPlace(): [number, number] {
    const setting = readSceneSetting("benchSweepAt", "BENCH_SWEEP_AT");
    if (!setting) return [-22, 90];
    const [x, z] = setting.value.split(",").map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(z))
        throw new Error(
            `${setting.name} names the home's place as x,z in metres, such as -22,90, not ${setting.value}.`,
        );
    return [x, z];
}

function readSeconds(query: string, env: string, fallback: number) {
    const setting = readSceneSetting(query, env);
    if (!setting) return fallback;
    const seconds = Number(setting.value);
    if (!Number.isFinite(seconds) || !(seconds > 0))
        throw new Error(
            `${setting.name} is a number of seconds above 0, not ${setting.value}.`,
        );
    return seconds;
}

/** One world's sweep run. */
interface SweepRun {
    lantern: Entity | null;
    isRung: boolean;
    isWaitTold: boolean;
    pieces: Entity[];
    stoodAtSeconds: number;
    siege: Entity | null;
    bellSeconds: number;
    /** When the edge reaches its rim, and when it is back in. */
    outDoneSeconds: number;
    backDoneSeconds: number;
    bellStep: number;
    goneStep: number;
    endStep: number;
    backStep: number;
}

const runs = new WeakMap<World, SweepRun>();

//  Each step's systems' wall milliseconds, from the first input system the
//  bench runs to its last physics one, by step, kept from the planting on.
const stepTimes = new WeakMap<
    World,
    { startedAt: number; times: Map<number, number> }
>();

/** The wall clock, which a measuring setting reads to time the steps. */
function readWallMilliseconds() {
    // eslint-disable-next-line engine/wall-clock -- the bench's timer, outside the game's rules
    return performance.now();
}

/** Notes the start of a step's systems. */
export function startSweepStep(step: AuthoritativeStep) {
    let held = stepTimes.get(step.world);
    if (!held)
        stepTimes.set(step.world, (held = { startedAt: 0, times: new Map() }));
    held.startedAt = readWallMilliseconds();
}

/** Notes the end of a step's systems, once the sweep home stands. */
export function endSweepStep(step: AuthoritativeStep) {
    const held = stepTimes.get(step.world);
    const run = runs.get(step.world);
    if (!held || !run?.lantern || run.backStep >= 0) return;
    held.times.set(
        readTickIndex(step.tick),
        readWallMilliseconds() - held.startedAt,
    );
}

/** The longest, p99 and mean of the noted steps from `from` to `to`. */
function readStepWindow(world: World, from: number, to: number) {
    const times: number[] = [];
    for (const [at, ms] of stepTimes.get(world)?.times ?? [])
        if (at >= from && at <= to) times.push(ms);
    times.sort((left, right) => left - right);
    if (times.length === 0) return "no steps";
    const p99 =
        times[
            Math.min(times.length - 1, Math.round(0.99 * (times.length - 1)))
        ];
    const mean = times.reduce((sum, ms) => sum + ms, 0) / times.length;
    return `${times.length} steps, longest ${times[times.length - 1].toFixed(2)} ms, p99 ${p99.toFixed(2)}, mean ${mean.toFixed(2)}`;
}
const fades = createQuery(HomeFadeTrait);

/** Rings the sweep home's bell on `night` `settleSeconds` after `from`,
 *  the Unix seconds its pieces stood where left out: the night bench calls
 *  it while the bell's window is open, alone or beside its sieges. As a
 *  player's bell does, it waits while another bell waits, while the Pine's
 *  fight holds the bells, or while its night would not fit under the
 *  room's bound. Answers whether the Pine's fight held a bell that was due,
 *  for the load line's count. */
export function ringSweepHome(
    step: AuthoritativeStep,
    sweep: SweepBench,
    night: number,
    from?: number,
): boolean {
    const run = runs.get(step.world);
    if (
        !run?.lantern ||
        run.isRung ||
        readUnixSeconds(step) - (from ?? run.stoodAtSeconds) <
            sweep.settleSeconds
    )
        return false;
    const world = step.world;
    //  The Pine's fight holds it as it holds a player's bell, unless the
    //  bench rings inside the fight.
    if (isBenchRingHeld(world)) return true;
    if (hasBellWaits(world)) {
        tellWait(step, run);
        return false;
    }
    //  The rising night, the larger of the two the clock may call, so the
    //  bench never rings one a player's start would hold.
    const group = run.lantern.get(LanternTrait)?.group?.get(GroupTrait);
    const level = group ? readCalledNight(group, null).level : 1;
    //  The clock weighs the offer after the step's orders, on the list it
    //  will seat and the places held then, as a player's start is weighed.
    offerClockBells(world, {
        offers: new Map([
            [
                run.lantern,
                {
                    radius: readLightRadius(group?.level ?? 1),
                    ring: (ringing, { lantern, night: called }) => {
                        ringBell(ringing, lantern.entity, called);
                        run.isRung = true;
                        mark(
                            run,
                            "rung",
                            readTickIndex(ringing.tick),
                            readUnixSeconds(ringing),
                            `night ${called}`,
                        );
                    },
                },
            ],
        ]),
        allowPartial: true,
        fits: (lists) => {
            const isAdmitted = isSweepOfferAdmitted(
                lists.map((list) => list.length),
                {
                    level,
                    heldPlaces: readHeldPlaces(world),
                    isQueued: hasBellWaits(world),
                },
                readNightKnobs(world),
            );
            if (!isAdmitted) tellWait(step, run);
            return isAdmitted;
        },
    });
    return false;
}

/** Whether the clock may start the sweep's night, given the sizes of the
 *  lists it would seat this pass: only the sweep's own list, since another
 *  night starting beside it would hold places this check does not weigh;
 *  no bell queued ahead of it; and its night of `level` with the list's
 *  defenders under the room's bound beside the places held. */
export function isSweepOfferAdmitted(
    lists: readonly number[],
    night: { level: number; heldPlaces: number; isQueued: boolean },
    knobs: Pick<NightKnobs, "aliveBound" | "soloAlive" | "isAliveCut">,
) {
    const [defenders] = lists;
    return (
        lists.length === 1 &&
        !night.isQueued &&
        fitsHomeNight(
            { level: night.level, defenders, heldPlaces: night.heldPlaces },
            knobs,
        )
    );
}

/** Logs once that the sweep's bell waits for room. */
function tellWait(step: AuthoritativeStep, run: SweepRun) {
    if (run.isWaitTold) return;
    run.isWaitTold = true;
    mark(
        run,
        "waits",
        readTickIndex(step.tick),
        readUnixSeconds(step),
        "for room under the bound, as a player's bell would",
    );
}

/** The sweep home's lantern in `world`, which no siege of the bench
 *  rings; null before it stands. */
export function readSweepLantern(world: World): Entity | null {
    return runs.get(world)?.lantern ?? null;
}

/** Where `world`'s sweep stands, for the bench's load line: its last
 *  moment and its pieces gone. */
export function readSweepState(world: World): string {
    const run = runs.get(world);
    if (!run?.lantern) return "not stood";
    const moment =
        run.backStep >= 0
            ? "back"
            : run.endStep >= 0
              ? "ending"
              : run.goneStep >= 0
                ? "gone"
                : run.bellStep >= 0
                  ? "going"
                  : run.isRung
                    ? "rung"
                    : "stood";
    return `${moment}, ${countGone(run.pieces)} of ${run.pieces.length} pieces gone`;
}

/** Plants the sweep home for the first player with a character that
 *  `isOwner` takes, stands its pieces, marks the night's moments and ends
 *  the night `nightSeconds` after its bell. */
export function runSweepBench(
    step: AuthoritativeStep,
    sweep: SweepBench,
    isOwner: (player: Entity) => boolean = () => true,
) {
    const world = step.world;
    let run = runs.get(world);
    if (!run)
        runs.set(
            world,
            (run = {
                lantern: null,
                isRung: false,
                isWaitTold: false,
                pieces: [],
                stoodAtSeconds: -1,
                siege: null,
                bellSeconds: -1,
                outDoneSeconds: -1,
                backDoneSeconds: -1,
                bellStep: -1,
                goneStep: -1,
                endStep: -1,
                backStep: -1,
            }),
        );
    if (run.backStep >= 0) return;
    const now = readUnixSeconds(step);
    const at = readTickIndex(step.tick);
    if (!run.lantern) {
        const player = readPlayers(world).find(
            (each) => isOwner(each) && findCharacter(world, each) !== null,
        );
        if (!player) return;
        const id = readPlayerId(player);
        const [x, z] = sweep.at;
        const lantern = spawnLantern(step, {
            group: foundGroup(
                step,
                { player: id, name: readPlayerName(player) },
                now,
            ),
            planter: id,
            position: [x, readGroundHeight(world, x, z), z],
            nowSeconds: now,
        });
        run.lantern = lantern;
        for (const shaped of listBenchHomePieces(sweep.pieces, widestBlocks))
            run.pieces.push(standBenchPiece(step, shaped, x, z, lantern));
        run.stoodAtSeconds = now;
        mark(run, "stood", at, now, `at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        return;
    }
    const lantern = run.lantern;
    if (run.bellStep < 0) {
        readEach(world, fades, ([fade]) => {
            if (fade.lantern !== lantern || run.bellStep >= 0) return;
            run.bellStep = at;
            run.bellSeconds = fade.outAtSeconds;
            run.outDoneSeconds = fade.outAtSeconds + arrival.home.to;
            run.siege = fade.siege;
        });
        if (run.bellStep < 0) return;
        mark(run, "bell", at, now, `bell at ${run.bellSeconds.toFixed(3)}`);
    }
    const gone = countGone(run.pieces);
    if (
        run.goneStep < 0 &&
        now >= run.outDoneSeconds &&
        gone === run.pieces.length
    ) {
        run.goneStep = at;
        mark(
            run,
            "gone",
            at,
            now,
            `${(now - run.bellSeconds).toFixed(2)} s after the bell`,
        );
    }
    if (run.endStep < 0) {
        const siege = run.siege;
        if (
            now >= run.bellSeconds + sweep.nightSeconds &&
            siege?.isAlive() &&
            isRunning(siege)
        )
            endSiege(step, siege, SiegeStage.Held);
        readEach(world, fades, ([fade]) => {
            if (fade.lantern !== lantern || fade.backAtSeconds < 0) return;
            run.endStep = at;
            run.backDoneSeconds =
                fade.backAtSeconds + fade.backForSeconds * departure.home.to;
        });
        if (run.endStep >= 0) mark(run, "end", at, now, "");
        return;
    }
    if (now >= run.backDoneSeconds && gone === 0) {
        run.backStep = at;
        mark(run, "back", at, now, "");
        console.log(
            `BENCH_SWEEP windows: out steps ${run.bellStep} to ${run.goneStep}, back steps ${run.endStep} to ${run.backStep}, ${run.pieces.length} pieces.`,
        );
        const before = Math.max(run.bellStep - 200, 0);
        for (const [name, from, to] of [
            ["before", before, run.bellStep - 1],
            ["out", run.bellStep, run.goneStep],
            ["night", run.goneStep + 1, run.endStep - 1],
            ["back", run.endStep, run.backStep],
        ] as const)
            console.log(
                `BENCH_SWEEP steps ${name}: ${readStepWindow(world, from, to)}.`,
            );
    }
}

function countGone(pieces: readonly Entity[]) {
    let gone = 0;
    for (const piece of pieces) if (piece.has(HomeGoneTrait)) gone++;
    return gone;
}

function mark(
    run: SweepRun,
    name: string,
    step: number,
    seconds: number,
    detail: string,
) {
    console.log(
        `BENCH_SWEEP ${name} step ${step} seconds ${seconds.toFixed(3)} gone ${countGone(run.pieces)} of ${run.pieces.length}${detail ? `, ${detail}` : ""}.`,
    );
}
