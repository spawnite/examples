import {
    definePlugin,
    defineSystem,
    Phase,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { rebuildArena } from "../../src/arena/arena";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
    MemberTrait,
} from "../../src/lobby/lobby";
import type { Tuning, TuningKey } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";

export function setPracticeTuning(
    step: AuthoritativeStep,
    values: Partial<Tuning>,
) {
    const record = findTuningEntity(step.world);
    if (!record) throw new Error("No tuning record.");
    setTrait(step, record, TuningTrait, values);
}

/** The court for the measured drills. The net blocks all three Dig
 *  feeds with a 1.5 m ball or a 5.5 m net. */
export const drillCourt = { ballRadius: 1.15, netHeight: 5 };

export function standDrillCourt(step: AuthoritativeStep) {
    setPracticeTuning(step, drillCourt);
    rebuildArena(step);
}

//  A test room on the practice court. A test room opens as the game's Play
//  kind, the lobby, whose menu parks the cars and holds their input; a test
//  of driving, hits or the bots in free play starts in Practice instead,
//  as the party's leader would open it.

/** The worlds whose lobby this plugin already opened, once each. */
const opened = new WeakSet<World>();

/** Opens Practice once the first member joins, before the menu parks their
 * car. Tests can still go back to the menu. */
function openPractice(step: AuthoritativeStep) {
    if (opened.has(step.world) || !step.world.queryFirst(MemberTrait)) return;
    const lobby = findLobby(step.world);
    if (!lobby) return;
    opened.add(step.world);
    setTrait(step, lobby, LobbyTrait, { view: LobbyView.Practice });
}

export const practiceAtOnce = definePlugin(() => ({
    name: "practice-at-once",
    systems: [
        defineSystem({
            name: "openPractice",
            phase: Phase.Rules,
            before: [lobbies.systems.lobby],
            run: openPractice,
        }),
    ],
}));

/** `startTestRoom` with Practice open from the first member's arrival. */
export function startPracticeRoom(
    options: Parameters<typeof startTestRoom>[0],
) {
    return startTestRoom({
        ...options,
        testPlugins: [...(options.testPlugins ?? []), practiceAtOnce()],
    });
}

/** Plays `room` until `isDone` holds, at most `maxSeconds` of the room's
 *  time, and says whether it held. Only the wait's own timeout reads as
 *  false: any other error, such as a failed simulation, is thrown. */
export async function playAtMost(
    room: TestRoom,
    isDone: () => boolean,
    maxSeconds: number,
) {
    try {
        await room.playUntil(isDone, { maxSeconds });
        return true;
    } catch (error) {
        if (
            error instanceof Error &&
            error.message.includes(
                `did not hold within ${maxSeconds} s of the room's time`,
            )
        )
            return false;
        throw error;
    }
}

/** The eight values a played room was set to, the ball's softer bounce
 *  among them: the drills must fit them as they fit the defaults. */
export const wallReadPlayValues = {
    pushVertical: 0.5,
    hitRestitution: 0.75,
    liftHelp: 0,
    rollDirectionThreshold: 0.8,
    secondActionWindow: 0,
    ballSpeedCap: 26,
    ballBounce: 0.45,
    drillHangHeight: 3.5,
} as const satisfies Partial<Record<TuningKey, number>>;
