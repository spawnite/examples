// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type * as Engine from "@spawnite/engine";
import type { DrawnPose, Entity, World } from "@spawnite/engine";
import { useImperativeHandle, type Ref } from "react";
import { MathUtils, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    LessonId,
    LessonTrait,
    PracticeActivity,
} from "../../../src/practice/activity";

import { MatchPhase } from "../../../src/rules/matchState";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { CarCamera } from "../../../src/views/camera/CarCamera";
import { placeEndCamera } from "../../../src/views/camera/endCamera";

//  The mounted camera from one frame to the next through an ordinary
//  point's pause: the real component, its frame callback and its eye, over
//  a page whose car, ball, scorer and match record are set by hand.

const page = vi.hoisted(() => ({
    isHome: false,
    isShowroom: false,
    lensDegrees: 0,
    lesson: null as LessonId | null,
    beat: 0,
    seconds: 0,
    frames: 0,
    record: {} as Record<string, unknown>,
    isBallHidden: false,
    drawnAt: {} as Record<string, { x: number; y: number; z: number }>,
    facing: { x: 0, y: 0, z: 0, w: 1 },
    eye: [0, 0, 0] as number[],
    target: [0, 0, 0] as number[],
}));
/** An entity that stands for `name`'s, whose traits all read `record`. */
const stand = vi.hoisted(
    () => (name: string, record: object) =>
        ({ name, get: () => record }) as unknown as Entity,
);
const car = vi.hoisted(() => ({ get: () => ({}) }));

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof Engine>()),
    useWorld: () => ({}),
    useWorldRead: (read: () => boolean) => read(),
    useCamera: ({ fieldOfView }: Engine.CameraRigOptions) => {
        page.lensDegrees = fieldOfView?.degrees ?? 0;
        return { ref: () => undefined };
    },
    useAction: () => undefined,
    useActionHeld: () => false,
    isMotionReduced: () => false,
    useSettings: {
        getState: () => ({ invertLook: false, gamepadLookSensitivity: 1 }),
    },
    readGamepadLook: () => ({ x: 0, y: 0 }),
    findViewTargetEntity: () => car,
    readDrawnPose: (_: World, entity: { name?: string }, pose: DrawnPose) => {
        const at = page.drawnAt[entity.name ?? "car"];
        if (!at) return false;
        pose.position.copy(at);
        pose.rotation.copy(page.facing);
        return true;
    },
    readGameSeconds: () => page.seconds,
    readTeleportCount: () => 0,
    readTickRate: () => 60,
    readTrait: () => undefined,
    readDrawnFlight: () => undefined,
}));
//  The controls the camera hands its eye and target to, kept as numbers.
vi.mock("@react-three/drei", () => ({
    CameraControlsImpl: { ACTION: { NONE: 0 } },
    CameraControls: ({ ref }: { ref: Ref<unknown> }) => {
        useImperativeHandle(ref, () => ({
            setLookAt: (...at: number[]) => {
                page.frames += 1;
                page.eye = at.slice(0, 3);
                page.target = at.slice(3, 6);
            },
            update: () => undefined,
        }));
        return null;
    },
}));
vi.mock("../../../src/rules/matchState", async (original) => ({
    ...(await original<typeof import("../../../src/rules/matchState")>()),
    readMatch: () => page.record,
}));
vi.mock("../../../src/tuning/tuning", async (original) => ({
    ...(await original<typeof import("../../../src/tuning/tuning")>()),
    readTuning: () => tuningDefaults,
}));
vi.mock("../../../src/ball/ball", async (original) => {
    //  One ball for the whole match, as the room keeps it.
    const ball = stand("ball", { radius: tuningDefaults.ballRadius });
    return {
        ...(await original<typeof import("../../../src/ball/ball")>()),
        findBall: () => ball,
    };
});
vi.mock("../../../src/views/effects/pointBall", async (original) => ({
    ...(await original<
        typeof import("../../../src/views/effects/pointBall")
    >()),
    isPageBallHidden: () => page.isBallHidden,
}));
vi.mock("../../../src/car/court", async (original) => ({
    ...(await original<typeof import("../../../src/car/court")>()),
    readCarCourt: () => null,
}));
//  The scorer, whom a view that turns to a point's scorer finds here.
vi.mock("../../../src/rules/rally", async (original) => ({
    ...(await original<typeof import("../../../src/rules/rally")>()),
    readSeatedCars: () => [{ car: stand("scorer", {}), side: Side.Orange }],
}));
vi.mock("../../../src/rules/stats", async (original) => ({
    ...(await original<typeof import("../../../src/rules/stats")>()),
    readStatsId: () => "bot",
    readRowPlayer: (row: string) => row,
}));
vi.mock("../../../src/hud/teams", async (original) => ({
    ...(await original<typeof import("../../../src/hud/teams")>()),
    readCarMatchName: () => "Kai",
}));
vi.mock("../../../src/views/car/carBodyDev", async (original) => ({
    ...(await original<typeof import("../../../src/views/car/carBodyDev")>()),
    readDrawnBody: () => "rally-buggy",
}));
//  The shots that take the camera from the chase: none does in play.
vi.mock("../../../src/views/camera/lobbyCamera", async (original) => ({
    ...(await original<
        typeof import("../../../src/views/camera/lobbyCamera")
    >()),
    coverLobbyCamera: () => false,
    createLobbyCameraHold: () => ({ isShown: false }),
    isLobbyHome: () => page.isHome,
    readPageHome: () => ({ isHome: false, isEndShown: true }),
    placeLobbyCamera: () => false,
}));
vi.mock("../../../src/views/camera/privateStageCamera", () => ({
    createStageCameraHold: () => ({ isShown: false }),
    isPrivateStage: () => false,
    placePrivateStageCamera: () => false,
    stageLens: { degrees: 40, min: 40, max: 40, fixed: true },
}));
vi.mock("../../../src/views/camera/endCamera", () => ({
    createEndShot: () => ({
        frame: null,
        chase: { eye: new Vector3(), target: new Vector3() },
    }),
    placeEndCamera: vi.fn(() => null),
    releaseEndLens: () => undefined,
}));
vi.mock("../../../src/practice/activity", async (original) => ({
    ...(await original<typeof import("../../../src/practice/activity")>()),
    findPracticeActivity: () => ({
        get: (trait: unknown) =>
            trait === LessonTrait
                ? { lessonId: page.lesson, beat: page.beat }
                : {
                      activity: page.lesson
                          ? PracticeActivity.Lesson
                          : PracticeActivity.Open,
                  },
    }),
}));
vi.mock("../../../src/lobby/useLobbyMenu", () => ({
    useIsPrivateLeaverOnMenu: () => false,
}));
vi.mock("../../../src/hud/carPreview/showroomState", () => ({
    useShowroom: (read: (state: object) => unknown) =>
        read({
            isShown: page.isShowroom,
            setup: { fieldOfViewDegrees: 26 },
        }),
}));
vi.mock("../../../src/hud/carPreview/studioOpening", () => ({
    commitStudioCamera: () => undefined,
    isStudioOpening: () => false,
}));
vi.mock("../../../src/views/camera/heldShot", () => ({
    createHeldShot: () => ({ isHeld: false, isReleased: false }),
    placeHeldShot: () => null,
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    vi.unstubAllGlobals();
    page.lesson = null;
    page.beat = 0;
    page.isBallHidden = false;
    page.isHome = false;
    page.isShowroom = false;
});

it("fits the studio only while the Garage covers Home at 32:9", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    page.isHome = true;
    renderer = await create(<CarCamera />, { width: 3840, height: 1080 });
    expect(page.lensDegrees).toBe(56);
    page.isShowroom = true;
    await renderer.update(<CarCamera />);
    // The studio's 26 degrees fitted to its original 2.4:1 width.
    expect(page.lensDegrees).toBeCloseTo(17.715, 3);
    page.isShowroom = false;
    await renderer.update(<CarCamera />);
    expect(page.lensDegrees).toBe(56);
});

