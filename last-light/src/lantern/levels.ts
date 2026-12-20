import {
    defineEvent,
    setTrait,
    emitEvent,
    type Authority,
    type Entity,
} from "@spawnite/engine/core";
import {
    copyRoster,
    defendersKept,
    GroupRosterTrait,
    GroupTrait,
    setGroupRecord,
} from "../group/group";
import {
    LanternTrait,
    readFuelSecondsAt,
    readFuelStampAt,
    readTankSeconds,
    type LanternLevel,
} from "./lantern";
import { spendSpark, type Spark } from "./sparks";

//  A group's levels, its home's: a held rising night raises it one,
//  spending a spark on the rises to 4, 7, 10, and 12. The night stream
//  calls `raiseLevel` with the night's roster. A held repeat night counts
//  with `countHeldNight` and raises nothing. No clock gates a rise (B-01).
//  The level and the sparks live in the group's record, so a new home
//  keeps them.

/** The level each level rises to, and null at the top. */
const nextLevels: Readonly<Record<LanternLevel, LanternLevel | null>> = {
    1: 2,
    2: 3,
    3: 4,
    4: 5,
    5: 6,
    6: 7,
    7: 8,
    8: 9,
    9: 10,
    10: 11,
    11: 12,
    12: null,
};

/** The level `level` rises to, from the ladder's table, or null at the
 *  top. */
export function readNextLevel(level: LanternLevel): LanternLevel | null {
    return nextLevels[level];
}

/** Why a lantern did not rise. */
export enum RaiseRefusal {
    /** It stands at the top level. */
    TopLevel = "top-level",
}

/** A lantern rose a level: on the lantern, with the level it reached and
 *  the night's roster, the players who held it. */
export const LanternRaisedEvent = defineEvent("lanternRaised", () => ({
    level: 1 as LanternLevel,
    roster: [] as string[],
}));

/** `lantern`'s group and its record, or a throw naming the caller. */
function requireGroup(lantern: Entity, caller: string) {
    const group = lantern.get(LanternTrait)?.group;
    const record = group?.get(GroupTrait);
    if (!group || !record)
        throw new Error(`${caller}: the entity holds no lantern of a group.`);
    return { group, record };
}

/** Counts a night held at `lantern`, a repeat night's or a rise's, and
 *  keeps `roster`, the players who held it, among its group's
 *  defenders. */
export function countHeldNight(
    writer: Authority,
    lantern: Entity,
    roster: readonly string[],
) {
    const { group, record } = requireGroup(lantern, "countHeldNight");
    setGroupRecord(writer, group, { heldNights: record.heldNights + 1 });
    const kept = group.get(GroupRosterTrait);
    if (kept)
        setTrait(writer, group, GroupRosterTrait, {
            ...copyRoster(kept),
            defenders: [
                ...kept.defenders.filter((each) => !roster.includes(each)),
                ...roster,
            ].slice(-defendersKept),
        });
}

/** Counts a rising night held at `lantern` and raises its group one
 *  level, spending the shallowest spark that serves the new level, as the
 *  night stream calls it once a night with the roster that held it. The
 *  bell called the rise on a spark it held, and nothing else spends one; a
 *  fixture's group whose bell no player rang holds none and rises free.
 *  Answers the level reached: the home's light widens, and its tank fills
 *  to the new level's full tank from `nowSeconds` (N14-01, M-5). A saved
 *  tank already past that keeps its fuel. */
export function raiseLevel(
    writer: Authority,
    lantern: Entity,
    roster: readonly string[],
    nowSeconds: number,
): { level: LanternLevel } | { refusal: RaiseRefusal } {
    countHeldNight(writer, lantern, roster);
    const { group, record } = requireGroup(lantern, "raiseLevel");
    const level = nextLevels[record.level];
    if (level === null) return { refusal: RaiseRefusal.TopLevel };
    setGroupRecord(writer, group, {
        level,
        sparks: spendSpark(record.sparks, level),
    });
    const lanternRecord = lantern.get(LanternTrait);
    setTrait(writer, lantern, LanternTrait, {
        //  A saved tank already past the new level's full tank keeps its
        //  fuel, read through the night's pause.
        emptyAtSeconds: lanternRecord
            ? readFuelStampAt(
                  lanternRecord,
                  Math.max(
                      readFuelSecondsAt(lanternRecord, nowSeconds),
                      readTankSeconds(level),
                  ),
                  nowSeconds,
              )
            : nowSeconds + readTankSeconds(level),
    });
    emitEvent(
        writer,
        LanternRaisedEvent,
        { level, roster: [...roster] },
        { entity: lantern },
    );
    return { level };
}

/** Gives `group` `spark`, kept after the ones it holds. */
export function grantSpark(writer: Authority, group: Entity, spark: Spark) {
    const record = group.get(GroupTrait);
    if (!record) throw new Error("grantSpark: the entity is no group.");
    setGroupRecord(writer, group, { sparks: [...record.sparks, spark] });
}
