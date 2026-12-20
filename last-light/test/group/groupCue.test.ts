// @vitest-environment node
import { beforeEach, describe, expect } from "vitest";
import {
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    writeCommand,
    type AnyCommandHandle,
    type PayloadOf,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import {
    declineShownInvitation,
    InviteKeyAction,
    readGroupCue,
    readInvitationCard,
    readInviteKeyAction,
    useGroupCue,
} from "../../src/group/GroupCue";
import { groups } from "../../src/group/groups.plugin";
import { readRoster } from "../../src/group/membership";
import { invitationSeconds } from "../../src/group/roster";
import { LanternTrait } from "../../src/lantern/lantern";
import { spawnTestLantern } from "./fixtures";

//  The line the HUD shows outside the group's window: the player looked
//  at, a request waiting for the leader's answer, or an invitation the
//  player's group waits on. A player alone among others reads none.

const start = 1_800_000_000;

/** A world of the game with each named player's character at the x
 *  given. */
function setUp(createTestWorld: CreateTestWorld, names: readonly string[]) {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const seated = names.map((name, index) =>
        addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: index * 3, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        }),
    );
    return { ...made, seated };
}

/** Sends `payload` as `player`, then steps a second so the room writes
 *  each player's view of their group. */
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
    for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
}

describe("the group's cue", () => {
    //  An answer's line from an earlier case would stand over the cue.
    beforeEach(() => useGroupCue.setState({ answer: null }));

    it("names nothing for a player alone in the world", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada"]);
        made.step();
        expect(readGroupCue(made.world, made.seated[0])).toBeNull();
    });

    it("names nothing for a player alone among others, offers the invitation to the player looked at, then the invitation to the invitee", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada", "ben", "cy"]);
        const [ada, ben, cy] = made.seated as [
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
        ];
        made.step();
        //  No standing line: the look prompt teaches the invite.
        expect(readGroupCue(made.world, ada)).toBeNull();
        expect(readGroupCue(made.world, ben)).toBeNull();
        //  Looking at ben, ada is offered the invitation by the key.
        expect(readGroupCue(made.world, ada, ben)?.line).toBe(
            "Invite ben to your group",
        );
        sendAs(made, ada, groups.commands.invite, { player: ben });
        //  A second went by in `sendAs`: the invitation lapses after the
        //  rest of its seconds.
        expect(readGroupCue(made.world, ada, ben)?.line).toBe(
            `Waiting for ben, ${invitationSeconds - 1} s`,
        );
        //  Ben's invitation is a card of its own, not the cue's line.
        expect(readGroupCue(made.world, ben)).toBeNull();
        expect(readInvitationCard(made.world, ben)).toMatchObject({
            leaderName: "ada",
            secondsLeft: invitationSeconds - 1,
            queued: 0,
            leavesGroup: null,
        });
        const party = findPlayerGroup(made.world, "ada")!;
        sendAs(made, ben, groups.commands.accept, { group: party });
        //  Two in the group: nobody is told to invite any more.
        expect(readGroupCue(made.world, ada)).toBeNull();
        expect(readGroupCue(made.world, ben)).toBeNull();
        //  Cy, outside the group, reads ada's invitation.
        sendAs(made, ada, groups.commands.invite, { player: cy });
        expect(readInvitationCard(made.world, cy)?.leaderName).toBe("ada");
    });

    it("keeps I on the invitation while the invitee looks at another player, queues a second invitation, and confirms a switch of group", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada", "ben", "cy", "dee"]);
        const [ada, ben, cy, dee] = made.seated as [
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
        ];
        made.step();
        sendAs(made, ada, groups.commands.invite, { player: ben });
        sendAs(made, cy, groups.commands.invite, { player: ben });
        //  Looking at dee, whom ben could invite, ben is offered no
        //  invitation of his own: I answers ada's, the first sent.
        expect(readGroupCue(made.world, ben, dee)).toBeNull();
        expect(readInviteKeyAction(made.world, ben, dee)).toBe(
            InviteKeyAction.Accept,
        );
        expect(readInvitationCard(made.world, ben)).toMatchObject({
            leaderName: "ada",
            queued: 1,
        });
        const party = findPlayerGroup(made.world, "ada")!;
        sendAs(made, ben, groups.commands.accept, { group: party });
        //  In a group of two now, ben reads cy's invitation, and I opens
        //  the window to confirm leaving ada's group before a switch.
        expect(readInvitationCard(made.world, ben)).toMatchObject({
            leaderName: "cy",
            queued: 0,
            leavesGroup: "ada's group",
        });
        expect(readInviteKeyAction(made.world, ben, null)).toBe(
            InviteKeyAction.Confirm,
        );
        //  With no invitation waiting, I invites the player looked at.
        expect(readInviteKeyAction(made.world, ada, dee)).toBe(
            InviteKeyAction.Invite,
        );
        expect(readInviteKeyAction(made.world, dee, null)).toBe(
            InviteKeyAction.None,
        );
    });

    it("declines the invitation a card was drawn for, not the next one", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada", "ben", "cy"]);
        const [ada, ben, cy] = made.seated as [
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
        ];
        made.step();
        sendAs(made, ben, groups.commands.invite, { player: ada });
        sendAs(made, cy, groups.commands.invite, { player: ada });
        const cyGroup = findPlayerGroup(made.world, "cy")!.get(GroupTrait)!.id;
        expect(declineShownInvitation(made.world, cyGroup)).toBe(true);
        for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
        expect(readInvitationCard(made.world, ada)).toMatchObject({
            leaderName: "ben",
            queued: 0,
        });
    });

    it("lapses an invitation at 60 s, and a request at a home at 7 days", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada", "ben", "cy"]);
        const [ada, ben, cy] = made.seated as [
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
        ];
        const home = spawnTestLantern(made.world, {});
        made.step();
        sendAs(made, ada, groups.commands.invite, { player: ben });
        sendAs(made, cy, groups.commands.request, {});
        const group = home.get(LanternTrait)!.group!;
        const sentAt = readRoster(group).invitations[0].atSeconds;
        const askedAt = readRoster(group).requests[0].atSeconds;
        //  Steps the second up to `seconds`, so the room's once-a-second
        //  sweep runs with the clock short of it.
        const stepTo = (seconds: number) => {
            setUnixSeconds(made.world, seconds - 1);
            for (let tick = 0; tick < readTickRate(made.world); tick++)
                made.step();
            setUnixSeconds(made.world, seconds);
        };
        stepTo(sentAt + 59);
        expect(readInvitationCard(made.world, ben)?.secondsLeft).toBe(1);
        stepTo(sentAt + 60);
        expect(readInvitationCard(made.world, ben)).toBeNull();
        //  Lapsed, ben may be invited by a look again at once.
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.Invite,
        );
        stepTo(sentAt + 61);
        expect(readRoster(group).invitations).toEqual([]);
        stepTo(askedAt + 7 * 86_400 - 1);
        expect(readGroupCue(made.world, ada)?.line).toBe(
            "cy asks to join your group",
        );
        stepTo(askedAt + 7 * 86_400 + 1);
        expect(readRoster(group).requests).toEqual([]);
    });

    it("invites with I only the player the cue names, not under an answer's line, and names the player looked at over a request", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, ["ada", "ben", "cy"]);
        const [ada, ben, cy] = made.seated as [
            PlayerEntity,
            PlayerEntity,
            PlayerEntity,
        ];
        spawnTestLantern(made.world, {});
        made.step();
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.Invite,
        );
        //  "Invited cy" stands over the cue, so a press while it shows
        //  invites nobody, whoever the camera has turned to.
        useGroupCue.setState({
            answer: {
                line: "Invited cy",
                untilSeconds: readUnixSeconds(made.world) + 5,
            },
        });
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.None,
        );
        //  It ends at its own moment, a fraction into a second, and I
        //  invites again from there, not from the next whole second.
        const shownAt = readUnixSeconds(made.world);
        useGroupCue.setState({
            answer: { line: "Invited cy", untilSeconds: shownAt + 0.25 },
        });
        setUnixSeconds(made.world, shownAt + 0.2);
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.None,
        );
        setUnixSeconds(made.world, shownAt + 0.3);
        expect(Math.floor(readUnixSeconds(made.world))).toBe(
            Math.floor(shownAt + 0.25),
        );
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.Invite,
        );
        useGroupCue.setState({ answer: null });
        //  A request at the home waits for days, so the player looked at
        //  is named over it, and the request shows once the look moves on.
        sendAs(made, cy, groups.commands.request, {});
        expect(readGroupCue(made.world, ada, ben)?.line).toBe(
            "Invite ben to your group",
        );
        expect(readInviteKeyAction(made.world, ada, ben)).toBe(
            InviteKeyAction.Invite,
        );
        expect(readGroupCue(made.world, ada)?.line).toBe(
            "cy asks to join your group",
        );
    });

    it("tells the leader of a request at the home", ({ createTestWorld }) => {
        const made = setUp(createTestWorld, ["ada", "cy"]);
        const [ada, cy] = made.seated as [PlayerEntity, PlayerEntity];
        spawnTestLantern(made.world, {});
        made.step();
        sendAs(made, cy, groups.commands.request, {});
        expect(readGroupCue(made.world, ada)?.line).toBe(
            "cy asks to join your group",
        );
    });
});
