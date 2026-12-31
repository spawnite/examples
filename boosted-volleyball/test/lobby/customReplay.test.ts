// @vitest-environment node
import { setTimeout } from "node:timers/promises";
import { act, cleanup, fireEvent, render } from "@testing-library/react/pure";
import { WorldProvider } from "@spawnite/engine";
import {
    CommandStatus,
    isInputIgnored,
    readControlled,
    readGameSeconds,
    readTrait,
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
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { useResultsFooter } from "../../src/hud/MatchEnd";
import { EndActions } from "../../src/hud/results/EndActions";
import { handOffMilliseconds } from "../../src/hud/results/footerPress";
import {
    findLobby,
    LobbyTrait,
    LobbyView,
    lobbies,
} from "../../src/lobby/lobby";
import {
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { Side, SideTrait } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { referenceJump } from "../car/simulate";

//  A custom match's replay as its leader lives it: one page mounted from
//  the result on, a friend who drops and comes back under it, and Jump and
//  Boost held from the last rally until after the next GO!.

let room: TestRoom | undefined;
let close: (() => void) | undefined;
afterEach(async () => {
    close?.();
    close = undefined;
    await room?.close();
    room = undefined;
});

const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };

async function expectAccepted(
    lobby: TestRoom,
    result: ReturnType<typeof sendCommand>,
) {
    expect((await lobby.playUntil(result)).status).toBe(CommandStatus.Accepted);
}

async function openMatch() {
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        seed: 1,
        roomId: requireRoomId("private-custom-replay"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
    });
    room = lobby;
    const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
    const bo = await lobby.joinPage({ name: "Bo", link, seed: 2 });
    await lobby.play(0.5);
    for (const command of [
        () =>
            sendCommand(ada.world, lobbies.commands.openPrivateMatchSetup, {}),
        () =>
            sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                botSkill: PrivateBotSkill.Rookie,
                expectedEpoch: readEpoch(lobby),
            }),
    ])
        await expectAccepted(lobby, command());
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Playing,
        { maxSeconds: 15 },
    );
    return { lobby, ada, bo };
}

const readEpoch = (lobby: TestRoom) =>
    findLobby(lobby.world)?.get(PrivateMatchTrait)?.contestEpoch ?? -1;
const readView = (lobby: TestRoom) =>
    findLobby(lobby.world)?.get(LobbyTrait)?.view;

function readCar(lobby: TestRoom, page: TestPage) {
    const car = readControlled(lobby.world, page.player, CarTrait)[0];
    const state = car && readTrait(car, CarTrait);
    if (!state) throw new Error("No car.");
    return { state, side: car.get(SideTrait)?.side };
}

/** `page`'s results, mounted once and kept. */
function mountResults(lobby: TestRoom, page: TestPage) {
    const restore = globalJsdom();
    const { container } = render(
        createElement(
            WorldProvider,
            { world: page.world },
            createElement(() =>
                createElement(
                    "div",
                    { className: "ss-res" },
                    createElement(EndActions, useResultsFooter()),
                ),
            ),
        ),
    );
    close = () => {
        cleanup();
        restore();
    };
    const buttons = () =>
        Array.from(
            container.querySelectorAll<HTMLButtonElement>(
                ".ss-res-buttons button",
            ),
        );
    const readLabel = (element: Element | null | undefined) =>
        element?.querySelector(".ss-k-label, .ss-k-main-label")?.textContent ??
        null;
    return {
        readButtons: () =>
            buttons().map((each) => [readLabel(each), !each.disabled]),
        readFocused: () =>
            document.activeElement?.matches("button")
                ? readLabel(document.activeElement)
                : null,
        readParked: () => readLabel(container.querySelector(".is-parked")),
        /** Select on whatever holds the focus, with the browser's click. */
        select() {
            const target = document.activeElement ?? document.body;
            act(() => {
                const isOn = fireEvent.keyDown(target, { code: "Enter" });
                if (isOn && target.matches("button")) target.click();
                fireEvent.keyUp(target, { code: "Enter" });
            });
        },
        /** Plays the room in short slices, the page drawing between them. */
        async play(seconds: number) {
            for (let left = seconds; left > 0; left -= 0.1)
                await act(() => lobby.play(0.1));
        },
    };
}

