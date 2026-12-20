// @vitest-environment node
import { describe, expect } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    DownedTrait,
    findCharacter,
    RespawnPointTrait,
    requireAuthority,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    setTraitForTest,
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type CreateTestWorldResult,
    type WritableEntity,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    copyRoster,
    findPlayerGroup,
    GroupLogKind,
    GroupRosterTrait,
    GroupTrait,
} from "../../src/group/group";
import {
    acceptInvitation,
    acceptSuccession,
    answerRequest,
    GroupRefusal,
    inviteToGroup,
    leaveGroup,
    nameSuccessor,
    readRoster,
    removeMember,
    commitHeldJoins,
    requestToJoin,
    setGroupSettings,
    forgetErasedPlayer,
    listGroups,
} from "../../src/group/membership";
import {
    findPackedLantern,
    LanternCrateTrait,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { Spark } from "../../src/lantern/sparks";
import { groupCap } from "../../src/group/roster";
import {
    pointHomeRespawn,
    readHomeRespawn,
    readPineStand,
} from "../../src/deep/knockout";
import {
    isLanternUser,
    LanternTrait,
    reservationRadius,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { raiseLevel } from "../../src/lantern/levels";
import { SiegeTrait } from "../../src/night/siege";
import { Material } from "../../src/gathering/resources";
import type { LanternPut } from "../../src/night/deposit";
import { NightLedgerTrait } from "../../src/night/settlement";
import { LanternDepositTrait } from "../../src/night/setup";
import {
    setTestGroup,
    setTestStamps,
    spawnTestGroup,
    spawnTestLantern,
} from "./fixtures";

//  Joining and leaving a group and its lead, on the room: one-write joins
//  by an invitation or a request at the home, a home of one packed at its
//  player's join and waiting for that player alone, a leave or a
//  removal that ends access and stands a character inside the land at the
//  Pine, and the lead's passing. Each case lands or refuses with its
//  reason, as check 8 and check 13 of the design page list them.

const day = 86_400;
const start = 1_800_000_000;

/** A world of the game at `start`, with each named player's character
 *  standing at the x given, on the z axis's zero. */
function setUp(
    createTestWorld: CreateTestWorld,
    players: Record<string, number> = {},
) {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const seated: Record<string, PlayerEntity> = {};
    for (const [name, x] of Object.entries(players))
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    return { ...made, seated };
}

/** Runs `system` as one of the room's systems at `nowSeconds`. */
function onRoom<Result>(
    made: CreateTestWorldResult,
    system: (step: AuthoritativeStep) => Result,
): Result {
    return runAuthoritativeSystemForTest(made, system);
}

const readMembers = (group: Entity) => group.get(GroupTrait)?.members;

/** `player` joins Ada's `group` by her invitation, on the room. */
function joinAda(made: CreateTestWorldResult, group: Entity, player: string) {
    const joiner = { player, name: player };
    onRoom(made, (step) => {
        inviteToGroup(step, group, "ada", joiner, start);
        expect(acceptInvitation(step, group, joiner, start)).toBeNull();
    });
}

describe("joining", () => {
    it("joins by the leader's invitation in one write, and refuses a member's, a full group and no invitation", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const home = spawnTestLantern(made.world, {
            members: ["ada", "ben"],
            nowSeconds: start,
        });
        const group = home.get(LanternTrait)!.group!;
        const invite = (from: string, player: string) =>
            onRoom(made, (step) =>
                inviteToGroup(
                    step,
                    group,
                    from,
                    { player, name: player },
                    start,
                ),
            );
        const accept = (player: string) =>
            onRoom(made, (step) =>
                acceptInvitation(step, group, { player, name: player }, start),
            );
        //  Ben's invitation would bring a visit, which a world in play
        //  needs none of: only the leader's brings membership.
        expect(invite("ben", "cy")).toBe(GroupRefusal.NotLeader);
        expect(accept("cy")).toBe(GroupRefusal.NoInvitation);
        expect(invite("ada", "cy")).toBeNull();
        expect(accept("cy")).toBeNull();
        expect(readMembers(group)).toEqual(["ada", "ben", "cy"]);
        expect(isLanternUser(home.get(LanternTrait)!, "cy")).toBe(true);
        expect(readRoster(group)).toMatchObject({ invitations: [] });
        expect(readRoster(group).log.at(-1)).toMatchObject({
            kind: GroupLogKind.Joined,
            player: "cy",
        });
        //  The leader lets members' invitations bring membership.
        expect(
            onRoom(made, (step) =>
                setGroupSettings(step, group, "ada", {
                    memberInvitesJoin: true,
                }),
            ),
        ).toBeNull();
        expect(invite("ben", "di")).toBeNull();
        //  Eight members, offline members counted.
        for (const player of ["di", "eve", "fay", "gus", "hal"]) {
            invite("ada", player);
            accept(player);
        }
        expect(readMembers(group)).toHaveLength(groupCap);
        expect(invite("ada", "ivy")).toBe(GroupRefusal.GroupFull);
    });

    it("asks at the home, and joins on the leader's yes or is dropped on a no, refusing a stale list", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const group = spawnTestGroup(made.world, { nowSeconds: start });
        const ask = (player: string) =>
            onRoom(made, (step) =>
                requestToJoin(step, group, { player, name: player }, start),
            );
        expect(ask("ben")).toBeNull();
        expect(ask("cy")).toBeNull();
        const revision = readRoster(group).revision;
        const answer = (
            by: string,
            at: number,
            isYes: boolean,
            seen = revision,
        ) =>
            onRoom(made, (step) =>
                answerRequest(
                    step,
                    group,
                    by,
                    { at, revision: seen, isYes },
                    start,
                ),
            );
        expect(answer("ben", 0, true)).toBe(GroupRefusal.NotLeader);
        expect(answer("ada", 0, true)).toBeNull();
        expect(readMembers(group)).toEqual(["ada", "ben"]);
        //  Cy's request moved to place 0 as Ben's went: the old revision
        //  names a list that changed.
        expect(answer("ada", 1, false)).toBe(GroupRefusal.RosterChanged);
        expect(answer("ada", 0, false, readRoster(group).revision)).toBeNull();
        expect(readRoster(group).requests).toEqual([]);
        expect(readMembers(group)).toEqual(["ada", "ben"]);
    });

    it("packs a joiner's home of one at once, frees its land, and keeps the old group for that player alone", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const cys = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            level: 5,
            emptyAtSeconds: start + 2 * day,
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const cyGroup = cys.get(LanternTrait)!.group!;
        joinAda(made, adaGroup, "cy");
        expect(findPlayerGroup(made.world, "cy")).toBe(adaGroup);
        //  Lit as it was, it packed all the same: its land is free at once.
        expect(cys.isAlive()).toBe(false);
        expect(findPackedLantern(made.world, cyGroup)).not.toBeNull();
        expect(cyGroup.get(GroupTrait)).toMatchObject({
            level: 5,
            members: [],
        });
        expect(readRoster(cyGroup).formerPlayer).toBe("cy");
        //  A month on, the old group still waits.
        setUnixSeconds(made.world, start + 30 * day);
        for (let tick = 0; tick < 60; tick++) made.step();
        expect(cyGroup.isAlive()).toBe(true);
        expect(findPackedLantern(made.world, cyGroup)).not.toBeNull();
    });

    it("puts a leaver back in the old group at its level, its packed lantern waiting to plant", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const cys = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            level: 5,
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const cyGroup = cys.get(LanternTrait)!.group!;
        joinAda(made, adaGroup, "cy");
        setUnixSeconds(made.world, start + 10 * day);
        expect(
            onRoom(made, (step) =>
                leaveGroup(
                    step,
                    adaGroup,
                    "cy",
                    { by: "cy" },
                    start + 10 * day,
                ),
            ),
        ).toBeNull();
        expect(findPlayerGroup(made.world, "cy")).toBe(cyGroup);
        expect(cyGroup.get(GroupTrait)).toMatchObject({
            level: 5,
            leader: "cy",
            members: ["cy"],
        });
        expect(readRoster(cyGroup).formerPlayer).toBe("");
        expect(findPackedLantern(made.world, cyGroup)).not.toBeNull();
    });

    it("puts a member the leader removes back in their old group too", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const cys = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            level: 3,
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const cyGroup = cys.get(LanternTrait)!.group!;
        joinAda(made, adaGroup, "cy");
        const { revision } = readRoster(adaGroup);
        expect(
            onRoom(made, (step) =>
                removeMember(step, adaGroup, "ada", { at: 1, revision }, start),
            ),
        ).toBeNull();
        expect(findPlayerGroup(made.world, "cy")).toBe(cyGroup);
        expect(findPackedLantern(made.world, cyGroup)).not.toBeNull();
    });

    it("keeps one old group through a second join and leave, never two", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        for (const round of [0, 1]) {
            const at = start + round * day;
            setUnixSeconds(made.world, at);
            joinAda(made, adaGroup, "cy");
            onRoom(made, (step) =>
                leaveGroup(step, adaGroup, "cy", { by: "cy" }, at),
            );
        }
        joinAda(made, adaGroup, "cy");
        const waiting = listGroups(made.world).filter(
            (group) => readRoster(group).formerPlayer === "cy",
        );
        expect(waiting).toHaveLength(1);
        expect(findPackedLantern(made.world, waiting[0])).not.toBeNull();
    });

    /** Cy's old group of `oldLevel`, packed with 30 ore and waiting,
     *  and a second home of one of `secondLevel` Cy came to lead alone,
     *  which packs as Cy joins Ada again. Each has an id and a spark. */
    function twoOldGroups(
        made: ReturnType<typeof setUp>,
        oldLevel: LanternLevel,
        secondLevel: LanternLevel,
        secondPuts: LanternPut[] = [],
    ) {
        const writer = requireAuthority(made.world);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const olds = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            level: oldLevel,
            sparks: [Spark.BandOne],
            nowSeconds: start,
        });
        const seconds = spawnTestLantern(made.world, {
            position: [-80, 0, 0],
            leader: "dee",
            level: secondLevel,
            sparks: [Spark.Any],
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const oldGroup = olds.get(LanternTrait)!.group!;
        const secondGroup = seconds.get(LanternTrait)!.group!;
        setTestGroup(made.world, olds, { id: "cy@old" });
        setTestGroup(made.world, seconds, { id: "cy@second" });
        joinAda(made, adaGroup, "cy");
        const packed = findPackedLantern(made.world, oldGroup)!;
        setTrait(writer, packed, PackedLanternTrait, {
            ...packed.get(PackedLanternTrait)!,
            stacks: [{ item: "ore", count: 30 }],
        });
        //  Cy moves on to lead the second group alone, as Dee left it.
        onRoom(made, (step) =>
            leaveGroup(
                step,
                adaGroup,
                "cy",
                { by: "cy", isSwitching: true },
                start,
            ),
        );
        setTestGroup(made.world, seconds, { leader: "cy", members: ["cy"] });
        expect(findPlayerGroup(made.world, "cy")).toBe(secondGroup);
        if (secondPuts.length > 0)
            addOrSetTrait(writer, secondGroup, LanternDepositTrait, {
                puts: secondPuts,
            });
        joinAda(made, adaGroup, "cy");
        return { oldGroup, secondGroup };
    }

    it("folds a second old group into the higher-level one: its stacks and sparks move, and one right stays", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const { oldGroup, secondGroup } = twoOldGroups(made, 5, 3);
        expect(secondGroup.isAlive()).toBe(false);
        expect(readRoster(oldGroup).formerPlayer).toBe("cy");
        expect(oldGroup.get(GroupTrait)).toMatchObject({
            level: 5,
            sparks: [Spark.BandOne, Spark.Any],
        });
        expect(
            findPackedLantern(made.world, oldGroup)?.get(PackedLanternTrait)
                ?.stacks,
        ).toEqual([{ item: "ore", count: 30 }]);
        expect(
            listGroups(made.world).filter(
                (group) => readRoster(group).formerPlayer === "cy",
            ),
        ).toHaveLength(1);
    });

    it("gives back what was put into a home that folds, owed to its player away", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const { secondGroup } = twoOldGroups(made, 5, 3, [
            { account: "cy", material: Material.Ember, count: 40 },
            { account: "cy", material: Material.Blackwood, count: 6 },
        ]);
        expect(secondGroup.isAlive()).toBe(false);
        expect(made.world.get(NightLedgerTrait)?.owed).toEqual({
            cy: { [Material.Ember]: 40, [Material.Blackwood]: 6 },
        });
    });

    it("keeps the second old group where its level is higher", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const { oldGroup, secondGroup } = twoOldGroups(made, 2, 6);
        expect(oldGroup.isAlive()).toBe(false);
        expect(readRoster(secondGroup).formerPlayer).toBe("cy");
        expect(secondGroup.get(GroupTrait)).toMatchObject({
            level: 6,
            sparks: [Spark.Any, Spark.BandOne],
        });
        expect(
            findPackedLantern(made.world, secondGroup)?.get(PackedLanternTrait)
                ?.stacks,
        ).toEqual([{ item: "ore", count: 30 }]);
    });

    it("packs an old group's home still standing before it folds, so neither record is lost", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        //  An old group saved before the pack: memberless, its home standing.
        const olds = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            level: 5,
            nowSeconds: start,
        });
        const oldGroup = olds.get(LanternTrait)!.group!;
        setTestGroup(made.world, olds, { members: [] });
        setTrait(requireAuthority(made.world), oldGroup, GroupRosterTrait, {
            ...copyRoster(readRoster(oldGroup)),
            formerPlayer: "cy",
        });
        const seconds = spawnTestLantern(made.world, {
            position: [-80, 0, 0],
            leader: "cy",
            level: 3,
            nowSeconds: start,
        });
        const secondGroup = seconds.get(LanternTrait)!.group!;
        joinAda(made, adas.get(LanternTrait)!.group!, "cy");
        expect(olds.isAlive()).toBe(false);
        expect(secondGroup.isAlive()).toBe(false);
        expect(readRoster(oldGroup).formerPlayer).toBe("cy");
        expect(findPackedLantern(made.world, oldGroup)).not.toBeNull();
        expect(
            made.world
                .query(PackedLanternTrait)
                .filter((each) => !each.has(LanternCrateTrait)),
        ).toHaveLength(1);
    });

    it("keeps a held join waiting while its joiner lies knocked out at the settlement", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { cy: 80 });
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const siege = spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: adas, isSettled: false })],
        });
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => {
            inviteToGroup(step, adaGroup, "ada", cy, start);
            expect(acceptInvitation(step, adaGroup, cy, start)).toBe("held");
        });
        const character = findCharacter(made.world, made.seated.cy)!;
        onRoom(made, (step) => {
            addTrait(step, character, DownedTrait, {});
            setTrait(step, siege, SiegeTrait, { isSettled: true });
        });
        onRoom(made, (step) => commitHeldJoins(step, adaGroup, start));
        expect(
            readRoster(adaGroup).heldJoins.map((each) => each.player),
        ).toEqual(["cy"]);
        expect(findPlayerGroup(made.world, "cy")).not.toBe(adaGroup);
    });

    it("tells the leader the asker is knocked out, not the leader", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { cy: 80 });
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => requestToJoin(step, adaGroup, cy, start));
        const character = findCharacter(made.world, made.seated.cy)!;
        onRoom(made, (step) => addTrait(step, character, DownedTrait, {}));
        const { revision } = readRoster(adaGroup);
        expect(
            onRoom(made, (step) =>
                answerRequest(
                    step,
                    adaGroup,
                    "ada",
                    { at: 0, revision, isYes: true },
                    start,
                ),
            ),
        ).toBe(GroupRefusal.JoinerDowned);
    });

    it("ends the old group and its packed lantern once its player's account is erased", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const cys = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const cyGroup = cys.get(LanternTrait)!.group!;
        joinAda(made, adaGroup, "cy");
        const packed = findPackedLantern(made.world, cyGroup)!;
        onRoom(made, (step) => forgetErasedPlayer(step, "cy"));
        expect(cyGroup.isAlive()).toBe(false);
        expect(packed.isAlive()).toBe(false);
        expect(findPlayerGroup(made.world, "cy")).toBe(adaGroup);
    });

    it("refuses a knocked-out player's join that would pack their home", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { cy: 80 });
        const adas = spawnTestLantern(made.world, { nowSeconds: start });
        const cys = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const adaGroup = adas.get(LanternTrait)!.group!;
        const character = findCharacter(made.world, made.seated.cy)!;
        onRoom(made, (step) => addTrait(step, character, DownedTrait, {}));
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => inviteToGroup(step, adaGroup, "ada", cy, start));
        expect(
            onRoom(made, (step) => acceptInvitation(step, adaGroup, cy, start)),
        ).toBe(GroupRefusal.Downed);
        expect(cys.isAlive()).toBe(true);
    });
});

