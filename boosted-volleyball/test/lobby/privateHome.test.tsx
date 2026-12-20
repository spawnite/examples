// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { createGameWorld, readPlayerId } from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { BallTrait, RallyPhase, RallyTrait } from "../../src/ball/ball";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { MatchChat } from "../../src/hud/MatchChat";
import {
    MatchMode,
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../src/rules/matchState";
import { Side, SideTrait } from "../../src/rules/sides";
import { playMoves } from "../../src/sound/courtSounds";
import { resetMusicSession } from "../../src/sound/music";
import { EndBursts } from "../../src/views/effects/EndBursts";
import { EndCards } from "../../src/views/effects/EndCards";
import { CourtSounds } from "../../src/views/court/CourtSounds";

// Listen at the sound and chat outputs, with the real court and contest records.
const page = vi.hoisted(() => ({
    seconds: 0,
    count: vi.fn(),
    crowd: vi.fn(),
    hint: vi.fn(),
    music: vi.fn(),
    move: vi.fn(),
    mark: vi.fn(),
    spawn: vi.fn(),
}));
vi.mock("@spawnite/engine", async (load) => ({
    ...(await load<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children: ReactNode }) => children,
    Panel: () => null,
    useCoarsePointer: () => false,
    useLoading: { getState: () => ({ settled: true }) },
    isSoundReady: () => false,
    readGameSeconds: () => page.seconds,
    playSound: page.move,
    readDrawnPose: () => true,
    useParticles: () => ({ spawn: page.spawn }),
    Music: ({ state }: { state: string | null }) => {
        page.music(state);
        return null;
    },
    Sound: () => {
        page.crowd();
        return null;
    },
    TextChat: ({ idleHint }: { idleHint: ReactNode }) => {
        page.hint(!!idleHint);
        return null;
    },
}));
vi.mock("../../src/hud/home/HintBar", () => ({ useIsPad: () => false }));
vi.mock("../../src/hud/hudClass", () => ({ useHudClass: page.mark }));
vi.mock("../../src/views/effects/courtEffects", async (load) => ({
    ...(await load<typeof import("../../src/views/effects/courtEffects")>()),
    readPointSparks: () => "sparks",
    readEndConfetti: () => "confetti",
}));
vi.mock("../../src/views/effects/endLineUp", async (load) => {
    const { EndBeat } = await import("../../src/rules/celebration");
    return {
        ...(await load<typeof import("../../src/views/effects/endLineUp")>()),
        isLineUpShown: () => true,
        readShownEndBeat: () => ({ beat: EndBeat.Celebration, secondsLeft: 5 }),
    };
});
vi.mock("../../src/sound/courtSounds", async (load) => ({
    ...(await load<typeof import("../../src/sound/courtSounds")>()),
    startCourtSounds: () => undefined,
    playCountCue: page.count,
}));

afterEach(() => {
    page.seconds = 0;
    resetMusicSession();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

it.each([true, false])(
    "follows the party's match only while playing, left = %s",
    async (left) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const world = createGameWorld(game);
        const me = addPlayer(world, { name: "Ada" });
        const other = addPlayer(world, { name: "Bo" });
        world.spawn(
            MatchRoomTrait({
                ...newMatchRoom(),
                mode: MatchMode.Private,
                phase: MatchRoomPhase.Playing,
            }),
        );
        world.spawn(PrivateMatchTrait).set(PrivateMatchTrait, (record) => ({
            ...record,
            leftPlayerIds: [readPlayerId(left ? me : other)],
        }));
        const match = world.spawn(
            MatchTrait({ phase: MatchPhase.Countdown, orange: 1 }),
            RefereeTrait,
        );
        world.spawn(BallTrait, RallyTrait({ phase: RallyPhase.Rally }));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        const view = () => (
            <WorldProvider world={world}>
                <CourtSounds />
                <MatchChat />
                <EndCards />
                <EndBursts />
            </WorldProvider>
        );
        const renderer = await create(view());
        try {
            await act(async () => renderer.advanceFrames(1, 1 / 60));
            expect.soft(page.count).toHaveBeenCalledTimes(left ? 0 : 1);
            // A rematch has no arrival record for the member who left.
            expect
                .soft(page.music)
                .toHaveBeenLastCalledWith(left ? expect.any(String) : null);
            playMoves(world, car, {
                hasJumped: true,
                hasAirJumped: false,
                hasFlipped: false,
                isSetDown: false,
                touchdown: 0,
                isOverSand: false,
            });
            expect.soft(page.move).toHaveBeenCalledTimes(left ? 0 : 1);
            await act(async () => {
                match.set(MatchTrait, { phase: MatchPhase.Playing });
                await renderer.update(view());
            });
            expect.soft(page.hint).toHaveBeenLastCalledWith(left);
            await act(async () => {
                match.set(MatchTrait, {
                    phase: MatchPhase.Over,
                    winner: Side.Orange,
                    lineUpAtSeconds: 0,
                });
                await renderer.update(view());
            });
            expect(page.crowd.mock.calls.length > 0).toBe(!left);
            expect(page.mark).not.toHaveBeenCalled();
            await act(async () => renderer.advanceFrames(1, 1 / 60));
            expect(page.spawn).toHaveBeenCalledTimes(left ? 0 : 2);
            await act(async () => {
                match.set(MatchTrait, {
                    phaseAtSeconds: -6,
                    lineUpAtSeconds: -6,
                });
                car.set(CarTrait, { isGrounded: false });
                await renderer.update(view());
            });
            expect(page.mark).not.toHaveBeenCalled();
            await act(async () => {
                car.set(CarTrait, { isGrounded: true });
                await renderer.update(view());
            });
            // At the start of the push the two name cards would touch.
            expect(page.mark).not.toHaveBeenCalled();
            await act(async () => {
                page.seconds = 1;
                await renderer.update(view());
            });
            expect(page.mark.mock.calls.length > 0).toBe(!left);
        } finally {
            await renderer.unmount();
            world.destroy();
        }
    },
);