/** The eye's metres from the car and the degrees the view heads, this frame. */
function readView() {
    const [x = 0, y = 0, z = 0] = page.eye;
    const [toX = 0, , toZ = 0] = page.target;
    const position = page.drawnAt.car;
    if (!position) throw new Error("No car pose.");
    const { x: carX, y: carY, z: carZ } = position;
    return {
        metres: Math.hypot(x - carX, y - carY, z - carZ),
        degrees: MathUtils.radToDeg(Math.atan2(toZ - z, toX - x)),
    };
}

/** Mounts the camera as an ordinary point lands and plays its whole pause at
 *  60 frames a second, the car facing the dead ball and the scorer at rest
 *  off to one side. Returns each frame's view. */
async function playPause() {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    car.get = () => ({ rotation: page.facing, isGrounded: false });
    page.facing = new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        -Math.PI / 2,
    );
    page.drawnAt = {
        car: { x: -20, y: 0.17, z: 0 },
        ball: { x: -10, y: tuningDefaults.ballRadius, z: 0 },
        scorer: { x: -14, y: 0.17, z: 12 },
    };
    page.record = {
        phase: MatchPhase.Point,
        phaseAtSeconds: 0,
        winner: null,
        pointSide: Side.Orange,
        pointScorerName: "Kai",
        pointScorerPlayerId: "",
        pointEffectKey: "",
    };
    page.frames = 0;
    page.seconds = 0;
    const mounted = await create(<CarCamera />);
    renderer = mounted;
    const frames = Math.round(tuningDefaults.betweenPointsSeconds * 60);
    const views: ReturnType<typeof readView>[] = [];
    for (let frame = 0; frame < frames; frame++) {
        page.seconds = frame / 60;
        await act(() => mounted.advanceFrames(1, 1 / 60));
        views.push(readView());
    }
    //  Every frame placed the camera, so a still view is the camera's own.
    expect(page.frames).toBeGreaterThanOrEqual(frames);
    expect(placeEndCamera).not.toHaveBeenCalled();
    return { views, mounted };
}