it("keeps Play again through a friend's drop and return on one mounted page, then frees a held Jump and Boost at the next GO! alone", async () => {
    const { lobby, ada, bo } = await openMatch();
    const held = { jump: true, boost: true };
    let holding: Parameters<typeof holdControls>[1] = held;
    ada.onStep(() => holdControls(ada, holding));
    const winner = readCar(lobby, ada).side ?? Side.Orange;
    await lobby.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        setTrait(step, match, MatchTrait, {
            phase: MatchPhase.Point,
            phaseAtSeconds: readGameSeconds(step),
            winner,
            orange: winner === Side.Orange ? 7 : 4,
            blue: winner === Side.Orange ? 4 : 7,
        });
    });
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Over,
    );
    await lobby.play(tuningDefaults.celebrationSeconds + 0.5);
    const epoch = readEpoch(lobby);

    const results = mountResults(lobby, ada);
    await setTimeout(handOffMilliseconds + 50);
    expect(results.readFocused()).toBe("Play again");
    await bo.drop();
    await results.play(0.5);
    expect(results.readButtons()).toEqual([
        ["Play again", false],
        ["Back to setup", true],
        ["Back to lobby", true],
    ]);
    expect(results.readParked()).toBe("Play again");
    expect(results.readFocused()).not.toBe("Back to setup");
    //  A Select meant for Play again goes nowhere.
    results.select();
    await results.play(0.5);
    expect(readView(lobby)).toBe(LobbyView.Match);
    expect(readEpoch(lobby)).toBe(epoch);

    await bo.rejoin();
    await results.play(0.5);
    expect(results.readFocused()).toBe("Play again");
    //  Nothing pressed it for the player.
    await results.play(1);
    expect(readEpoch(lobby)).toBe(epoch);
    expect(readMatch(lobby.world)?.phase).toBe(MatchPhase.Over);
    results.select();
    await results.play(0.5);
    expect(readEpoch(lobby)).toBe(epoch + 1);

    //  Both people play on, at 0 to 0, and the held keys wait for GO!.
    await lobby.playUntil(
        () => readMatch(lobby.world)?.phase === MatchPhase.Countdown,
    );
    expect(readMatch(lobby.world)).toMatchObject({
        winner: null,
        orange: 0,
        blue: 0,
    });
    for (const { player } of [ada, bo])
        expect(isInputIgnored(player)).toBe(false);
    // At 8 m/s the car is still airborne three seconds after GO!
    // Use the jump that lands before the second press below.
    await lobby.runAuthoritativeSystem((step) => {
        const tuning = findTuningEntity(step.world);
        if (!tuning) throw new Error("No tuning.");
        setTrait(step, tuning, TuningTrait, referenceJump);
    });
    await lobby.play(0.2);
    const from = readCar(lobby, ada).state.centre.clone();
    const readRise = () => readCar(lobby, ada).state.centre.y - from.y;
    let counted = 0;
    for (;;) {
        const { state } = readCar(lobby, ada);
        if (readMatch(lobby.world)?.phase !== MatchPhase.Countdown) break;
        //  The step that ends the count may already be GO!'s.
        if (counted > 0)
            expect(state.centre.distanceTo(from)).toBeLessThan(0.1);
        expect(counted).toBeLessThan(60 * 10);
        counted++;
        await lobby.play(1 / 60);
        if (readMatch(lobby.world)?.phase === MatchPhase.Countdown)
            expect(readCar(lobby, ada).state.isBoosting).toBe(false);
    }
    expect(counted).toBeGreaterThan(60);
    //  GO!: the held boost fires and the held jump leaves the sand once.
    let jumps = 0;
    let isUp = false;
    let hasBoosted = false;
    const follow = async (seconds: number) => {
        for (let tick = 0; tick < seconds * 60; tick++) {
            await lobby.play(1 / 60);
            hasBoosted ||= readCar(lobby, ada).state.isBoosting;
            const rise = readRise();
            if (rise > 0.3 && !isUp) jumps++;
            if (rise > 0.3) isUp = true;
            else if (rise < 0.1) isUp = false;
        }
    };
    await follow(0.5);
    expect(hasBoosted).toBe(true);
    expect(jumps).toBe(1);
    //  The boost let go, so the car comes down; the jump still held does
    //  not jump again.
    holding = { jump: true };
    await follow(2.5);
    expect(jumps).toBe(1);
    expect(isUp).toBe(false);
    //  A new press does.
    holding = {};
    await follow(0.2);
    holding = { jump: true };
    await follow(0.5);
    expect(jumps).toBe(2);
}, 240_000);