describe("leaving", () => {
    it("ends access at once and stands a character inside the land at the Pine, and leaves one outside where it stands", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ben: 5, cy: 60 });
        const home = spawnTestLantern(made.world, {
            members: ["ada", "ben", "cy"],
            nowSeconds: start,
        });
        const group = home.get(LanternTrait)!.group!;
        onRoom(made, (step) => {
            leaveGroup(step, group, "ben", { by: "ben" }, start);
            leaveGroup(step, group, "cy", { by: "cy" }, start);
        });
        expect(readMembers(group)).toEqual(["ada"]);
        expect(isLanternUser(home.get(LanternTrait)!, "ben")).toBe(false);
        const pine = readPineStand(made.world);
        const benAt = readFeet(made, made.seated.ben);
        expect(benAt.x).toBeCloseTo(pine.x, 3);
        expect(benAt.z).toBeCloseTo(pine.z, 3);
        expect(readFeet(made, made.seated.cy).x).toBeCloseTo(60, 3);
        expect(60).toBeGreaterThan(reservationRadius);
        //  Every lantern and piece stays the group's.
        expect(home.get(LanternTrait)?.group).toBe(group);
    });

    it("lets the leader remove a member, never the leader, and nobody else remove anyone", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const group = spawnTestGroup(made.world, {
            members: ["ada", "ben", "cy"],
            nowSeconds: start,
        });
        const remove = (by: string, at: number) =>
            onRoom(made, (step) =>
                removeMember(
                    step,
                    group,
                    by,
                    { at, revision: readRoster(group).revision },
                    start,
                ),
            );
        expect(remove("ben", 2)).toBe(GroupRefusal.NotLeader);
        expect(remove("ada", 0)).toBe(GroupRefusal.Leader);
        expect(remove("ada", 2)).toBeNull();
        expect(readMembers(group)).toEqual(["ada", "ben"]);
        expect(readRoster(group).log.at(-1)).toMatchObject({
            kind: GroupLogKind.Removed,
            player: "cy",
            by: "ada",
        });
    });

    it("hands a leaving leader's lead to the accepted successor, else the longest-standing active member, else the longest-standing member", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const make = (stamps: Record<string, [number, number]>) => {
            const group = spawnTestGroup(made.world, {
                members: Object.keys(stamps),
                nowSeconds: start,
            });
            setTestStamps(made, group, stamps);
            return group;
        };
        const named = make({ ada: [30, 0], ben: [20, 0], cy: [25, 0] });
        onRoom(made, (step) => {
            nameSuccessor(step, named, "ada", {
                at: 1,
                revision: readRoster(named).revision,
            });
            acceptSuccession(step, named, "ben");
            leaveGroup(step, named, "ada", { by: "ada" }, start);
        });
        expect(named.get(GroupTrait)?.leader).toBe("ben");

        const longest = make({ ada: [30, 0], ben: [20, 0], cy: [25, 1] });
        onRoom(made, (step) =>
            leaveGroup(step, longest, "ada", { by: "ada" }, start),
        );
        expect(longest.get(GroupTrait)?.leader).toBe("cy");

        //  Nobody else active: the group is never left without a leader.
        const silent = make({ ada: [30, 0], ben: [20, 20], cy: [25, 30] });
        onRoom(made, (step) =>
            leaveGroup(step, silent, "ada", { by: "ada" }, start),
        );
        expect(silent.get(GroupTrait)?.leader).toBe("ben");
    });
});

