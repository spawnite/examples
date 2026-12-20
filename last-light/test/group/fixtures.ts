import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    type CreateTestWorldResult,
    type WritableWorld,
} from "@spawnite/engine/testing";
import {
    copyRoster,
    GroupRosterTrait,
    GroupTrait,
    groupPrefab,
    type GroupRecord,
} from "../../src/group/group";
import {
    LanternTrait,
    readTankSeconds,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { lanternPrefab } from "../../src/lantern/lanterns.plugin";
import { packedLanternPrefab } from "../../src/lantern/pack";
import { PackedLanternTrait } from "../../src/lantern/packed";
import type { Spark } from "../../src/lantern/sparks";

//  A group and its lanterns as a test needs them, spawned straight onto a
//  world rather than planted: a level, a leader and members, a bell's
//  night and its sparks, each member's stamps from `nowSeconds`.

/** What `spawnTestGroup` takes; each left out takes a new group's. */
export interface TestGroupOptions {
    level?: LanternLevel;
    /** The leader's id; empty for a fixture's group, which nobody leads. */
    leader?: string;
    /** Every member's id, the leader's among them: the leader alone where
     *  left out. */
    members?: readonly string[];
    bellNight?: number;
    /** Whether the group's bell has called a night: true where left out,
     *  so a scene's bell rings past the first night's gate, which a test
     *  of the gate turns off. */
    hasRung?: boolean;
    /** The sparks the group holds: none where left out. */
    sparks?: readonly Spark[];
    /** Unix seconds each member joined and was last seen: the world's
     *  clock where left out. */
    nowSeconds?: number;
}

/** Spawns a group on `world`. */
export function spawnTestGroup(
    world: WritableWorld,
    {
        level = 1,
        leader = "ada",
        members = leader === "" ? [] : [leader],
        bellNight = -1,
        hasRung = true,
        sparks = [],
        nowSeconds = readUnixSeconds(world),
    }: TestGroupOptions = {},
): Entity {
    return spawn(requireAuthority(world), groupPrefab, {
        traits: [
            GroupTrait({
                id: leader === "" ? "" : `${leader}@${nowSeconds}`,
                level,
                sparks: [...sparks],
                hasRung,
                bellNight,
                heldNights: 0,
                heldDifficulties: {},
                riseHeldAtSeconds: -1,
                replayHeldAtSeconds: -1,
                restEndsAtSeconds: -1,
                leader,
                members: [...members],
                memberInvitesJoin: false,
            }),
            GroupRosterTrait({
                stamps: members.map((player) => ({
                    player,
                    name: player,
                    joinedAtSeconds: nowSeconds,
                    activeAtSeconds: nowSeconds,
                })),
                successor: "",
                successorOffer: "",
                warnedAtSeconds: -1,
                invitations: [],
                requests: [],
                heldJoins: [],
                formerPlayer: "",
                revision: 0,
                log: [],
                defenders: [],
                cleanExitAtSeconds: -1,
                disconnectAtSeconds: -1,
            }),
        ],
    });
}

/** Spawns the old group of one `player` left at `level`, as a leave
 *  leaves it: founded by the player a day ago and keeping its id and
 *  leader, no members, the player named as the one it waits for, and its
 *  home packed into a lantern of the group's. */
export function spawnWaitingGroup(
    world: WritableWorld,
    player: string,
    level: LanternLevel,
): Entity {
    const group = spawnTestGroup(world, {
        level,
        leader: player,
        members: [],
        nowSeconds: readUnixSeconds(world) - 86_400,
    });
    const roster = group.get(GroupRosterTrait);
    if (!roster) throw new Error("The group stood no roster.");
    const authority = requireAuthority(world);
    setTrait(authority, group, GroupRosterTrait, {
        ...copyRoster(roster),
        formerPlayer: player,
    });
    spawn(authority, packedLanternPrefab, {
        traits: [
            PackedLanternTrait({
                group,
                outAtSeconds: readUnixSeconds(world),
                stacks: [],
            }),
        ],
    });
    return group;
}

/** What `spawnTestLantern` takes beside its group's. */
export interface TestLanternOptions extends TestGroupOptions {
    position?: readonly [number, number, number];
    /** The planter's id: the group's leader where left out. */
    planter?: string;
    /** A full tank at its group's level from the world's clock where left
     *  out. */
    emptyAtSeconds?: number;
    /** The group it joins; a new one of the options above where left
     *  out. */
    group?: Entity;
    /** Whether it spawns as the lantern's prefab, with its view and its
     *  post's collider, rather than its traits alone. */
    isPrefab?: boolean;
}

/** Spawns a lantern on `world`, with a group of its own unless given one:
 *  a home, its planter its group's leader. */
export function spawnTestLantern(
    world: WritableWorld,
    options: TestLanternOptions = {},
): Entity {
    const {
        position = [0, 0, 0],
        emptyAtSeconds = readUnixSeconds(world) +
            readTankSeconds(options.level ?? 1),
        isPrefab = false,
    } = options;
    const leader = options.leader ?? options.planter ?? "ada";
    const group =
        options.group ?? spawnTestGroup(world, { ...options, leader });
    const planter = options.planter ?? leader;
    const traits = [LanternTrait({ group, emptyAtSeconds, planter })];
    const authority = requireAuthority(world);
    return isPrefab
        ? spawn(authority, lanternPrefab, { position: [...position], traits })
        : spawn(authority, { position: [...position], traits });
}

/** The group of `lantern`. */
export function readTestGroup(lantern: Entity): Entity {
    const group = lantern.get(LanternTrait)?.group;
    if (!group) throw new Error("readTestGroup: the lantern has no group.");
    return group;
}

/** Writes `change` over the group of `lantern`, as a test stands it at a
 *  level, a bell or a roster. */
export function setTestGroup(
    world: WritableWorld,
    lantern: Entity,
    change: Partial<{ -readonly [Key in keyof GroupRecord]: GroupRecord[Key] }>,
) {
    const group = readTestGroup(lantern);
    const record = group.get(GroupTrait);
    if (!record) throw new Error("setTestGroup: the entity holds no group.");
    setTrait(requireAuthority(world), group, GroupTrait, {
        ...record,
        members: [...(change.members ?? record.members)],
        ...change,
    } as Parameters<typeof GroupTrait>[0] & object);
}

/** Sets each member's stamps of `group`: by player, the days ago they
 *  joined and the days ago they were last seen, from the world's clock
 *  `nowSeconds`. */
export function setTestStamps(
    made: CreateTestWorldResult,
    group: Entity,
    daysAgo: Record<string, readonly [joined: number, seen: number]>,
    nowSeconds = 1_800_000_000,
) {
    runAuthoritativeSystemForTest(made, (step) => {
        const roster = group.get(GroupRosterTrait);
        if (!roster)
            throw new Error("setTestStamps: the entity holds no group.");
        setTrait(step, group, GroupRosterTrait, {
            ...copyRoster(roster),
            stamps: roster.stamps.map((stamp) => ({
                ...stamp,
                joinedAtSeconds:
                    nowSeconds - (daysAgo[stamp.player]?.[0] ?? 0) * 86_400,
                activeAtSeconds:
                    nowSeconds - (daysAgo[stamp.player]?.[1] ?? 0) * 86_400,
            })),
        });
    });
}
