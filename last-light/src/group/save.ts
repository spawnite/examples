import {
    createQuery,
    defineSave,
    readEach,
    readUnixSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    findGroupHome,
    FixtureLevelTrait,
    isLanternLevel,
    LanternTrait,
} from "../lantern/lantern";
import { isSpark } from "../lantern/sparks";
import { NightDifficulty } from "../night/difficulty";
import {
    findPlayerGroup,
    GroupRosterTrait,
    GroupTrait,
    setGroupRecord,
} from "./group";
import { foundGroup, spawnFixtureGroup } from "./membership";

//  What the world keeps of its groups: each group's two records in the
//  world's own record, so a group whose home went dark plants again at its
//  old level, and its members, leader and log are there tomorrow. The
//  player's own record names no group: the group's record is the one home
//  of membership.

/** Whether `night` is a level a night is held to, written as the
 *  difficulties read it: "2" to "12". */
const isHeldNight = (night: string) =>
    String(Number(night)) === night &&
    Number(night) >= 2 &&
    isLanternLevel(Number(night));

/** Whether `value` is one of the night's difficulties. */
const isDifficulty = (value: unknown) =>
    (Object.values(NightDifficulty) as unknown[]).includes(value);

/** Each group's public record: its level, sparks, first ring, bell, held
 *  nights and the difficulties and day's holds of them, its bell's rest,
 *  leader, members and settings. A game lists it on `defineGame`'s
 *  `worldSaves`, under `groups`. */
export const groupSave = defineSave({
    scopes: ["world"],
    each: GroupTrait,
    version: 5,
    migrations: {
        //  Version 1 kept the moment of the last rise for a rolling wait
        //  that no longer gates a rise (B-01); no spark existed, so the
        //  group holds none.
        2: ({
            roseAtSeconds: _roseAtSeconds,
            ...fields
        }: {
            roseAtSeconds: number;
        }) => ({ ...fields, sparks: [] }),
        //  Version 2 kept no difficulty held, no day's hold and no rest: a
        //  group held its nights at standard, so hard opens on each as
        //  before, and no bell rests.
        3: (fields: object) => ({
            ...fields,
            heldDifficulties: {},
            riseHeldAtSeconds: -1,
            replayHeldAtSeconds: -1,
            restEndsAtSeconds: -1,
        }),
        //  Version 3 came in two shapes, one with the first ring and no
        //  holds or rest, one the other way, so each field is filled only
        //  where the record lacks it. A group past level 1, or one whose
        //  bell marked a night or held one, has rung. A fixture's group,
        //  which nobody leads, has no first hour to gate.
        4: (
            fields: {
                level: number;
                bellNight: number;
                heldNights: number;
                leader: string;
                hasRung?: boolean;
                heldDifficulties?: object;
                riseHeldAtSeconds?: number;
                replayHeldAtSeconds?: number;
                restEndsAtSeconds?: number;
            } & object,
        ) => ({
            ...fields,
            hasRung:
                fields.hasRung ??
                (fields.leader === "" ||
                    fields.level >= 2 ||
                    fields.bellNight >= 0 ||
                    fields.heldNights > 0),
            heldDifficulties: fields.heldDifficulties ?? {},
            riseHeldAtSeconds: fields.riseHeldAtSeconds ?? -1,
            replayHeldAtSeconds: fields.replayHeldAtSeconds ?? -1,
            restEndsAtSeconds: fields.restEndsAtSeconds ?? -1,
        }),
        //  Version 4 kept whether only the leader rang the bell, which no
        //  check read: every member rings. The field is named as saved, so
        //  a later change to the group's fields leaves this step as it is.
        5: ({
            bellLeaderOnly: _bellLeaderOnly,
            ...fields
        }: {
            bellLeaderOnly?: boolean;
        }) => fields,
    },
    //  The level and the sparks are typed in the game's code; a record is
    //  data from outside it, so both are checked as it comes back. A bell's
    //  stamp is a live request to the night's start, which a load is not:
    //  a night already rung stands again from the ledger.
    onEntityRestore: ({ entity, writer }) => {
        const record = entity.get(GroupTrait);
        if (record && record.bellNight >= 0)
            setGroupRecord(writer, entity, { bellNight: -1 });
        const level = record?.level;
        if (level === undefined || !isLanternLevel(level))
            throw new Error(
                `groupSave: a group came back at level ${level}, not 1 to 12: raise the save's version with a step that repairs it.`,
            );
        const stray = record?.sparks.find((spark) => !isSpark(spark));
        if (stray !== undefined)
            throw new Error(
                `groupSave: a group came back with a spark "${String(stray)}", not a band or any: raise the save's version with a step that repairs it.`,
            );
        const held: unknown = record?.heldDifficulties;
        const strayHeld: [string, unknown] | undefined = isPlainRecord(held)
            ? Object.entries(held).find(
                  ([night, difficulty]) =>
                      !isHeldNight(night) || !isDifficulty(difficulty),
              )
            : ["?", held];
        if (strayHeld !== undefined)
            throw new Error(
                `groupSave: a group came back having held a night to "${strayHeld[0]}" at "${String(strayHeld[1])}", not a level 2 to 12 at a difficulty: raise the save's version with a step that repairs it.`,
            );
        for (const mark of dayMarks) {
            const value: unknown = record?.[mark];
            if (typeof value !== "number" || !Number.isFinite(value))
                throw new Error(
                    `groupSave: a group came back with ${mark} at ${String(value)}, at no finite second: raise the save's version with a step that repairs it.`,
                );
        }
    },
});