/** Where `player`'s character's feet stand. */
function readFeet(made: CreateTestWorldResult, player: PlayerEntity) {
    const position = findCharacter(made.world, player)?.get(
        TransformTrait,
    )?.position;
    if (!position) throw new Error("The player has no character.");
    return position;
}

describe("a choice that outlives another", () => {
    it("drops a join a siege held, and a request, once the player chose another group", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const a = spawnTestLantern(made.world, { nowSeconds: start });
        const b = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "bo",
            nowSeconds: start,
        });
        const groupA = a.get(LanternTrait)!.group!;
        const groupB = b.get(LanternTrait)!.group!;
        const siege = spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: a, isSettled: false })],
        });
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => {
            inviteToGroup(step, groupA, "ada", cy, start);
            expect(acceptInvitation(step, groupA, cy, start)).toBe("held");
            expect(requestToJoin(step, groupA, cy, start)).toBeNull();
            inviteToGroup(step, groupB, "bo", cy, start);
            expect(acceptInvitation(step, groupB, cy, start)).toBeNull();
        });
        expect(readRoster(groupA)).toMatchObject({
            heldJoins: [],
            requests: [],
        });
        setTraitForTest(siege as WritableEntity, SiegeTrait, {
            ...siege.get(SiegeTrait)!,
            isSettled: true,
        });
        onRoom(made, (step) => commitHeldJoins(step, groupA, start));
        expect(findPlayerGroup(made.world, "cy")).toBe(groupB);
    });

    it("keeps the later of two acceptances two sieges held", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const a = spawnTestLantern(made.world, { nowSeconds: start });
        const b = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "bo",
            nowSeconds: start,
        });
        const groupA = a.get(LanternTrait)!.group!;
        const groupB = b.get(LanternTrait)!.group!;
        const sieges = [a, b].map((lantern) =>
            spawn(requireAuthority(made.world), {
                traits: [SiegeTrait({ lantern, isSettled: false })],
            }),
        );
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => {
            inviteToGroup(step, groupA, "ada", cy, start);
            inviteToGroup(step, groupB, "bo", cy, start);
            expect(acceptInvitation(step, groupA, cy, start)).toBe("held");
            expect(acceptInvitation(step, groupB, cy, start)).toBe("held");
        });
        expect(readRoster(groupA).heldJoins).toEqual([]);
        for (const siege of sieges)
            setTraitForTest(siege as WritableEntity, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                isSettled: true,
            });
        onRoom(made, (step) => {
            commitHeldJoins(step, groupA, start);
            commitHeldJoins(step, groupB, start);
        });
        expect(findPlayerGroup(made.world, "cy")).toBe(groupB);
    });

    it("drops a held join once its player takes their group of one back", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const a = spawnTestLantern(made.world, { nowSeconds: start });
        const b = spawnTestLantern(made.world, {
            position: [80, 0, 0],
            leader: "bo",
            nowSeconds: start,
        });
        const c = spawnTestLantern(made.world, {
            position: [-80, 0, 0],
            leader: "cy",
            nowSeconds: start,
        });
        const [groupA, groupB, groupC] = [a, b, c].map(
            (lantern) => lantern.get(LanternTrait)!.group!,
        );
        spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: a, isSettled: false })],
        });
        const cy = { player: "cy", name: "cy" };
        onRoom(made, (step) => {
            inviteToGroup(step, groupB, "bo", cy, start);
            expect(acceptInvitation(step, groupB, cy, start)).toBeNull();
            inviteToGroup(step, groupA, "ada", cy, start);
            expect(acceptInvitation(step, groupA, cy, start)).toBe("held");
            leaveGroup(step, groupB, "cy", { by: "cy" }, start);
        });
        expect(findPlayerGroup(made.world, "cy")).toBe(groupC);
        expect(readRoster(groupA).heldJoins).toEqual([]);
    });

    it("counts a held join's seat against the cap, so the settlement never finds the group full", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const home = spawnTestLantern(made.world, {
            members: ["ada", "b1", "b2", "b3", "b4", "b5", "b6"],
            nowSeconds: start,
        });
        const group = home.get(LanternTrait)!.group!;
        spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: home, isSettled: false })],
        });
        onRoom(made, (step) => {
            for (const player of ["cy", "di"])
                requestToJoin(step, group, { player, name: player }, start);
            const revision = readRoster(group).revision;
            expect(
                answerRequest(
                    step,
                    group,
                    "ada",
                    { at: 0, revision, isYes: true },
                    start,
                ),
            ).toBe("held");
            expect(
                answerRequest(
                    step,
                    group,
                    "ada",
                    {
                        at: 0,
                        revision: readRoster(group).revision,
                        isYes: true,
                    },
                    start,
                ),
            ).toBe(GroupRefusal.GroupFull);
        });
    });
});

