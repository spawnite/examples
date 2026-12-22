// @vitest-environment node
import {
    MatchReturnState,
    readMatchResultsState,
} from "@spawnite/engine/matches";
import {
    readGameSeconds,
    readMatch,
    readPlayerId,
    ReturnRefusal,
    setTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    createTestQueue,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { readEndFooter } from "../../src/hud/endFooter";
import {
    ArrivalTrait,
    isCourtResultOpen,
    MatchRoomPhase,
} from "../../src/lobby/matchRoom";
import { readLeaderMark } from "../../src/lobby/partyLeader";
import { findMatchEntity, MatchTrait } from "../../src/rules/match";
import {
    closeRooms,
    link,
    openLobby,
    openMatch,
    pressResultHome,
    readPageFooter,
    readRoom,
    searchFrom,
    showResults,
} from "./queueTrip";

//  Back to lobby from a queue match's results, two parties of two in one
//  match: the leader's press takes the leader's own party, and nothing
//  else takes anyone but the player it is for.

const timeout = 480_000;

afterEach(closeRooms);

/** The page of the player named `name` in `room`. */
function findPage(room: TestRoom, name: string) {
    const page = room.pages.find((each) => each.name === name);
    if (!page) throw new Error(`${name} is not in the room.`);
    return page;
}

/** The line about the way home that `page`'s results read off the room. */
function readHomeLine({ player }: TestPage) {
    return readEndFooter({
        ...player.get(ArrivalTrait),
        isInPlace: false,
        secondsLeft: null,
        playAgain: null,
        backToLobby: {
            state: readMatchResultsState(player).backToLobby.state,
            isPending: false,
            isEnabled: false,
            reason: null,
            press: () => undefined,
        },
    }).status;
}

/** Ada leading Bo and Cy leading Dee, at the results of one Casual match.
 *  `returns` names each player the room asks the platform to return, in
 *  order, `lines` what each one's results say as it asks, since a test
 *  queue moves a player before their page draws it, and `refused` the
 *  players it refuses. */
async function openTwoParties() {
    const returns: string[] = [];
    const lines = new Map<string, string | null>();
    const refused = new Set<string>();
    const queue = createTestQueue({
        onReturnPlayers: ({ playerId }) => {
            returns.push(playerId);
            lines.set(playerId, readHomeLine(findPage(match, playerId)));
            return refused.has(playerId)
                ? ReturnRefusal.StartRefused
                : undefined;
        },
    });
    const first = await openLobby(queue, "Ada", 1);
    const second = await openLobby(queue, "Cy", 2);
    const match = await openMatch(queue);
    const ada = await first.joinPage({ name: "Ada", link, seed: 1 });
    await first.play(0.5);
    await first.joinPage({ name: "Bo", link, seed: 2 });
    await first.play(0.5);
    const cy = await second.joinPage({ name: "Cy", link, seed: 3 });
    await second.play(0.5);
    await second.joinPage({ name: "Dee", link, seed: 4 });
    await second.play(0.5);
    const ticketIds = [
        await searchFrom(first, ada),
        await searchFrom(second, cy),
    ];
    queue.assignMatch({ room: match, ticketIds });
    await first.playUntil(() => match.pages.length === 2);
    await second.playUntil(() => match.pages.length === 4);
    await match.playUntil(
        () => readRoom(match)?.phase === MatchRoomPhase.Playing,
    );
    await showResults(match);
    return { returns, lines, refused, match, first, second };
}

it(
    "takes the leader's party on the leader's press and a member alone on the member's, and never the other party",
    async () => {
        const { returns, lines, match, first, second } = await openTwoParties();
        const groups = await match.runAuthoritativeSystem(
            (step) => readMatch(step)?.groups ?? [],
        );
        expect(
            groups.map(({ members, attributes }) => [
                members[0]?.playerId,
                attributes,
            ]),
        ).toEqual([
            ["Ada", { leader: readLeaderMark("Ada") }],
            ["Cy", { leader: readLeaderMark("Cy") }],
        ]);

        //  The button says whom it takes.
        const ada = findPage(match, "Ada");
        const bo = findPage(match, "Bo");
        expect(readPageFooter(ada).buttons[1]).toEqual([
            "Take party to lobby",
            true,
        ]);
        expect(readPageFooter(bo).buttons[1]).toEqual(["Back to lobby", true]);

        //  Dee, a member, goes alone, and Cy has nobody left to take.
        await pressResultHome(match, findPage(match, "Dee"));
        await match.playUntil(() => second.pages.length === 3);
        expect(returns).toEqual(["Dee"]);
        const cy = findPage(match, "Cy");
        expect(readPageFooter(cy).buttons[1]).toEqual(["Back to lobby", true]);

        await pressResultHome(match, ada);
        await match.playUntil(() => first.pages.length === 4);
        expect([...lines]).toEqual([
            ["Dee", null],
            ["Ada", "Taking the party back to the lobby."],
            ["Bo", "Ada is taking the party back to the lobby."],
        ]);
        expect(returns).toEqual(["Dee", "Ada", "Bo"]);
        await match.play(2);
        expect(returns).toEqual(["Dee", "Ada", "Bo"]);
        expect(isCourtResultOpen(match.world, cy.player)).toBe(true);
        expect(readMatchResultsState(cy.player).backToLobby.state).toBe(
            MatchReturnState.Idle,
        );
    },
    timeout,
);

it(
    "keeps a refused member on the results with their own Back to lobby, and asks once a press",
    async () => {
        const { returns, refused, match, first } = await openTwoParties();
        refused.add("Bo");
        const bo = findPage(match, "Bo");
        await pressResultHome(match, findPage(match, "Ada"));
        await match.playUntil(() => first.pages.length === 3);
        await match.play(3);
        expect(returns).toEqual(["Ada", "Bo"]);
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        expect(readPageFooter(bo)).toMatchObject({
            isShown: true,
            status: "Couldn't return to the lobby. Try again.",
            buttons: [
                ["Play again", true],
                ["Back to lobby", true],
            ],
        });

        refused.clear();
        await pressResultHome(match, bo);
        await match.playUntil(() => first.pages.length === 4);
        expect(returns).toEqual(["Ada", "Bo", "Bo"]);
    },
    timeout,
);

it(
    "leaves a member away in the rejoin hold to their own time at the results",
    async () => {
        const { returns, match, first } = await openTwoParties();
        const bo = findPage(match, "Bo");
        await bo.drop();
        await match.play(0.5);
        const ada = findPage(match, "Ada");
        expect(readPageFooter(ada).buttons[1]).toEqual(["Back to lobby", true]);
        await pressResultHome(match, ada);
        await match.playUntil(() => first.pages.length === 3);
        await bo.rejoin();
        await match.play(2);
        expect(returns).toEqual(["Ada"]);
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        expect(readPageFooter(bo)).toMatchObject({ status: null });
    },
    timeout,
);

it(
    "never takes the party when the results timer returns its leader",
    async () => {
        const { returns, match, first } = await openTwoParties();
        const bo = findPage(match, "Bo");
        //  Bo came back to the results late, with their own time to read.
        await bo.drop();
        await match.play(0.5);
        await match.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            setTrait(step, entity, MatchTrait, {
                phaseAtSeconds: readGameSeconds(step) - 27,
            });
        });
        await bo.rejoin();
        await match.play(0.5);
        //  Bo is back beside the leader before the leader's time is out.
        expect(readPageFooter(findPage(match, "Ada")).buttons[1]).toEqual([
            "Take party to lobby",
            true,
        ]);
        await match.playUntil(() => first.pages.length === 3, {
            maxSeconds: 8,
        });
        await match.play(2);
        expect(returns).toContain("Ada");
        expect(returns).not.toContain("Bo");
        expect(isCourtResultOpen(match.world, bo.player)).toBe(true);
        expect(match.pages.map((page) => page.name)).toContain("Bo");
        expect(readPlayerId(bo.player)).toBe("Bo");
    },
    timeout,
);
