// @vitest-environment node
import { describe, expect } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    readPlayerId,
    readTickRate,
    requireAuthority,
    sendCommand,
    spawn,
    writeCommand,
    type AnyCommandHandle,
    type PayloadOf,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    setTraitForTest,
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type CreateTestWorldResult,
    type WritableEntity,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import {
    GroupRefusal,
    readActingLeader,
    readRoster,
} from "../../src/group/membership";
import { GroupViewTrait } from "../../src/group/view";
import { mayRingBell } from "../../src/lantern/bell";
import { LanternTrait } from "../../src/lantern/lantern";
import { SiegeTrait } from "../../src/night/siege";
import { setTestStamps, spawnTestGroup, spawnTestLantern } from "./fixtures";

//  The groups plugin on the room: its commands as pages send them, each
//  landing or refused with its reason, the sweep that stamps members,
//  passes a silent leader's lead and ends an empty group, and each
//  player's view of their group.

const start = 1_800_000_000;

/** A world of the game at `start`, with each named player's character
 *  standing at the x given; the first is the page's own player. */
function setUp(
    createTestWorld: CreateTestWorld,
    players: Record<string, number>,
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

/** Sends `payload` as `player`, as the room takes it from that player's
 *  page, and steps once. */
function sendAs<Handle extends AnyCommandHandle>(
    made: CreateTestWorldResult,
    player: PlayerEntity,
    command: Handle,
    payload: PayloadOf<Handle>,
) {
    writeCommand(requireAuthority(made.world), player, {
        command,
        payload,
    } as Parameters<typeof writeCommand<Handle>>[2]);
    made.step();
}

/** Steps a whole second, so the room's once-a-second sweep runs. */
function stepSecond(made: CreateTestWorldResult) {
    for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
}

describe("the commands", () => {
    it("invites, accepts and leaves as pages send them, and refuses a member's invitation", async ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, ben: 3, cy: 6 });
        const { ada, ben, cy } = made.seated;
        const home = spawnTestLantern(made.world, {});
        const group = home.get(LanternTrait)!.group!;
        const invited = sendCommand(made.world, groups.commands.invite, {
            player: ben,
        });
        made.step();
        expect(await invited).toMatchObject({ status: CommandStatus.Accepted });
        //  Ben's page shows the invitation, by its leader.
        stepSecond(made);
        expect(ben.get(GroupViewTrait)?.offers).toMatchObject([
            {
                group: group.get(GroupTrait)?.id,
                leaderName: "ada",
                from: "ada",
            },
        ]);
        sendAs(made, ben, groups.commands.accept, { group });
        expect(group.get(GroupTrait)?.members).toEqual(["ada", "ben"]);
        //  Ben is a member, not the leader: his invitation is refused.
        sendAs(made, ben, groups.commands.invite, { player: cy });
        expect(readRoster(group).invitations).toEqual([]);
        stepSecond(made);
        expect(ben.get(GroupViewTrait)).toMatchObject({
            actingLeader: "ada",
            members: [
                { player: "ada", name: "ada", isCounted: false },
                { player: "ben", name: "ben", isCounted: false },
            ],
            offers: [],
        });
        sendAs(made, ben, groups.commands.leave, {});
        expect(group.get(GroupTrait)?.members).toEqual(["ada"]);
        expect(findPlayerGroup(made.world, readPlayerId(ben))).toBeNull();
        void ada;
    });

    it("takes the leader's setting as the page sends it, with no leader-only bell in it, and refuses a member's", async ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, ben: 3 });
        const home = spawnTestLantern(made.world, { members: ["ada", "ben"] });
        const group = home.get(LanternTrait)!.group!;
        const set = sendCommand(made.world, groups.commands.settings, {
            memberInvitesJoin: true,
        });
        made.step();
        expect(await set).toMatchObject({ status: CommandStatus.Accepted });
        expect(group.get(GroupTrait)?.memberInvitesJoin).toBe(true);
        expect(group.get(GroupTrait)).not.toHaveProperty("bellLeaderOnly");
        //  Ben is a member, not the leader: his setting is refused.
        const ben = made.seated.ben;
        const asked = writeCommand(requireAuthority(made.world), ben, {
            command: groups.commands.settings,
            payload: { memberInvitesJoin: false },
        });
        made.step();
        expect(findCommandResult(made.world, ben, asked)).toMatchObject({
            status: CommandStatus.Refused,
            reason: GroupRefusal.NotLeader,
        });
        expect(group.get(GroupTrait)?.memberInvitesJoin).toBe(true);
    });

    it("founds a party with no home when a player in no group invites, and leaves no party where the invitation is refused", async ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, ben: 3 });
        const { ada, ben } = made.seated;
        //  Inviting oneself is refused, and founds nothing.
        const self = sendCommand(made.world, groups.commands.invite, {
            player: ada,
        });
        made.step();
        expect(await self).toMatchObject({ status: CommandStatus.Refused });
        expect(findPlayerGroup(made.world, "ada")).toBeNull();
        const invited = sendCommand(made.world, groups.commands.invite, {
            player: ben,
        });
        made.step();
        expect(await invited).toMatchObject({ status: CommandStatus.Accepted });
        const group = findPlayerGroup(made.world, "ada")!;
        expect(group.get(GroupTrait)).toMatchObject({
            leader: "ada",
            members: ["ada"],
            level: 1,
        });
        sendAs(made, ben, groups.commands.accept, { group });
        expect(group.get(GroupTrait)?.members).toEqual(["ada", "ben"]);
        expect(findPlayerGroup(made.world, "ben")).toBe(group);
    });

    it("asks at a home only inside its light, and joins on the leader's yes as of the list it read", async ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 8, di: 40 });
        const { cy, di } = made.seated;
        const home = spawnTestLantern(made.world, {});
        const group = home.get(LanternTrait)!.group!;
        sendAs(made, di, groups.commands.request, {});
        sendAs(made, cy, groups.commands.request, {});
        expect(readRoster(group).requests.map((each) => each.player)).toEqual([
            "cy",
        ]);
        stepSecond(made);
        const view = made.seated.ada.get(GroupViewTrait)!;
        expect(view.requests).toEqual([{ player: "cy", name: "cy" }]);
        const stale = sendCommand(made.world, groups.commands.answer, {
            at: 0,
            revision: view.revision - 1,
            isYes: true,
        });
        made.step();
        expect(await stale).toMatchObject({
            reason: GroupRefusal.RosterChanged,
        });
        const yes = sendCommand(made.world, groups.commands.answer, {
            at: 0,
            revision: view.revision,
            isYes: true,
        });
        made.step();
        expect(await yes).toMatchObject({ status: CommandStatus.Accepted });
        expect(group.get(GroupTrait)?.members).toEqual(["ada", "cy"]);
    });

    it("holds a join while the group's siege stands, and commits it at the settlement", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, ben: 3 });
        const home = spawnTestLantern(made.world, {});
        const group = home.get(LanternTrait)!.group!;
        const siege = spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: home, isSettled: false })],
        });
        sendAs(made, made.seated.ben, groups.commands.request, {});
        const revision = readRoster(group).revision;
        sendAs(made, made.seated.ada, groups.commands.answer, {
            at: 0,
            revision,
            isYes: true,
        });
        expect(group.get(GroupTrait)?.members).toEqual(["ada"]);
        expect(readRoster(group).heldJoins.map((each) => each.player)).toEqual([
            "ben",
        ]);
        //  Nor does anyone leave from the bell to the settlement.
        sendAs(made, made.seated.ada, groups.commands.leave, {});
        expect(group.get(GroupTrait)?.members).toEqual(["ada"]);
        setTraitForTest(siege as WritableEntity, SiegeTrait, {
            ...siege.get(SiegeTrait)!,
            isSettled: true,
        });
        stepSecond(made);
        expect(group.get(GroupTrait)?.members).toEqual(["ada", "ben"]);
    });

    it("tells the accepting page that the group's night holds its join", async ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0, cy: 3 });
        const home = spawnTestLantern(made.world, { leader: "cy" });
        const group = home.get(LanternTrait)!.group!;
        spawn(requireAuthority(made.world), {
            traits: [SiegeTrait({ lantern: home, isSettled: false })],
        });
        sendAs(made, made.seated.cy, groups.commands.invite, {
            player: made.seated.ada,
        });
        const accepted = sendCommand(made.world, groups.commands.accept, {
            group,
        });
        made.step();
        expect(await accepted).toMatchObject({
            status: CommandStatus.Accepted,
            value: { isHeld: true },
        });
        expect(readRoster(group).heldJoins.map((each) => each.player)).toEqual([
            "ada",
        ]);
    });
});

