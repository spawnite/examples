// @vitest-environment node
import { setTimeout } from "node:timers/promises";
import { act, cleanup, fireEvent, render } from "@testing-library/react/pure";
import { VenueScreen } from "../../src/views/venue/venueScreens";
import { useBeachScreen } from "../../src/views/venue/useSceneWhere";
import { WorldProvider } from "@spawnite/engine";
import {
    CommandStatus,
    isInputIgnored,
    readControlled,
    readGameSeconds,
    readPlayerId,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    setTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    createTestQueue,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import globalJsdom from "global-jsdom";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { game } from "../../src/game";
import { useIsEndShown, useResultsFooter } from "../../src/hud/MatchEnd";
import { EndActions } from "../../src/hud/results/EndActions";
import { handOffMilliseconds } from "../../src/hud/results/footerPress";
import {
    findLobby,
    LobbyTrait,
    LobbyView,
    lobbies,
} from "../../src/lobby/lobby";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { readLobbyParty } from "../../src/lobby/party";
import { MenuScreen, useLobbyMenu } from "../../src/lobby/useLobbyMenu";
import { readEndSeconds } from "../../src/rules/celebration";
import { CarTrait } from "../../src/car/car";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { readOtherSide, Side, SideTrait } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";
import { playShortMatchPoint, shortEnd } from "./matchPoint";

//  A private match's leader who leaves the contest keeps one screen, the
//  results with Rematch and End, once the members who stayed finish, so
//  they never wait on a choice nobody can make.

const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const room of rooms.splice(0).reverse()) await room.close();
});

/** A private lobby with its owner, Ada, leading, and Bo, in a private
 *  match Ada started, the match playing. */
async function openPrivateMatch() {
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        seed: 1,
        roomId: requireRoomId("private-left-leader"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
    });
    rooms.push(lobby);
    const ada = await lobby.joinPage({ name: "Ada", seed: 1 });
    const bo = await lobby.joinPage({ name: "Bo", seed: 2 });
    await lobby.play(0.5);
    expect(readLobbyParty(lobby.world).leader).toBe(ada.player);
    await expectAccepted(
        lobby,
        sendCommand(ada.world, lobbies.commands.openPrivateMatchSetup, {}),
    );
    await expectAccepted(
        lobby,
        sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
            botSkill: PrivateBotSkill.Rookie,
            expectedEpoch: readPrivate(lobby)?.contestEpoch ?? -1,
        }),
    );
    await lobby.playUntil(
        () =>
            findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.phase ===
            MatchRoomPhase.Playing,
    );
    return { lobby, ada, bo };
}

function readPrivate(room: TestRoom) {
    return findLobby(room.world)?.get(PrivateMatchTrait);
}

async function expectAccepted(
    room: TestRoom,
    result: ReturnType<typeof sendCommand>,
) {
    expect((await room.playUntil(result)).status).toBe(CommandStatus.Accepted);
}

/** Ada leaves the contest, then Bo plays it to its result. */
async function leaveThenFinish(lobby: TestRoom, ada: TestPage) {
    await expectAccepted(
        lobby,
        sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
    );
    await lobby.play(0.5);
    await playShortMatchPoint(lobby);
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Over,
        { maxSeconds: 90 },
    );
    await lobby.play(readEndSeconds(shortEnd) + 1);
}

/** What `page` draws: whether the results show, by the gate MatchEnd
 *  reads, and the lobby menu's screen, each of which takes the player's
 *  input while it shows, with the results' buttons. `press` clicks the
 *  named button once the footer takes presses, and keeps the page mounted
 *  until `settle` ends. */
async function readPage(
    page: TestPage,
    press?: { label: string; settle: () => Promise<void> },
) {
    const restore = globalJsdom();
    try {
        let isEndShown = false;
        let screen = MenuScreen.None;
        let beach = VenueScreen.Match;
        const { container } = render(
            createElement(
                WorldProvider,
                { world: page.world },
                createElement(() => {
                    beach = useBeachScreen();
                    isEndShown = useIsEndShown();
                    screen = useLobbyMenu().screen;
                    return createElement(
                        "div",
                        { className: "ss-res" },
                        createElement(EndActions, useResultsFooter()),
                    );
                }),
            ),
        );
        const readLabel = (element: Element | null) =>
            element?.querySelector(".ss-k-label, .ss-k-main-label")
                ?.textContent ?? null;
        const buttons = Array.from(
            container.querySelectorAll<HTMLButtonElement>(
                ".ss-res-buttons button",
            ),
        );
        const drawn = {
            beach,
            isEndShown,
            screen,
            buttons: buttons.map(
                (button) =>
                    [
                        button.querySelector(".ss-k-label, .ss-k-main-label")
                            ?.textContent,
                        !button.disabled,
                    ] as const,
            ),
            status:
                container.querySelector(".ss-res-note")?.textContent ?? null,
            waiting:
                container.querySelector(".ss-res-countdown")?.textContent ??
                null,
            focused: document.activeElement?.matches("button")
                ? readLabel(document.activeElement)
                : null,
        };
        if (press) {
            const button = buttons.find(
                (each) =>
                    each.querySelector(".ss-k-label, .ss-k-main-label")
                        ?.textContent === press.label,
            );
            if (!button) throw new Error(`The results drew no ${press.label}.`);
            //  The footer drops a press that begins in its first half second.
            await setTimeout(handOffMilliseconds + 50);
            act(() => {
                fireEvent.click(button);
            });
            await press.settle();
        }
        return drawn;
    } finally {
        try {
            cleanup();
            window.close();
        } finally {
            restore();
        }
    }
}

