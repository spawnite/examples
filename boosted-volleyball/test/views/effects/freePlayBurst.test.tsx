// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readPlayerId,
    sendCommand,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { Mesh, Texture } from "three";
import { afterEach, describe, expect, vi } from "vitest";
import { findBall, launchBall } from "../../../src/ball/ball";
import { CarTrait, resetCar } from "../../../src/car/car";
import { game } from "../../../src/game";
import {
    findPracticeActivity,
    LessonId,
    readActivityStamp,
    readPracticeActivity,
} from "../../../src/practice/activity";
import { writeSession } from "../../../src/practice/activityRoom";
import { lobbies } from "../../../src/lobby/lobby";
import { findLobby } from "../../../src/lobby/lobbyRecord";
import { DrillKind, drills, readDrillKind } from "../../../src/practice/drills";
import { room } from "../../../src/room";
import { findSideAt } from "../../../src/rules/sides";
import { playPointCrowd, playPointCue } from "../../../src/sound/courtSounds";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    pointEffects,
    PointEffectName,
} from "../../../src/views/effects/pointEffectDefinitions";
import { findOpenDrill } from "../../../src/views/effects/freePlayPoint";
import { isPageBallHidden } from "../../../src/views/effects/pointBall";
import { PointEffects } from "../../../src/views/effects/PointEffects";
import { startShot, writeDriverInput } from "../../practice/firstInput";

//  Practice's point from the room's own result to the burst on the page:
//  the drill judges a ball that lands on either sand, the page's handler
//  of that result plays the sand fan where it came down and takes the
//  ball, as a match's point does, and a player who leaves practice inside
//  the fan's life ends it.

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
    vi.unstubAllGlobals();
});

/** Free play in Ada's lobby, and the point's effects mounted on the
 *  world. */
async function openFreePlay(createTestWorld: CreateTestWorld) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    //  A party's own lobby, where Play takes a player.
    const made = createTestWorld({
        plugins: game.plugins,
        room,
        kind: "lobby",
    });
    const player = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    //  Practice from the lobby's menu, as a player reaches free play.
    expect(findLobby(made.world)).toBeDefined();
    const practice = sendCommand(made.world, lobbies.commands.practice, {});
    made.step(3);
    expect((await practice).status).toBe(CommandStatus.Accepted);
    expect(readDrillKind(made.world)).toBe(DrillKind.FreePlay);
    renderer = await create(
        <WorldProvider world={made.world}>
            <PointEffects />
        </WorldProvider>,
    );
    const mounted = renderer;
    /** A tick of the room and a frame of the page, which drains the
     *  tick's events as the page's frame loop does. */
    const play = async (ticks: number) => {
        for (let tick = 0; tick < ticks; tick++) {
            made.step();
            drainEvents(made.world);
            await act(() => mounted.advanceFrames(1, 1 / 60));
        }
    };
    return { ...made, player, car, play };
}

/** A ball from over the near half, touched by Ada as the room stamps a
 *  real hit, at `speedX` towards the net: the default's return lands on
 *  the far sand. */
function sendReturn(
    made: Awaited<ReturnType<typeof openFreePlay>>,
    speedX = 6,
) {
    runAuthoritativeSystemForTest(made, (step) => {
        resetCar(step, made.car, { x: -25, z: 12, yaw: 0 });
        launchBall(step, {
            position: { x: -3, y: 7, z: 0 },
            velocity: { x: speedX, y: 3, z: 0 },
        });
        const record = findPracticeActivity(step.world);
        if (!record) throw new Error("No practice record.");
        writeSession(step, {
            record,
            change: {
                hitPlayerId: readPlayerId(made.player),
                hitSide: findSideAt(-3),
            },
        });
    });
}

/** Where the ball came down, once it has. */
function readLanding(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const landedAt = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    })?.landedAtSeconds;
    if (landedAt === null || landedAt === undefined) return null;
    return readFlight(world, ball, { atSeconds: landedAt })?.position ?? null;
}

