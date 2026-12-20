// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    CommandStatus,
    FlightTrait,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    setTrait,
    type Trait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { Mesh, Texture, Vector3 } from "three";
import { afterEach, expect, vi } from "vitest";
import { findBall, holdBall, launchBall } from "../../../src/ball/ball";
import { game } from "../../../src/game";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
    readActivityStamp,
} from "../../../src/practice/activity";
import { sendLeavePrivateCourt } from "../../../src/practice/courtSender";
import { drills } from "../../../src/practice/drills";
import { room } from "../../../src/room";
import { Side } from "../../../src/rules/sides";
import { playPointCrowd, playPointCue } from "../../../src/sound/courtSounds";
import { isPageBallHidden } from "../../../src/views/effects/pointBall";
import { PointEffects } from "../../../src/views/effects/PointEffects";

//  A lesson's dead ball on the page: wherever it comes down, the sand fan
//  plays there once and takes the ball until the lesson holds it again.

//  Seconds the page draws the ball behind its own clock, as over a link
//  with another player's car near it. At 0 a world with no link draws at
//  its own clock, as the engine answers.
const drawLag = vi.hoisted(() => ({ seconds: 0 }));
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    const readLaggedFlight: typeof core.readDrawnFlight = (world, ball) => {
        if (drawLag.seconds === 0) return core.readDrawnFlight(world, ball);
        const atSeconds = core.readGameSeconds(world) - drawLag.seconds;
        const flown = core.readFlight(world, ball, { atSeconds });
        return (
            flown && { atSeconds, rate: 1, position: flown.position.clone() }
        );
    };
    return { ...core, readDrawnFlight: readLaggedFlight };
});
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
//  Node plays no sound: the point's cue, spied on, and its sound's stop.
const cueSound = vi.hoisted(() => ({
    stop: vi.fn(),
    isPlaying: () => true,
}));
vi.mock("../../../src/sound/courtSounds", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/sound/courtSounds")
    >()),
    preloadPointCues: () => undefined,
    playPointCue: vi.fn(() => cueSound),
    playPointCrowd: vi.fn(),
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    vi.mocked(playPointCue).mockClear();
    vi.mocked(playPointCrowd).mockClear();
    cueSound.stop.mockClear();
    drawLag.seconds = 0;
    vi.unstubAllGlobals();
});

/** The flip's step in Ada's lobby, its ball held, with the point's effects
 *  mounted on the world. */
async function openLesson(createTestWorld: CreateTestWorld) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const made = createTestWorld({
        plugins: game.plugins,
        room,
        kind: "lobby",
    });
    const { world } = made;
    addPlayer(world, { name: "Ada" });
    made.step(3);
    const start = sendCommand(world, drills.commands.startLesson, {
        ...readActivityStamp(world),
        lessonId: LessonId.Flip,
    });
    made.step(3);
    expect((await start).status).toBe(CommandStatus.Accepted);
    const found = findBall(world);
    if (!found) throw new Error("No ball.");
    const ball = found;
    renderer = await create(
        <WorldProvider world={world}>
            <PointEffects />
        </WorldProvider>,
    );
    const mounted = renderer;
    const play = async (ticks: number) => {
        for (let tick = 0; tick < ticks; tick++) {
            made.step();
            drainEvents(world);
            await act(() => mounted.advanceFrames(1, 1 / 60));
        }
    };
    const readBall = () =>
        readFlight(world, ball, { atSeconds: readGameSeconds(world) });
    return {
        ...made,
        ball,
        play,
        readBall,
        isHidden: () => isPageBallHidden(world, ball),
        /** Sends the ball down at `x`, with no player's touch. */
        drop: (x: number) =>
            runAuthoritativeSystemForTest(made, (step) =>
                launchBall(step, {
                    position: { x, y: 3, z: 0 },
                    velocity: { x: 0, y: 0, z: 0 },
                }),
            ),
        hold: () =>
            runAuthoritativeSystemForTest(made, (step) =>
                holdBall(step, { x: -7, y: 2.5, z: 0 }),
            ),
        playToLanding: async () => {
            for (let tick = 0; tick < 300; tick++) {
                await play(1);
                if (readBall()?.landedAtSeconds != null) return;
            }
            throw new Error("The ball never landed.");
        },
    };
}

/** Ticks of a 0.3 s lag, and fewer than it holds. */
const lagSeconds = 0.3;
const withinLag = 12;
const pastLag = 24;

/** The flight as a correction writes it. A game has no call that rewrites
 *  a launch, so the engine's types refuse the write without the cast. */
const correctedFlight = FlightTrait as unknown as Trait;

function countShownCards() {
    return (
        renderer?.scene.findAll(
            ({ instance }) => instance instanceof Mesh && instance.visible,
        ).length ?? 0
    );
}