/** Exactly one screen takes the page's input: the results or the menu. */
function expectOneScreen(drawn: { isEndShown: boolean; screen: MenuScreen }) {
    expect([drawn.isEndShown, drawn.screen !== MenuScreen.None]).toContain(
        true,
    );
    expect(drawn.isEndShown && drawn.screen !== MenuScreen.None).toBe(false);
}

it("keeps the menu for a leader who left while the members play", async () => {
    const { lobby, ada } = await openPrivateMatch();
    await expectAccepted(
        lobby,
        sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
    );
    await lobby.play(0.5);
    const drawn = await readPage(ada);
    expect(drawn.isEndShown).toBe(false);
    expect(drawn.screen).toBe(MenuScreen.Menu);
    expect(drawn.beach).toBe(VenueScreen.Home);
}, 120_000);

it.each(["Play again", "Back to setup"])(
    "gives a leader who left the results with Play again, Back to setup and Back to lobby once the members finish, and %s works from them",
    async (label) => {
        const { lobby, ada, bo } = await openPrivateMatch();
        await leaveThenFinish(lobby, ada);
        const epoch = readPrivate(lobby)?.contestEpoch;
        const member = await readPage(bo);
        expect(member.isEndShown).toBe(true);
        expectOneScreen(member);
        const leader = await readPage(ada, {
            label,
            settle: () => lobby.play(1),
        });
        expect(leader.isEndShown).toBe(true);
        expectOneScreen(leader);
        expect(leader.buttons).toEqual([
            ["Play again", true],
            ["Back to setup", true],
            ["Back to lobby", true],
        ]);
        if (label === "Play again") {
            expect(readPrivate(lobby)?.contestEpoch).toBe((epoch ?? -1) + 1);
            await lobby.playUntil(
                () =>
                    findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.phase ===
                    MatchRoomPhase.Playing,
            );
            //  The rematch is the members' who stayed: the leader is back
            //  on the menu, and Bo plays.
            expect(readPrivate(lobby)?.leftPlayerIds).toEqual([
                readPlayerId(ada.player),
            ]);
            const after = await readPage(ada);
            expect(after.isEndShown).toBe(false);
            expect(after.screen).toBe(MenuScreen.Menu);
            const playing = await readPage(bo);
            expect(playing.isEndShown).toBe(false);
            expect(playing.screen).toBe(MenuScreen.None);
        } else {
            //  Back to setup: the party, the leader who left
            //  included, is back in the setup.
            await lobby.playUntil(() => !findMatchRoom(lobby.world));
            expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
                LobbyView.PrivateSetup,
            );
            for (const page of [ada, bo]) {
                const after = await readPage(page);
                expect(after.isEndShown).toBe(false);
                expect(after.screen).toBe(MenuScreen.PrivateSetup);
            }
        }
    },
    180_000,
);