describe("the sweep", () => {
    it("counts a member toward the pieces from day 3 and stamps every seated member", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: 0 });
        const group = spawnTestGroup(made.world, { members: ["ada", "ben"] });
        setTestStamps(made, group, { ada: [3, 1], ben: [3, 14] });
        stepSecond(made);
        //  Ada is seated: her stamp is now; Ben, away 14 days, is not
        //  counted.
        const stamps = readRoster(group).stamps;
        expect(stamps[0].activeAtSeconds).toBeGreaterThanOrEqual(start);
        expect(made.seated.ada.get(GroupViewTrait)?.members).toEqual([
            { player: "ada", name: "ada", isCounted: true },
            { player: "ben", name: "ben", isCounted: false },
        ]);
    });

    it("hands the acting lead and the bell on after 3 days away, warns on day 11 and passes the lead on day 14", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ben: 0 });
        const home = spawnTestLantern(made.world, {
            members: ["ada", "ben", "cy"],
        });
        const group = home.get(LanternTrait)!.group!;
        setTestStamps(made, group, {
            ada: [30, 3],
            ben: [20, 0],
            cy: [25, 20],
        });
        stepSecond(made);
        expect(readActingLeader(group, start)).toBe("ben");
        expect(group.get(GroupTrait)?.leader).toBe("ada");
        //  Any member rings the bell, the acting leader or not.
        expect(mayRingBell(home.get(LanternTrait)!, "ben")).toBe(true);
        expect(mayRingBell(home.get(LanternTrait)!, "cy")).toBe(true);
        setTestStamps(made, group, {
            ada: [30, 11],
            ben: [20, 0],
            cy: [25, 20],
        });
        stepSecond(made);
        expect(readRoster(group).warnedAtSeconds).toBeGreaterThan(0);
        expect(made.seated.ben.get(GroupViewTrait)?.warnedAtSeconds).toBe(
            readRoster(group).warnedAtSeconds,
        );
        setTestStamps(made, group, {
            ada: [30, 14],
            ben: [20, 0],
            cy: [25, 20],
        });
        stepSecond(made);
        expect(group.get(GroupTrait)?.leader).toBe("ben");
        expect(readRoster(group).warnedAtSeconds).toBe(-1);
    });

    it("leaves a fully silent group's members in it, and the first back leads", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, {});
        const group = spawnTestGroup(made.world, { members: ["ada", "ben"] });
        setTestStamps(made, group, { ada: [30, 20], ben: [20, 20] });
        stepSecond(made);
        expect(group.get(GroupTrait)).toMatchObject({
            leader: "ada",
            members: ["ada", "ben"],
        });
        //  Ben comes back.
        addPlayer(made.world, {
            name: "ben",
            account: "ben",
            controlled: spawnBareCharacter(made.world, {
                position: { x: 0, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
        stepSecond(made);
        stepSecond(made);
        expect(group.get(GroupTrait)?.leader).toBe("ben");
    });

    it("ends a group with no members, no lanterns and no take-back waiting", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, {});
        const empty = spawnTestGroup(made.world, { members: [], leader: "" });
        const kept = spawnTestGroup(made.world, { members: [], leader: "" });
        spawnTestLantern(made.world, { group: kept, planter: "" });
        stepSecond(made);
        expect(empty.isAlive()).toBe(false);
        expect(kept.isAlive()).toBe(true);
    });
});
