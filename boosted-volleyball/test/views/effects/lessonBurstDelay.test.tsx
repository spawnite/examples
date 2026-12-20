// @vitest-environment node
import { useFrame } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    FlightTrait,
    readControlled,
    readDrawnFlight,
    readFlight,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    type Entity,
} from "@spawnite/engine/core";
import { Texture } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { findBall } from "../../../src/ball/ball";
import { pressSet } from "../../../src/ball/set";
import { CarTrait } from "../../../src/car/car";
import { LessonId, RepReason } from "../../../src/practice/activity";
import { BounceSurface } from "../../../src/sound/bounce";
import { playPointCue } from "../../../src/sound/courtSounds";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { isPageBallHidden } from "../../../src/views/effects/pointBall";
import { PointEffects } from "../../../src/views/effects/PointEffects";
import { useBallBounces } from "../../../src/views/ball/useBallBounces";
import { openLessonRoom, type LessonRoom } from "../../practice/lessonRoom";

//  Kai's smash over a real link. Kai's car is beside the ball and the
//  player's is far from it, so the page draws the ball behind its own
//  clock, and the burst has to wait for the ball the player sees.

//  Node paints no canvas, so the cards' sprites are blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => {
    const blank = new Texture();
    return { readFireLick: () => blank, readGreyFireLick: () => blank };
});
vi.mock("../../../src/sound/courtSounds", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/sound/courtSounds")
    >()),
    preloadPointCues: () => undefined,
    playPointCue: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
    playPointCrowd: vi.fn(),
}));

let play: LessonRoom | undefined;
let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    await play?.room.close();
    play = undefined;
    vi.mocked(playPointCue).mockClear();
    vi.unstubAllGlobals();
});

/** Reports each bounce off the sand that `BallViews` would give its dust
 *  and thud: one the drawn ball reached while in view. */
function SandBounces({ ball, onBounce }: { ball: Entity; onBounce(): void }) {
    const takeBounces = useBallBounces(ball);
    useFrame(() => {
        const world = play?.page.world;
        if (!world) return;
        const isHidden = isPageBallHidden(world, ball);
        for (const { surface } of takeBounces(
            readDrawnFlight(world, ball)?.atSeconds,
        ))
            if (surface === BounceSurface.Sand && !isHidden) onBounce();
    });
    return null;
}

it.each([80, 150])(
    "bursts Kai's smash once as the drawn ball lands, and keeps it hidden until the drawn ball is held again, at %i ms",
    { timeout: 120_000 },
    async (latency) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const opened = await openLessonRoom({ latency });
        play = opened;
        const { room, page } = opened;
        const { world } = page;
        await opened.start(LessonId.Set);
        await room.play(0.5);
        const ball = findBall(world);
        const ada = readLocalPlayer(world);
        if (!ball || !ada) throw new Error("No page ball or player.");
        const onBounce = vi.fn();
        const mounted = await create(
            <WorldProvider world={world}>
                <PointEffects />
                <SandBounces ball={ball} onBounce={onBounce} />
            </WorldProvider>,
        );
        renderer = mounted;
        const readShown = () => {
            const drawn = readDrawnFlight(world, ball);
            const flight = readTrait(ball, FlightTrait);
            const now = readGameSeconds(world);
            if (!drawn || !flight) throw new Error("No drawn ball.");
            return {
                now,
                drawnAt: drawn.atSeconds,
                height: drawn.position.y,
                launchedAt: flight.atSeconds,
                isHeld: flight.held,
                landedAt:
                    readFlight(world, ball, { atSeconds: now })
                        ?.landedAtSeconds ?? null,
                isHidden: isPageBallHidden(world, ball),
                cues: vi.mocked(playPointCue).mock.calls.length,
                bounces: onBounce.mock.calls.length,
            };
        };
        /** Plays the page frame by frame until `isDone`. */
        const playFrames = async (
            isDone: (shown: ReturnType<typeof readShown>) => boolean,
            maxSeconds: number,
        ) => {
            for (let frame = 0; frame < maxSeconds * 60; frame++) {
                await act(() => room.play(1 / 60));
                await act(() => mounted.advanceFrames(1, 1 / 60));
                const shown = readShown();
                if (isDone(shown)) return shown;
            }
            throw new Error(`Not reached within ${maxSeconds} s.`);
        };
        //  The set, pressed a metre short as the page sees it, then a stop.
        const ballX = opened.readBall().position.x;
        opened.drive(() => ({ throttle: 1 }));
        await room.playUntil(
            () =>
                (readControlled(world, ada, CarTrait)[0]?.get(CarTrait)?.centre
                    .x ?? -Infinity) >
                ballX - 1,
            { maxSeconds: 4 },
        );
        pressSet(world);
        opened.drive(null);
        const landed = await playFrames(({ landedAt }) => landedAt !== null, 9);
        //  The draw trails the page's clock here, or this proves nothing.
        expect(landed.now - landed.drawnAt).toBeGreaterThan(0.05);
        const burst =
            landed.cues > 0
                ? landed
                : await playFrames(({ cues }) => cues > 0, 1);
        const { landedAt } = burst;
        if (landedAt === null) throw new Error("The landing went.");
        expect(burst.drawnAt).toBeGreaterThanOrEqual(landedAt - 1e-6);
        expect(burst.drawnAt).toBeLessThan(landedAt + 0.05);
        expect(burst.height).toBeLessThan(tuningDefaults.ballRadius + 0.05);
        const hidden = await playFrames(({ isHidden }) => isHidden, 0.2);
        //  Its landing's dust and thud came before the fan took it.
        expect(hidden.bounces).toBe(1);
        expect(opened.lesson().reason).toBe(RepReason.Handoff);
        //  Hidden on every frame that still draws the dead ball, then the
        //  next step's held ball in view.
        let shownDead = 0;
        const next = await playFrames((shown) => {
            const isDead = !(shown.isHeld && shown.drawnAt >= shown.launchedAt);
            if (isDead && !shown.isHidden) shownDead++;
            return !isDead;
        }, 8);
        expect(shownDead).toBe(0);
        expect(next.isHidden).toBe(false);
        expect(next.cues).toBe(1);
        expect(next.bounces).toBe(1);
    },
);