describe("where a member comes back", () => {
    it("stands a knocked-out member at the home while it burns, at the Pine while it is dark, and never at a former group's", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ben: 5 });
        const home = spawnTestLantern(made.world, {
            position: [20, 0, 0],
            members: ["ada", "ben"],
            nowSeconds: start,
        });
        const group = home.get(LanternTrait)!.group!;
        const ben = made.seated.ben;
        expect(readHomeRespawn(made.world, ben)?.position).toMatchObject({
            x: 20,
            z: 0,
        });
        setUnixSeconds(made.world, start + 8 * day);
        const pine = readPineStand(made.world);
        expect(readHomeRespawn(made.world, ben)?.position).toEqual(pine);
        //  Ben went down at the home, then left: the point goes with him.
        setUnixSeconds(made.world, start);
        const character = findCharacter(made.world, ben)!;
        onRoom(made, (step) => {
            addTrait(step, character, DownedTrait, {});
            pointHomeRespawn(step, step.world, ben);
        });
        expect(ben.has(RespawnPointTrait)).toBe(true);
        onRoom(made, (step) =>
            leaveGroup(step, group, "ben", { by: "ben" }, start),
        );
        expect(ben.has(RespawnPointTrait)).toBe(false);
    });
});

describe("the night's record", () => {
    it("keeps each defender of a held night once, beside the count", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld);
        const home = spawnTestLantern(made.world, { nowSeconds: start });
        const group = home.get(LanternTrait)!.group!;
        onRoom(made, (step) => {
            raiseLevel(step, home, ["ada", "bo"], start);
            raiseLevel(step, home, ["bo", "cy"], start);
        });
        expect(readRoster(group).defenders).toEqual(["ada", "bo", "cy"]);
        expect(group.get(GroupTrait)?.heldNights).toBe(2);
    });
});