/** The group's Unix-second marks of its day's holds and its rest, each -1
 *  for none. */
const dayMarks = [
    "riseHeldAtSeconds",
    "replayHeldAtSeconds",
    "restEndsAtSeconds",
] as const;

/** Whether `value` is a plain record, the one shape the difficulties'
 *  lookup by a level's key reads: no array, map or other class. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null) return false;
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

/** Each group's record on the room: stamps, successor, invitations,
 *  requests, held joins, the player an old group waits for, and the log. A
 *  game lists it under `groupRosters`. */
export const groupRosterSave = defineSave({
    scopes: ["world"],
    each: GroupRosterTrait,
    version: 5,
    migrations: {
        //  Version 1 kept the second a group of one's take-back lapsed; an
        //  old group now waits for its player with no time limit.
        2: ({
            undoUntilSeconds: _undoUntilSeconds,
            ...fields
        }: {
            undoUntilSeconds: number;
        }) => fields,
        //  Version 2 kept no spark from the Pine: none paid yet.
        3: (fields: object) => ({ ...fields, pineSparkAtSeconds: -1 }),
        //  Version 3 kept the group's last spark from the Pine, which pays
        //  none now.
        4: ({
            pineSparkAtSeconds: _pineSparkAtSeconds,
            ...fields
        }: {
            pineSparkAtSeconds: number;
        }) => fields,
        //  Version 4's log could hold an outpost's planting or put-out,
        //  which the game no longer has: such an entry drops. The two
        //  kinds are named as saved, so a later change to the log's kinds
        //  leaves this step as it is.
        5: ({ log = [], ...fields }: { log?: { kind: string }[] }) => ({
            ...fields,
            log: log.filter(
                (entry) =>
                    entry.kind !== "outpost-planted" &&
                    entry.kind !== "outpost-put-out",
            ),
        }),
    },
});

const lanterns = createQuery(LanternTrait);
const strays: Entity[] = [];

/** Gives each lantern with no group one, as a lantern saved before groups
 *  had their own record comes back: its planter's group where that group
 *  keeps no home, a new group of one where the planter belongs to none,
 *  and a group with no members otherwise, as a fixture's is. Runs on the
 *  room's steps; a world with no such lantern finds none. */
export function adoptStrayLanterns(step: AuthoritativeStep) {
    readEach(step.world, lanterns, ([record], lantern) => {
        if (record.group === null) strays.push(lantern);
    });
    const nowSeconds = readUnixSeconds(step);
    for (const lantern of strays) {
        const planter = lantern.get(LanternTrait)?.planter ?? "";
        const own =
            planter === "" ? null : findPlayerGroup(step.world, planter);
        let group: Entity;
        if (own && !findGroupHome(step.world, own)) group = own;
        else if (planter !== "" && !own)
            group = foundGroup(step, { player: planter, name: "" }, nowSeconds);
        else
            group = spawnFixtureGroup(
                step,
                lantern.get(FixtureLevelTrait)?.level ?? 1,
            );
        setTrait(step, lantern, LanternTrait, { group });
    }
    strays.length = 0;
}