/** Plays until the point's cue sounds, the burst's first frame. */
async function playToBurst(made: Awaited<ReturnType<typeof openFreePlay>>) {
    for (let tick = 0; tick < 600; tick++) {
        await made.play(1);
        if (vi.mocked(playPointCue).mock.calls.length > 0) return;
    }
    throw new Error("No burst played.");
}

function readShownMeshes() {
    return (
        renderer?.scene
            .findAll((node) => node.instance instanceof Mesh)
            .map((node): unknown => node.instance)
            .filter(
                (instance): instance is Mesh =>
                    instance instanceof Mesh && instance.visible,
            ) ?? []
    );
}

async function openDrill(createTestWorld: CreateTestWorld, drill: DrillKind) {
    const made = await openFreePlay(createTestWorld);
    const started = sendCommand(made.world, drills.commands.startDrill, {
        ...readActivityStamp(made.world),
        drill,
    });
    await made.play(3);
    expect((await started).status).toBe(CommandStatus.Accepted);
    expect(readDrillKind(made.world)).toBe(drill);
    if (drill === DrillKind.Serve) {
        const ball = findBall(made.world);
        if (!ball) throw new Error("No ball.");
        const isHeld = () =>
            readFlight(made.world, ball, {
                atSeconds: readGameSeconds(made.world),
            })?.isHeld;
        expect(isHeld()).toBe(true);
        for (let tick = 0; tick < 180 && isHeld(); tick++)
            writeDriverInput(made, made.car, "throttle", 1);
        expect(isHeld()).toBe(false);
        writeDriverInput(made, made.car, "throttle", 0);
    } else startShot(made, made.car);
    return made;
}