//  A leader gone from the room, a closed tab or a connection lost past the
//  room's hold, passes the lead on: the engine's party succession gives it
//  to the next member within its 30-second cap, and the room frees the
//  seat at its own 30-second hold, so the member who stayed holds Rematch
//  and End from there. One case waits the hold out, and in the other the
//  leader's page leaves, which frees the seat at once.
it.each([
    ["Play again", "loses the connection past the hold"],
    ["Back to setup", "leaves the room"],
])(
    "hands Play again and End to the next leader, and %s works, when the leader who left %s",
    async (label, gone) => {
        const { lobby, ada, bo } = await openPrivateMatch();
        await leaveThenFinish(lobby, ada);
        const epoch = readPrivate(lobby)?.contestEpoch ?? -1;
        const adaId = readPlayerId(ada.player);
        if (gone === "leaves the room") await ada.leave();
        else await ada.drop();
        await lobby.playUntil(
            () => {
                const party = readLobbyParty(lobby.world);
                return (
                    party.leader === bo.player &&
                    !party.memberIds.includes(adaId)
                );
            },
            { maxSeconds: 60 },
        );
        //  The page draws what the room wrote a few ticks later.
        await lobby.play(1);
        const member = await readPage(bo, {
            label,
            settle: () => lobby.play(1),
        });
        expect(member.isEndShown).toBe(true);
        expectOneScreen(member);
        expect(member.buttons).toEqual([
            ["Play again", true],
            ["Back to setup", true],
            ["Back to lobby", true],
        ]);
        if (label === "Play again") {
            expect(readPrivate(lobby)?.contestEpoch).toBe(epoch + 1);
            await lobby.playUntil(
                () =>
                    findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.phase ===
                    MatchRoomPhase.Playing,
            );
            const playing = await readPage(bo);
            expect(playing.isEndShown).toBe(false);
            expect(playing.screen).toBe(MenuScreen.None);
        } else {
            await lobby.playUntil(() => !findMatchRoom(lobby.world));
            const after = await readPage(bo);
            expect(after.isEndShown).toBe(false);
            expect(after.screen).toBe(MenuScreen.PrivateSetup);
        }
    },
    180_000,
);

/** Wins the match for or against `page`, through the last point's pause to
 *  the board. */
async function finishFor(lobby: TestRoom, page: TestPage, isWin: boolean) {
    const side = readControlled(lobby.world, page.player, CarTrait)[0]?.get(
        SideTrait,
    )?.side;
    if (!side) throw new Error("No seat.");
    const winner = isWin ? side : readOtherSide(side);
    await lobby.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        setTrait(step, match, MatchTrait, {
            phase: MatchPhase.Point,
            phaseAtSeconds: readGameSeconds(step),
            winner,
            orange: winner === Side.Orange ? 9 : 4,
            blue: winner === Side.Orange ? 4 : 9,
        });
    });
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Over,
    );
    await lobby.play(tuningDefaults.celebrationSeconds + 0.5);
}

//  The room's own answer, from the page's own button, after a defeat as
//  after a win, with the button the focus starts on.
it.each([false, true])(
    "focuses Play again for a custom match's leader and starts the next match from it, with the leader's side winning: %s",
    async (isWin) => {
        const { lobby, ada, bo } = await openPrivateMatch();
        await finishFor(lobby, ada, isWin);
        const epoch = readPrivate(lobby)?.contestEpoch ?? -1;

        //  A member reads the same button, closed, and whose it is.
        const member = await readPage(bo);
        expect(member.buttons[0]).toEqual(["Play again", false]);
        expect(member.waiting).toBe("Waiting for Ada to play again or leave");
        expect(member.focused).toBe("Back to party lobby");
        expect(
            await lobby.playUntil(
                sendCommand(bo.world, lobbies.commands.startPrivateMatch, {
                    botSkill: PrivateBotSkill.Rookie,
                    expectedEpoch: epoch,
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Refused });
        expect(readPrivate(lobby)?.contestEpoch).toBe(epoch);

        const leader = await readPage(ada, {
            label: "Play again",
            settle: () => lobby.play(1),
        });
        expect(leader.buttons).toEqual([
            ["Play again", true],
            ["Back to setup", true],
            ["Back to lobby", true],
        ]);
        expect(leader.focused).toBe("Play again");
        expect(readPrivate(lobby)?.contestEpoch).toBe(epoch + 1);
        await lobby.playUntil(
            () => readMatch(lobby.world)?.phase === MatchPhase.Playing,
            { maxSeconds: 15 },
        );
        expect(readMatch(lobby.world)).toMatchObject({
            winner: null,
            orange: 0,
            blue: 0,
        });
        for (const page of [ada, bo]) {
            expect(isInputIgnored(page.player)).toBe(false);
            expect((await readPage(page)).isEndShown).toBe(false);
        }
    },
    180_000,
);

it("closes the leader's Play again while a member's seat waits, says for whom, and opens it once the member is back", async () => {
    const { lobby, ada, bo } = await openPrivateMatch();
    await finishFor(lobby, ada, false);
    await bo.drop();
    await lobby.play(1);
    const waiting = await readPage(ada);
    expect(waiting.buttons[0]).toEqual(["Play again", false]);
    expect(waiting.status).toBe("Waiting for Bo to reconnect");
    //  The focus waits on the closed button, never on a way out.
    expect(waiting.focused).toBeNull();
    await bo.rejoin();
    await lobby.play(1);
    const epoch = readPrivate(lobby)?.contestEpoch ?? -1;
    const ready = await readPage(ada, {
        label: "Play again",
        settle: () => lobby.play(1),
    });
    expect(ready.buttons[0]).toEqual(["Play again", true]);
    expect(ready.status).toBe("");
    expect(readPrivate(lobby)?.contestEpoch).toBe(epoch + 1);
}, 180_000);
