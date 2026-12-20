import {
    definePlugin,
    defineSystem,
    Phase,
    setTrait,
    type AuthoritativeStep,
    type SceneBot,
    type World,
} from "@spawnite/engine/core";
import {
    CourtSwitch,
    readPlayerCourt,
    setCourtSwitch,
    sharedCourt,
} from "../arena/courts";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
    MemberTrait,
} from "../lobby/lobby";
import { readActivityStamp } from "./activity";
import { DrillKind, drills } from "./drills";

//  The practice courts' bench: `bench/courts.json` runs a lobby room of
//  four bench bots in Practice, each on the shared court or, with
//  `BENCH_COURTS=1`, each on a court of their own running a drill, so the
//  two rows compare the courts' cost per tick.

/** The worlds whose bench this plugin already set, once each. */
const set = new WeakSet<World>();

/** Opens Practice once the first member joins, before the menu parks the
 *  cars, and turns the drills' own courts on where `isCourtsOn` asks. */
function setBench(step: AuthoritativeStep, isCourtsOn: boolean) {
    if (set.has(step.world) || !step.world.queryFirst(MemberTrait)) return;
    const lobby = findLobby(step.world);
    if (!lobby) return;
    set.add(step.world);
    setTrait(step, lobby, LobbyTrait, { view: LobbyView.Practice });
    setCourtSwitch(step, { which: CourtSwitch.Drill, isOn: isCourtsOn });
}

/** The bench's room rule: Practice open, and the drills' own courts on
 *  or off by `BENCH_COURTS`. */
export const courtsBench = definePlugin(() => ({
    name: "courts-bench",
    systems: [
        defineSystem({
            name: "setBench",
            phase: Phase.Rules,
            before: [lobbies.systems.lobby],
            run: (step) => setBench(step, isBenchCourtsOn()),
        }),
    ],
}));

/** Seconds since each bench bot last asked for its court: it asks once a
 *  second until its court stands. */
const sinceAsked = new WeakMap<World, number>();

/** Whether this room's or bot's environment turns the drills' own courts
 *  on, `BENCH_COURTS=1`. A page has no environment and reads false. */
export function isBenchCourtsOn(): boolean {
    return typeof process !== "undefined" && process.env.BENCH_COURTS === "1";
}

/** A bench bot on the shared court starts the Dig drill while the drills'
 *  courts are on, which opens a court of its own. The drill feeds the
 *  court a ball on a schedule whether or not the bot drives. */
export const courtsBenchBot: SceneBot = {
    play({ world, player, send, moveSeconds }) {
        if (!isBenchCourtsOn()) return;
        if (!player || readPlayerCourt(player).court !== sharedCourt) return;
        const since = (sinceAsked.get(world) ?? 1) + moveSeconds;
        if (since < 1) {
            sinceAsked.set(world, since);
            return;
        }
        sinceAsked.set(world, 0);
        send(drills.commands.startDrill.name, {
            drill: DrillKind.Dig,
            ...readActivityStamp(world),
        });
    },
};