describe("practice's burst on the page", () => {
    it.for([
        { drill: DrillKind.Dig, shot: "untouched" },
        { drill: DrillKind.WallRead, shot: "untouched" },
        { drill: DrillKind.Serve, shot: "throttle" },
        { drill: DrillKind.FreePlay, shot: "far", speedX: 6, sign: 1 },
        { drill: DrillKind.FreePlay, shot: "near", speedX: -4, sign: -1 },
    ])(
        "plays one fan at the $drill landing and takes the ball until the next try ($shot)",
        {
            timeout: 60_000,
        },
        async ({ drill, speedX, sign }, { createTestWorld }) => {
            const made =
                drill === DrillKind.FreePlay
                    ? await openFreePlay(createTestWorld)
                    : await openDrill(createTestWorld, drill);
            if (drill === DrillKind.FreePlay) sendReturn(made, speedX);
            const { repEpoch } = readPracticeActivity(made.world);
            await playToBurst(made);
            await made.play(6);
            const landing = readLanding(made.world);
            if (!landing) throw new Error("The ball never landed.");
            if (sign !== undefined) expect(Math.sign(landing.x)).toBe(sign);
            const ball = findBall(made.world);
            if (!ball) throw new Error("No ball.");
            expect(isPageBallHidden(made.world, ball)).toBe(true);
            expect(playPointCue).toHaveBeenCalledTimes(1);
            expect(playPointCue).toHaveBeenCalledWith(
                pointEffects[PointEffectName.SandFan].sound,
                expect.objectContaining({
                    x: landing.x,
                    z: landing.z,
                    //  No verdict follows, so the effect has the whole pause.
                    pauseSeconds: tuningDefaults.betweenPointsSeconds,
                }),
            );
            //  The stands sit out practice.
            expect(playPointCrowd).not.toHaveBeenCalled();
            const shown = readShownMeshes();
            expect(shown.length).toBeGreaterThan(0);
            for (const mesh of shown) {
                expect(Math.abs(mesh.position.x - landing.x)).toBeLessThan(3);
                expect(Math.abs(mesh.position.z - landing.z)).toBeLessThan(3);
            }
            expect(readPracticeActivity(made.world).repEpoch).toBe(repEpoch);
            for (
                let tick = 0;
                tick < 120 &&
                readPracticeActivity(made.world).repEpoch === repEpoch;
                tick++
            )
                await made.play(1);
            expect(readPracticeActivity(made.world).repEpoch).toBeGreaterThan(
                repEpoch,
            );
            expect(readLanding(made.world)).toBeNull();
            expect(isPageBallHidden(made.world, ball)).toBe(false);
            //  The next feed releases the ball while the last grains fall.
            expect(readShownMeshes().length).toBeGreaterThan(0);
            await made.play(24);
            expect(cueSound.stop).not.toHaveBeenCalled();
            expect(playPointCue).toHaveBeenCalledTimes(1);
        },
    );

    it.for([DrillKind.Hang, DrillKind.Smash])(
        "leaves the held %s target visible",
        async (drill, { createTestWorld }) => {
            const made = await openDrill(createTestWorld, drill);
            await made.play(120);
            const ball = findBall(made.world);
            if (!ball) throw new Error("No ball.");
            expect(
                readFlight(made.world, ball, {
                    atSeconds: readGameSeconds(made.world),
                })?.isHeld,
            ).toBe(true);
            expect(isPageBallHidden(made.world, ball)).toBe(false);
            expect(playPointCue).not.toHaveBeenCalled();
        },
    );

    it("stops the fan when stepping to another shot of the same drill", async ({
        createTestWorld,
    }) => {
        const made = await openDrill(createTestWorld, DrillKind.Dig);
        await playToBurst(made);
        await made.play(6);
        expect(readShownMeshes().length).toBeGreaterThan(0);
        const shot = sendCommand(made.world, drills.commands.stepShot, {
            ...readActivityStamp(made.world),
            expectedEpoch: readPracticeActivity(made.world).repEpoch,
            direction: "next",
        });
        await made.play(3);
        expect((await shot).status).toBe(CommandStatus.Accepted);
        expect(readShownMeshes()).toEqual([]);
        expect(cueSound.stop).toHaveBeenCalledTimes(1);
    });

    it.for([
        {
            name: "a player resets the ball",
            leave: (world: World) =>
                sendCommand(
                    world,
                    drills.commands.resetDrill,
                    readActivityStamp(world),
                ),
        },
        {
            name: "a drill starts",
            leave: (world: World) =>
                sendCommand(world, drills.commands.startDrill, {
                    ...readActivityStamp(world),
                    drill: DrillKind.Dig,
                }),
        },
        {
            name: "a lesson starts",
            leave: (world: World) =>
                sendCommand(world, drills.commands.startLesson, {
                    ...readActivityStamp(world),
                    lessonId: LessonId.Flip,
                }),
        },
        {
            name: "the lobby menu opens",
            leave: (world: World) =>
                sendCommand(world, lobbies.commands.backToMenu, {}),
        },
    ])(
        "ends the Free Play burst when $name",
        { timeout: 60_000 },
        async ({ leave }, { createTestWorld }) => {
            const made = await openFreePlay(createTestWorld);
            sendReturn(made);
            await playToBurst(made);
            await made.play(6);
            expect(readShownMeshes().length).toBeGreaterThan(0);
            const { repEpoch } = readPracticeActivity(made.world);
            const left = leave(made.world);
            //  To the tick that leaves free play, and its frame.
            for (
                let tick = 0;
                tick < 30 && findOpenDrill(made.world)?.repEpoch === repEpoch;
                tick++
            )
                await made.play(1);
            expect((await left).status).toBe(CommandStatus.Accepted);
            //  The first frame out draws nothing of the fan, well inside
            //  its 1.1 s, and its cue's sound has stopped.
            expect(readShownMeshes()).toEqual([]);
            expect(cueSound.stop).toHaveBeenCalledTimes(1);
        },
    );
});
