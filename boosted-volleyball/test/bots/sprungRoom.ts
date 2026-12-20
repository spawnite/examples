import {
    definePlugin,
    defineSystem,
    findController,
    Phase,
    readEvents,
    readFlight,
    readGameSeconds,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { readArena, rebuildArena } from "../../src/arena/arena";
import { findBall, RallyPhase, RallyTrait } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { HitGrade } from "../../src/ball/hitRule";
import {
    addBot,
    BotRole,
    BotTrait,
    playWithBots,
} from "../../src/bots/botDrivers";
import { game } from "../../src/game";
import { PointScoredEvent, TouchCountedEvent } from "../../src/rules/match";
import { startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import type { Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";

//  Rooms the bots' tests play in, on the sprung car, and a match of four
//  bots with each of its rallies written down.

/** Numbers a person plays the game with, off the defaults in all that a
 *  bot's touch turns on: the ball's size, its fall and its bounce, the push,
 *  the net and the flip. */
export const playedTuning: Partial<Tuning> = {
    ballGravity: 4.25,
    ballRadius: 1.15,
    pushVertical: 0.5,
    hitRestitution: 0.75,
    netHeight: 5,
    airLevelling: 0,
    liftHelp: 0,
    rollDirectionThreshold: 0.8,
    secondActionWindow: 0,
};

/** Opens a room on the sprung car, before any car joins it, with the numbers
 *  of `tuning` in place of the defaults. */
export async function startSprungRoom({
    tuning,
    ...options
}: Omit<Parameters<typeof startPracticeRoom>[0], "game" | "scene"> & {
    tuning?: Partial<Tuning>;
}): Promise<TestRoom> {
    const room = await startPracticeRoom({ game, scene: Court, ...options });
    await room.play(0.2);
    if (!tuning) return room;
    await room.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room stood no tuning record.");
        setTrait(step, record, TuningTrait, tuning);
        //  The walls, the net and the planner's own court with them.
        rebuildArena(step);
        const arena = readArena(step.world);
        for (const key of ["netHeight", "curveRadius"] as const)
            if (tuning[key] !== undefined && arena?.[key] !== tuning[key])
                throw new Error(`The court stands at ${key} ${arena?.[key]}.`);
    });
    return room;
}

/** One rally of a match, from its serve to its point. */
export interface MatchRally {
    /** Net crossings, the serve's own first. */
    crossings: number;
    touches: number;
    /** Why the point was lost. */
    reason: string;
    /** Whether the side that served won it. */
    isServersPoint: boolean;
}

/** What a match of four bots did. */
export interface MatchLog {
    rallies: MatchRally[];
    touches: number;
    /** The second touches the referee counted, and those made with the
     *  set button. */
    sets: number;
    secondTouches: number;
    /** Sets that were no counted second touch, and those the referee had
     *  not counted yet as the match ended. */
    otherSets: number;
    pendingSets: number;
    /** The serves that crossed the net to a side that counts, and those it
     *  touched and sent back over. */
    serves: number;
    returned: number;
    /** Those that had not landed or come back as the match ended. */
    unanswered: number;
    /** The crossings of the rally still in play at the end. */
    open: number;
}

/** The sign of the half `car` is over. */
function readCarHalf(car: Entity) {
    return (car.get(TransformTrait)?.position.x ?? 0) < 0 ? -1 : 1;
}

/** Writes each rally of a match into `log`, the serves to `receivers` alone
 *  where a half's sign is given. */
function watchMatch(log: MatchLog, receivers: -1 | 1 | null) {
    let crossings = 0;
    let touches = 0;
    let side = 0;
    let server = 0;
    let lastToucher: Entity | null = null;
    let lastTouchSeconds = -Infinity;
    /** Each car's last set, by the game seconds of its hit, until the
     *  referee counts it. */
    const setAt = new Map<Entity, number>();
    /** Whether the serve to a side that counts waits for its answer, and
     *  whether that side has touched it. */
    let isServed = false;
    let isAnswered = false;
    /** The halves touched this tick, by a bot alone where one half counts. */
    const touched = new Set<number>();
    return definePlugin(() => ({
        name: "test-match-log",
        systems: [
            defineSystem({
                name: "watch",
                phase: Phase.Rules,
                run: (step: AuthoritativeStep) => {
                    const now = readGameSeconds(step);
                    touched.clear();
                    for (const { record } of readEvents(step, BallHitEvent)) {
                        if (!record.car) continue;
                        //  Every set, whatever the touch it made.
                        if (record.grade === HitGrade.Set)
                            setAt.set(record.car, now);
                        //  One car's contacts inside the window are one touch.
                        const isSame =
                            record.car === lastToucher &&
                            now - lastTouchSeconds < 0.35;
                        if (!isSame) {
                            touches++;
                            log.touches++;
                            const driver = findController(
                                step.world,
                                record.car,
                            );
                            if (!receivers || driver?.has(BotTrait))
                                touched.add(readCarHalf(record.car));
                        }
                        lastToucher = record.car;
                        lastTouchSeconds = now;
                    }
                    //  The referee's own count: a set is one on the second
                    //  touch it counts, and any other is out of place.
                    for (const { record } of readEvents(
                        step,
                        TouchCountedEvent,
                    )) {
                        const at = record.car
                            ? setAt.get(record.car)
                            : undefined;
                        if (record.car) setAt.delete(record.car);
                        const isSet = at !== undefined && now - at <= 0.35;
                        if (record.count === 2) {
                            log.secondTouches++;
                            if (isSet) log.sets++;
                        } else if (isSet) log.otherSets++;
                    }
                    for (const [car, at] of setAt)
                        if (now - at > 0.35) {
                            setAt.delete(car);
                            log.otherSets++;
                        }
                    log.pendingSets = setAt.size;
                    isAnswered ||= isServed && touched.has(side);
                    const ball = findBall(step.world);
                    const flight = ball ? readFlight(step, ball) : null;
                    const phase = ball?.get(RallyTrait)?.phase;
                    if (flight && phase !== RallyPhase.Dead) {
                        const at = flight.position.x < 0 ? -1 : 1;
                        if (flight.isHeld) server = at;
                        else if (side !== 0 && at !== side) {
                            crossings++;
                            log.open = crossings;
                            if (crossings === 1) {
                                isServed = !receivers || at === receivers;
                                //  A touch on the crossing's own tick too.
                                isAnswered = touched.has(at);
                                if (isServed) log.serves++;
                            } else if (isServed) {
                                if (isAnswered) log.returned++;
                                isServed = false;
                            }
                            log.unanswered = isServed ? 1 : 0;
                        }
                        side = at;
                    }
                    for (const { record } of readEvents(
                        step,
                        PointScoredEvent,
                    )) {
                        log.rallies.push({
                            crossings,
                            touches,
                            reason: record.reason,
                            isServersPoint:
                                (record.side === Side.Orange ? -1 : 1) ===
                                server,
                        });
                        crossings = 0;
                        isServed = false;
                        log.unanswered = 0;
                        log.open = 0;
                        touches = 0;
                        side = 0;
                        lastToucher = null;
                    }
                },
            }),
        ],
    }));
}

/** Plays a match for `seconds` on `seed`: four bots of `skill`, a front and
 *  a back on each side, or with `isSeatIdle` a person who never moves, their
 *  bot partner and the pair across the net, whose serves alone count. */
export async function playBotMatch({
    seed,
    seconds,
    skill = -1,
    tuning,
    isSeatIdle = false,
}: {
    seed: number;
    seconds: number;
    skill?: number;
    tuning?: Partial<Tuning>;
    isSeatIdle?: boolean;
}): Promise<MatchLog> {
    const log: MatchLog = {
        rallies: [],
        touches: 0,
        sets: 0,
        secondTouches: 0,
        otherSets: 0,
        pendingSets: 0,
        serves: 0,
        returned: 0,
        unanswered: 0,
        open: 0,
    };
    const room = await startSprungRoom({
        seed,
        tuning,
        //  A person sits first, on the orange half.
        testPlugins: [watchMatch(log, isSeatIdle ? -1 : null)()],
    });
    try {
        const person = isSeatIdle
            ? ((await room.joinPage()).player as unknown as Entity)
            : null;
        if (person) await room.play(0.5);
        await room.runAuthoritativeSystem((step) => {
            if (person) {
                const refusal = playWithBots(step, person);
                if (refusal) throw new Error(`No bots: ${refusal}`);
                return;
            }
            for (const role of [BotRole.Front, BotRole.Back])
                for (const sign of [-1, 1] as const)
                    addBot(step, { role, sign, skill });
        });
        await room.play(0.2);
        await room.runAuthoritativeSystem((step) =>
            startMatch(step, { first: Side.Blue }),
        );
        await room.play(seconds);
        return log;
    } finally {
        await room.close();
    }
}

/** What `logs` add up to. A rally the match ended in counts as far as it
 *  got, and a serve still in the air then was not answered yet. */
export function readShares(logs: readonly MatchLog[]) {
    const sum = (read: (log: MatchLog) => number) =>
        logs.reduce((total, log) => total + read(log), 0);
    const rallies = logs.flatMap((log) => log.rallies);
    return {
        rallies,
        serves: sum((log) => log.serves) - sum((log) => log.unanswered),
        returned: sum((log) => log.returned),
        touches: sum((log) => log.touches),
        lengths: [
            ...rallies.map((each) => each.crossings),
            ...logs.map((log) => log.open).filter((open) => open > 0),
        ],
    };
}

/** One line for `logs`, matches of `seconds` each. */
export function describeMatches(logs: readonly MatchLog[], seconds: number) {
    const { rallies, serves, returned, touches, lengths } = readShares(logs);
    const crossings = lengths.reduce((total, each) => total + each, 0);
    const long = lengths.filter((each) => each >= 3).length;
    const servers = rallies.filter((each) => each.isServersPoint).length;
    const perMinute = (count: number) =>
        ((count / logs.length) * (60 / seconds)).toFixed(1);
    const reasons = new Map<string, number>();
    for (const { reason } of rallies)
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    return [
        `${logs.length} matches of ${seconds} s:`,
        `serves returned ${returned} of ${serves} (${((100 * returned) / Math.max(1, serves)).toFixed(0)}%),`,
        `mean ${(crossings / Math.max(1, lengths.length)).toFixed(2)} crossings a rally,`,
        `${long} of ${lengths.length} rallies of 3 or more,`,
        `${perMinute(touches)} touches and ${perMinute(rallies.length)} points in 60 s,`,
        `the serving side won ${servers} of ${rallies.length},`,
        `lost to ${[...reasons].map(([reason, count]) => `${reason} ${count}`).join(", ")}.`,
    ].join(" ");
}
