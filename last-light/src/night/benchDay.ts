import {
    cosine,
    createSeededRandom,
    measureLength,
    sine,
    TransformTrait,
    type BotPoint,
    type CharacterBotTurn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    designValley,
    gameValley,
    isClearOfValleyBorder,
} from "../lantern/valley";
import { topLightRadius } from "../lantern/lantern";
import { steepestRise } from "../lantern/claims";
import { findBenchGround, findBotNumber, findBotWalkOverride } from "./hunter";
import { readLanternLights } from "./lanterns";
import { arenaPastRim } from "./table";

/** The final cohort of numbered bots, given the run's total. */
export interface BenchDay {
    first: number;
    count: number;
}

export function readBenchDay(): BenchDay | undefined {
    if (typeof process === "undefined") return undefined;
    const { BENCH_DAY: text, MAX_PLAYERS: totalText } = process.env;
    if (text === undefined) return undefined;
    const count = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
    if (!Number.isSafeInteger(count) || count < 1)
        throw new Error(`BENCH_DAY=${text} must be a whole number from 1.`);
    const total = Number(totalText);
    if (!Number.isSafeInteger(total) || total < 1)
        throw new Error(
            "BENCH_DAY needs MAX_PLAYERS set to the total bot count in the room and bot processes.",
        );
    if (count > total)
        throw new Error(
            `BENCH_DAY=${text} exceeds the ${total} bots set by MAX_PLAYERS.`,
        );
    if (findBotWalkOverride())
        throw new Error(
            "BENCH_DAY sets the bots' walk: remove BOT_SPREAD, BOT_BUILD and BOT_PLACES.",
        );
    return { first: total - count + 1, count };
}

export function isDayBot(player: Entity | null, day: BenchDay | undefined) {
    if (!player || !day) return false;
    const number = findBotNumber(player);
    return (
        number !== undefined &&
        number >= day.first &&
        number < day.first + day.count
    );
}

interface DayWalk {
    random: () => number;
    point?: BotPoint;
    seconds: number;
}

export enum DayPlacement {
    Sector = "sector",
    Widened = "widened",
    Fallback = "fallback",
}

const walks = new WeakMap<World, Map<number, DayWalk>>();
const starts = new WeakMap<World, Map<number, DayPlacement>>();
const arrivalMetres = 4;
const walkSeconds = 180;
const drawsPerStage = 64;
const extraStages = 3;

interface DayStart {
    world: World;
    day: BenchDay;
    player: Entity;
    placement: DayPlacement;
}

/** Counts each worker's first placement once and logs the full cohort. */
export function recordDayStart({ world, day, player, placement }: DayStart) {
    const number = findBotNumber(player);
    if (
        number === undefined ||
        number < day.first ||
        number >= day.first + day.count
    )
        return false;
    let byNumber = starts.get(world);
    if (!byNumber) starts.set(world, (byNumber = new Map()));
    if (byNumber.has(number)) return true;
    byNumber.set(number, placement);
    if (byNumber.size < day.count) return true;

    let widened = 0;
    let fallback = 0;
    for (const result of byNumber.values()) {
        if (result === DayPlacement.Fallback) fallback++;
        else if (result === DayPlacement.Widened) widened++;
    }
    console.info(
        `BENCH_DAY start: workers=${day.count} widened=${widened} fallback=${fallback}`,
    );
    return true;
}

interface DayDestinationOptions {
    day: BenchDay;
    number: number;
    startCommand: string;
}