describe("the player's camera in a lesson", () => {
    it("ignores a parked ball on the empty court and resumes tracking it when play begins", async () => {
        page.lesson = LessonId.Flip;
        const { mounted } = await playPause();
        page.record.phase = MatchPhase.Playing;
        page.drawnAt.ball = { x: -20, y: 1, z: 12 };
        await act(() => mounted.advanceFrames(120, 1 / 60));
        expect(readView().degrees).toBeCloseTo(0, 2);
        page.beat = 1;
        await act(() => mounted.advanceFrames(120, 1 / 60));
        expect(readView().degrees).toBeCloseTo(90, 2);
    });

    it.each([LessonId.Lift, LessonId.Smash, LessonId.Set])(
        "keeps the same view as open play in %s",
        async (lesson) => {
            const { mounted } = await playPause();
            page.record.phase = MatchPhase.Playing;
            page.drawnAt.ball = { x: -18.8, y: 7, z: 0 };
            await act(() => mounted.advanceFrames(120, 1 / 60));
            const eye = [...page.eye];
            const target = [...page.target];
            page.lesson = lesson;
            page.beat = lesson === LessonId.Set ? 1 : 0;
            await act(() => mounted.advanceFrames(120, 1 / 60));
            expect(page.eye).toEqual(eye);
            expect(page.target).toEqual(target);
        },
    );
});

/** The most `values` differ by. */
const readSpan = (values: number[]) =>
    Math.max(...values) - Math.min(...values);

describe("the ball camera through an ordinary point's pause", () => {
    it("keeps its distance from a car at rest", async () => {
        const { views } = await playPause();
        expect(readSpan(views.map(({ metres }) => metres))).toBeLessThan(0.01);
    });

    it("keeps its heading, wherever the scorer stands", async () => {
        const { views } = await playPause();
        expect(readSpan(views.map(({ degrees }) => degrees))).toBeLessThan(0.1);
    });

    it("stays on the impact while the hidden ball hops past the car, then takes the served ball", async () => {
        const { mounted } = await playPause();
        const before = readView();
        page.isBallHidden = true;
        //  The dead ball runs on past the car's side and comes to rest
        //  behind it, as the room keeps it hopping.
        for (let x = -10; x >= -28; x -= 0.2) {
            page.drawnAt.ball = { x, y: tuningDefaults.ballRadius, z: 2 };
            await act(() => mounted.advanceFrames(1, 1 / 60));
            expect(readView().degrees).toBeCloseTo(before.degrees, 1);
        }
        page.isBallHidden = false;
        page.record.phase = MatchPhase.Playing;
        page.drawnAt.ball = { x: -20, y: 3, z: 12 };
        await act(() => mounted.advanceFrames(120, 1 / 60));
        expect(readView().degrees).toBeCloseTo(90, 1);
    });

    it("still follows the car", async () => {
        const { mounted } = await playPause();
        const [before = 0] = page.eye;
        page.drawnAt.car = { x: -17, y: 0.17, z: 0 };
        await act(() => mounted.advanceFrames(1, 1 / 60));
        expect((page.eye[0] ?? 0) - before).toBeCloseTo(3, 0);
    });
});
