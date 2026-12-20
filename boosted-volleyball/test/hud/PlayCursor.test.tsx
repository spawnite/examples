// @vitest-environment jsdom
import * as engine from "@spawnite/engine";
import {
    addTrait,
    createGameWorld,
    requireAuthority,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { isChatHintShown, readChatLook } from "../../src/hud/MatchChat";
import { isLocalDriver, PlayCursor } from "../../src/hud/PlayCursor";
import { LobbyTrait, LobbyView } from "../../src/lobby/lobbyRecord";
import { ArrivalTrait } from "../../src/lobby/matchRoom";
import {
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
} from "../../src/lobby/matchRoomRecord";
import {
    FlightCourseTrait,
    LessonTrait,
    PracticeActivity,
    PracticeActivityTrait,
    PracticePhase,
} from "../../src/practice/activity";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../src/rules/matchState";
import { Side, SideTrait } from "../../src/rules/sides";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function mountCourt() {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const car = world.spawn(CarTrait);
    const player = addPlayer(world, { name: "Ada", controlled: car });
    const referee = world.spawn(RefereeTrait, MatchTrait);
    const capture = vi.spyOn(engine, "useCapturedCursor");
    const tree = () => (
        <engine.WorldProvider world={world}>
            <PlayCursor />
        </engine.WorldProvider>
    );
    const view = render(tree());
    function check(active: boolean) {
        capture.mockClear();
        view.rerender(tree());
        expect(capture).toHaveBeenLastCalledWith(active);
    }
    return { world, player, car, referee, check };
}

it("requests capture only for a seated driver in a playing room", () => {
    const { world, player, car, referee, check } = mountCourt();
    const room = world.spawn(MatchRoomTrait);
    referee.set(MatchTrait, { phase: MatchPhase.Countdown });
    check(false);
    car.add(SideTrait);
    check(false);
    room.set(MatchRoomTrait, {
        ...newMatchRoom(),
        phase: MatchRoomPhase.Playing,
    });
    check(true);
    referee.set(MatchTrait, { phase: MatchPhase.Playing });
    check(true);
    car.remove(SideTrait);
    check(false);
    car.add(SideTrait);
    addTrait(requireAuthority(world), player, ArrivalTrait, {
        isLeaving: true,
    });
    check(false);
});

it.each([Side.Orange, Side.Blue])(
    "keeps capture through the winning point and frees the cursor at the verdict on %s",
    (side) => {
        const { car, referee, check } = mountCourt();
        car.add(SideTrait({ side }));
        referee.set(MatchTrait, {
            phase: MatchPhase.Point,
            winner: Side.Orange,
        });
        check(true);
        referee.set(MatchTrait, { phase: MatchPhase.Over });
        check(false);
        referee.set(MatchTrait, { phaseAtSeconds: -10 });
        check(false);
        //  A rematch starts with its count.
        referee.set(MatchTrait, { phase: MatchPhase.Countdown, winner: null });
        check(true);
    },
);

it("requests capture during practice between the menu and the next card", () => {
    const { world, check } = mountCourt();
    const lobby = world.spawn(LobbyTrait);
    check(false);
    lobby.set(LobbyTrait, { view: LobbyView.Practice });
    check(true);
    const record = world.spawn(
        PracticeActivityTrait({ activity: PracticeActivity.FlightCourse }),
        FlightCourseTrait,
    );
    check(true);
    record.set(FlightCourseTrait, { phase: PracticePhase.Result });
    check(true);
    record.add(LessonTrait);
    record.set(PracticeActivityTrait, { activity: PracticeActivity.Lesson });
    check(true);
    //  The car drives on through each rep's result, the last one's too.
    record.set(LessonTrait, { phase: PracticePhase.Result });
    check(true);
    record.set(LessonTrait, { phase: PracticePhase.Running });
    check(true);
    //  The finish card, then the way home and to the first match.
    record.set(LessonTrait, { phase: PracticePhase.Result, endsAtTick: 90 });
    check(false);
    lobby.set(LobbyTrait, { view: LobbyView.Menu });
    check(false);
    record.set(PracticeActivityTrait, { activity: PracticeActivity.Open });
    check(false);
    lobby.set(LobbyTrait, { view: LobbyView.PrivateSetup });
    check(false);
});

//  The browser grants the lock only on the next press after Resume, so a
//  press over the chat's corner has to reach the court until then.
it.each([
    { state: "a driver on a desktop", isDriving: true, isCoarse: false },
    { state: "a menu on a desktop", isDriving: false, isCoarse: false },
    { state: "a driver on a phone", isDriving: true, isCoarse: true },
])(
    "lets the pointer through the unfocused chat to the court only for a driver on a desktop: $state",
    ({ isDriving, isCoarse }) => {
        const look = readChatLook({ isDriving, isCoarse }).split(" ");
        const passes = isDriving && !isCoarse;

        expect(look.includes("[&_input:not(:focus)]:pointer-events-none")).toBe(
            passes,
        );
        expect(
            look.includes("[&:not(:focus-within)_button]:pointer-events-none"),
        ).toBe(passes);
    },
);

it("lets a driver's press through the chat between points and through a lesson's result, and no press under the finish card", () => {
    const { world, car, referee } = mountCourt();
    car.add(SideTrait);
    for (const phase of [
        MatchPhase.Countdown,
        MatchPhase.Playing,
        MatchPhase.Point,
    ]) {
        referee.set(MatchTrait, { phase });
        expect([phase, isLocalDriver(world)]).toEqual([phase, true]);
    }
    referee.set(MatchTrait, { phase: MatchPhase.Off });
    world.spawn(LobbyTrait({ view: LobbyView.Practice }));
    const record = world.spawn(
        PracticeActivityTrait({ activity: PracticeActivity.Lesson }),
        LessonTrait({ phase: PracticePhase.Result }),
    );
    expect(isLocalDriver(world)).toBe(true);
    record.set(LessonTrait, { endsAtTick: 90 });
    expect(isLocalDriver(world)).toBe(false);
});

it.each([
    { isLive: false, isOnCourse: false, isPad: false, isShown: true },
    { isLive: true, isOnCourse: false, isPad: false, isShown: false },
    { isLive: false, isOnCourse: true, isPad: false, isShown: false },
    //  The chat has no pad button, so a pad shows no key for it.
    { isLive: false, isOnCourse: false, isPad: true, isShown: false },
])(
    "shows the chat's idle hint off a live rally, off the flight course and with no pad in hand: live $isLive, course $isOnCourse, pad $isPad",
    ({ isLive, isOnCourse, isPad, isShown }) => {
        expect(isChatHintShown({ isLive, isOnCourse, isPad })).toBe(isShown);
    },
);