/** Sends each worker into the woods, away from home arenas and inside the line. */
export function readDayDestination(
    { world, character, moveSeconds, send }: CharacterBotTurn,
    { day, number, startCommand }: DayDestinationOptions,
): BotPoint | undefined {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) return undefined;
    let byNumber = walks.get(world);
    if (!byNumber) walks.set(world, (byNumber = new Map()));
    let walk = byNumber.get(number);
    if (!walk) {
        walk = { random: createSeededRandom(number), seconds: 0 };
        byNumber.set(number, walk);
    }
    walk.seconds += moveSeconds;
    const point = walk.point;
    if (
        point &&
        walk.seconds < walkSeconds &&
        measureLength(point[0] - feet.x, point[2] - feet.z) > arrivalMetres
    )
        return point;
    const { point: next, placement } = pickWorkArea({
        day,
        number,
        random: walk.random,
        ground: findBenchGround(world),
        lanterns: readLanternLights(world),
    });
    walk.seconds = 0;
    walk.point = next;
    if (point === undefined) send(startCommand, { placement });
    return next;
}

interface WorkCandidate {
    at: { x: number; z: number };
    dryInterior: boolean;
    excessSlope: number;
    nearbyLights: number;
    nearestLight: number;
}

function ranksAhead(candidate: WorkCandidate, best: WorkCandidate) {
    // Prefer walkable ground, then fewer overlapping wards within that ground class.
    if (candidate.dryInterior !== best.dryInterior)
        return candidate.dryInterior;
    const walkable = candidate.excessSlope === 0;
    if (walkable !== (best.excessSlope === 0)) return walkable;
    if (candidate.nearbyLights !== best.nearbyLights)
        return candidate.nearbyLights < best.nearbyLights;
    if (candidate.excessSlope !== best.excessSlope)
        return candidate.excessSlope < best.excessSlope;
    return candidate.nearestLight > best.nearestLight;
}

interface WorkAreaSearch {
    day: BenchDay;
    number: number;
    random: () => number;
    ground: ReturnType<typeof findBenchGround>;
    lanterns: ReturnType<typeof readLanternLights>;
}

interface WorkArea {
    point: BotPoint;
    placement: DayPlacement;
}

function pickWorkArea({
    day,
    number,
    random,
    ground,
    lanterns,
}: WorkAreaSearch): WorkArea {
    const valley = gameValley;
    const line = designValley.lineRadius * valley.scale;
    const ward = topLightRadius + arenaPastRim;
    const drawCandidate = (stage: number): WorkCandidate => {
        // Each stage adds one sector and six percent of the line radius on either side.
        const bearing =
            ((number - day.first + 0.1 - stage + (0.8 + 2 * stage) * random()) /
                day.count) *
            Math.PI *
            2;
        const radius =
            (0.48 - 0.06 * stage + (0.2 + 0.12 * stage) * random()) * line;
        const x = valley.pine.x + radius * cosine(bearing);
        const z = valley.pine.z + radius * sine(bearing);
        const at = { x, z };
        let nearbyLights = 0;
        let nearestLight = Infinity;
        for (const light of lanterns) {
            const distance = measureLength(x - light.x, z - light.z);
            if (distance <= ward) nearbyLights++;
            nearestLight = Math.min(nearestLight, distance);
        }
        return {
            at,
            dryInterior:
                isClearOfValleyBorder(valley, x, z) &&
                !ground.isUnderWaterAt(at),
            excessSlope: Math.max(0, ground.readSlopeAt(at) - steepestRise),
            nearbyLights,
            nearestLight,
        };
    };
    const pointAt = (at: WorkCandidate["at"]): BotPoint => [
        at.x,
        ground.readHeightAt(at),
        at.z,
    ];
    let best = drawCandidate(0);
    for (let draw = 0; draw < drawsPerStage * (extraStages + 1); draw++) {
        const stage = Math.floor(draw / drawsPerStage);
        const candidate = draw === 0 ? best : drawCandidate(stage);
        if (
            candidate.dryInterior &&
            candidate.excessSlope === 0 &&
            candidate.nearbyLights === 0
        )
            return {
                point: pointAt(candidate.at),
                placement:
                    stage === 0 ? DayPlacement.Sector : DayPlacement.Widened,
            };
        if (ranksAhead(candidate, best)) best = candidate;
    }
    return { point: pointAt(best.at), placement: DayPlacement.Fallback };
}