it.for([
    { half: "far", x: 8, side: Side.Orange },
    { half: "near", x: -8, side: Side.Blue },
])(
    "bursts a lesson's ball once where it lands on the $half sand, and takes it until the next hold",
    { timeout: 60_000 },
    async ({ x, side }, { createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        //  The held ball is the step's own setup.
        await lesson.play(30);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(lesson.isHidden()).toBe(false);
        lesson.drop(x);
        await lesson.playToLanding();
        await lesson.play(8);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        const at = lesson.readBall()?.position;
        expect(vi.mocked(playPointCue).mock.calls[0]?.[1]).toMatchObject({
            side,
            x: at?.x,
            z: at?.z,
        });
        expect(playPointCrowd).not.toHaveBeenCalled();
        expect(countShownCards()).toBeGreaterThan(0);
        expect(lesson.isHidden()).toBe(true);
        //  An untouched ball teaches nothing: the step still runs.
        expect(
            lesson.world.queryFirst(LessonTrait)?.get(LessonTrait)?.phase,
        ).toBe(PracticePhase.Running);
        await lesson.play(90);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(lesson.isHidden()).toBe(true);
        lesson.hold();
        await lesson.play(2);
        expect(lesson.isHidden()).toBe(false);
        lesson.drop(x);
        await lesson.playToLanding();
        await lesson.play(8);
        expect(playPointCue).toHaveBeenCalledTimes(2);
        expect(lesson.isHidden()).toBe(true);
    },
);

it(
    "shows the ball again where the room corrects a landing the page foresaw, and bursts it where it does land",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(8);
        expect(lesson.isHidden()).toBe(true);
        //  The room's word for the same launch: it went up, not down.
        runAuthoritativeSystemForTest(lesson, (step) =>
            setTrait(step, lesson.ball, correctedFlight, {
                velocity: new Vector3(0, 14, 0),
            }),
        );
        await lesson.play(2);
        expect(lesson.readBall()?.landedAtSeconds).toBeNull();
        expect(lesson.isHidden()).toBe(false);
        expect(countShownCards()).toBe(0);
        expect(cueSound.stop).toHaveBeenCalledTimes(1);
        await lesson.playToLanding();
        await lesson.play(8);
        expect(playPointCue).toHaveBeenCalledTimes(2);
        expect(lesson.isHidden()).toBe(true);
    },
);

it(
    "bursts where the ball is drawn landing, not on the page's clock ahead of it, and hides it until the hold is drawn",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        drawLag.seconds = lagSeconds;
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(withinLag);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(lesson.isHidden()).toBe(false);
        await lesson.play(pastLag - withinLag);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(lesson.isHidden()).toBe(true);
        //  The page knows of the hold while it still draws the dead ball.
        lesson.hold();
        await lesson.play(withinLag);
        expect(lesson.isHidden()).toBe(true);
        await lesson.play(pastLag - withinLag);
        expect(lesson.isHidden()).toBe(false);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(pastLag);
        expect(playPointCue).toHaveBeenCalledTimes(2);
        expect(lesson.isHidden()).toBe(true);
    },
);

it(
    "plays nothing for a landing the room takes back before the page draws it",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        drawLag.seconds = lagSeconds;
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(withinLag / 2);
        runAuthoritativeSystemForTest(lesson, (step) =>
            setTrait(step, lesson.ball, correctedFlight, {
                velocity: new Vector3(0, 14, 0),
            }),
        );
        await lesson.play(pastLag);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(lesson.isHidden()).toBe(false);
        await lesson.playToLanding();
        await lesson.play(pastLag);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(lesson.isHidden()).toBe(true);
    },
);

it(
    "plays nothing for a ball reset before the page draws its landing, and bursts the next one",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        drawLag.seconds = lagSeconds;
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(withinLag / 2);
        lesson.hold();
        await lesson.play(pastLag * 2);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(lesson.isHidden()).toBe(false);
        lesson.drop(-8);
        await lesson.playToLanding();
        await lesson.play(pastLag);
        expect(playPointCue).toHaveBeenCalledTimes(1);
    },
);

it.for([
    { word: "counts its launch again", change: { launches: 40 } },
    {
        word: "moves it a little later, with the ball already down",
        change: { velocity: new Vector3(0, 1, 0) },
    },
])(
    "bursts a landing once where the room's word $word",
    { timeout: 60_000 },
    async ({ change }, { createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        lesson.drop(8);
        const launched = readTrait(lesson.ball, FlightTrait);
        await lesson.playToLanding();
        await lesson.play(30);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(launched?.launches).not.toBe(40);
        runAuthoritativeSystemForTest(lesson, (step) =>
            setTrait(step, lesson.ball, correctedFlight, change),
        );
        await lesson.play(30);
        expect(lesson.readBall()?.landedAtSeconds).not.toBeNull();
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(cueSound.stop).not.toHaveBeenCalled();
        expect(lesson.isHidden()).toBe(true);
    },
);

it(
    "stops the burst on the first frame out of the lesson",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const lesson = await openLesson(createTestWorld);
        lesson.drop(8);
        await lesson.playToLanding();
        await lesson.play(8);
        expect(countShownCards()).toBeGreaterThan(0);
        //  A lesson from Home runs on the player's own court, which the
        //  page's Leave quits alone.
        const left = sendLeavePrivateCourt(lesson.world);
        await lesson.play(3);
        expect((await left).status).toBe(CommandStatus.Accepted);
        expect(countShownCards()).toBe(0);
        expect(cueSound.stop).toHaveBeenCalledTimes(1);
        expect(lesson.isHidden()).toBe(false);
    },
);
