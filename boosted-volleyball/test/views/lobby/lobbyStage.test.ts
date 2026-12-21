// @vitest-environment node
import {
    createTransform,
    readTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine";
import { it as worldTest } from "@spawnite/engine/testing";
import {
    Box3,
    MathUtils,
    Matrix4,
    PerspectiveCamera,
    Quaternion,
    Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { CarTrait, facingBlueYaw } from "../../../src/car/car";
import {
    readRest,
    readWheelTravel,
    type CarCourt,
} from "../../../src/car/sprung";
import { buildArenaSurface } from "../../../src/arena/surface";
import { Side } from "../../../src/rules/sides";
import models from "../../../src/models.json";
import { flagFeet } from "../../../src/views/venue/FestivalFlags";
import { carBody } from "../../../src/views/car/carBodies";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { measureGround } from "../../../src/arena/coast";
import {
    addStageSway,
    deckHeight,
    followPracticeCamera,
    homeStage,
    isRearPlacement,
    placeOnSlot,
    readCourtPose,
    readLineup,
    readPracticeOffset,
    practiceStep,
    readStageInvite,
    readStageInvites,
    readStageMatrix,
    type StageSlot,
} from "../../../src/views/lobby/lobbyStage";
import { buildParkingBays } from "../../../src/views/lobby/ParkingBays";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import { readTagFoot, tagRadius } from "../../../src/views/lobby/stagePlates";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import {
    createLobbyCameraHold,
    placeLobbyCamera,
    readHomeLensDegrees,
} from "../../../src/views/camera/lobbyCamera";

//  The home's stage on the beach: every slot on level sand, the own car
//  large in the menus' lower right, and each friend's car clear of it and
//  of the mode column.

//  A test world draws no car for the page's player to own.
const page = vi.hoisted(() => ({ own: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (load) => ({
    ...(await load<typeof import("@spawnite/engine")>()),
    findViewTargetEntity: () => page.own,
}));

/** Use the same horizontal field at 16:9 as the home camera. */
function readLens(aspect = 16 / 9) {
    const across = MathUtils.degToRad(readHomeLensDegrees(aspect));
    const camera = new PerspectiveCamera(
        MathUtils.radToDeg(
            2 *
                Math.atan(
                    Math.tan(across / 2) / (16 / 9) / Math.min(1, aspect),
                ),
        ),
        aspect,
        0.1,
        500,
    );
    camera.position.copy(homeStage.eye);
    camera.lookAt(homeStage.target);
    camera.updateMatrixWorld();
    return camera;
}

/** Where a car on `slot` lands on the screen: its box's corners,
 *  projected, -1 to 1 each way. */
function readScreenBox(slot: StageSlot, camera = readLens()) {
    const turn = new Matrix4().makeRotationY(
        MathUtils.degToRad(slot.yawDegrees),
    );
    //  The stock car's model box, its wheels on the sand.
    const { min, max } = models[carBody].bounds;
    const box = new Box3();
    for (const x of [min[0], max[0]])
        for (const y of [0, max[1] - min[1]])
            for (const z of [min[2], max[2]]) {
                const corner = new Vector3(x, y, z)
                    .applyMatrix4(turn)
                    .add(new Vector3(slot.x, 0, slot.z))
                    .project(camera);
                box.expandByPoint(corner);
            }
    return box;
}

/** Where a car's name tag stands on the screen: about 160 of the frame's
 *  1920 across and 50 high, hanging from its point on the sand. */
function readTagBox(slot: StageSlot, camera = readLens()) {
    const rear = slot === readLineup(4, camera.aspect)[3];
    const foot = readTagFoot(slot, {
        eye: homeStage.eye,
        out: new Vector3(),
        rear,
        own: slot === readLineup(4, camera.aspect)[0],
    }).project(camera);
    const halfWidth = 160 / Math.max(1920, 1080 * camera.aspect);
    if (rear) foot.y += 100 / 1080;
    return new Box3(
        new Vector3(foot.x - halfWidth, foot.y - 100 / 1080, 0),
        new Vector3(foot.x + halfWidth, foot.y, 0),
    );
}

/** A box fills the air above the hood, where the next car can stand.
 * Project the model's outline from the same pose the stage draws. */
function readOutline(slot: StageSlot, camera: PerspectiveCamera) {
    const { hullPoints } = models[carBody];
    const rest = readRest(tuningDefaults);
    const turn = new Matrix4().makeRotationY(
        MathUtils.degToRad(slot.yawDegrees),
    );
    const origin = new Vector3(
        slot.x,
        rest.height + deckHeight + 0.008,
        slot.z,
    );
    return Array.from({ length: hullPoints.length / 3 }, (_, index) =>
        new Vector3()
            .fromArray(hullPoints, index * 3)
            .applyQuaternion(rest.attitude)
            .applyMatrix4(turn)
            .add(origin)
            .project(camera)
            .multiply(new Vector3(camera.aspect, 1, 0)),
    );
}

/** A visible gap along any one axis separates the whole pair. */
function areApart(first: Vector3[], second: Vector3[]) {
    for (let step = 0; step < 16; step++) {
        const radians = (Math.PI * step) / 16;
        const axis = new Vector3(Math.cos(radians), Math.sin(radians), 0);
        const project = (point: Vector3) => point.dot(axis);
        const a = first.map(project);
        const b = second.map(project);
        if (Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a))
            return true;
    }
    return false;
}

describe("the home stage", () => {
    worldTest.for([
        { width: 1019, height: 1266 },
        { width: 1024, height: 768 },
        { width: 1056, height: 660 },
        { width: 1280, height: 720 },
        { width: 1920, height: 1080 },
        { width: 2520, height: 1080 },
        { width: 3440, height: 1440 },
        { width: 1920, height: 720 },
        { width: 3840, height: 1080 },
    ])(
        "clears the menu and separates tires at $width by $height",
        ({ width, height }, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = readLens(width / height);
            const shot = createLobbyShot();
            const four = readLineup(4, camera.aspect);
            const bays = buildParkingBays(four, 4);
            const positions = bays.getAttribute("position");
            const point = new Vector3();
            expect(four[0]).toBe(homeStage.lineups[0][0]);
            const unit = Math.min(width / 1920, height / 1080);
            const menuEdge = width / 2 - (960 - 48 - 500) * unit;
            const pixel = (ndc: number) => ((ndc + 1) * width) / 2;
            placeLobbyCamera(
                world,
                createLobbyCameraHold(),
                {
                    frameHeight: unit * 1080,
                    deltaSeconds: 1 / 60,
                    isLeaverHome: false,
                    isStill: false,
                },
                shot,
            );
            camera.position.copy(shot.eye);
            camera.lookAt(shot.target);
            camera.updateMatrixWorld();
            let nearEdge = 0;
            let left = width;
            let right = 0;
            for (let vertex = 0; vertex < positions.count; vertex++) {
                point.fromBufferAttribute(positions, vertex).project(camera);
                if (
                    positions.getX(vertex) < four[0].x + 1 &&
                    positions.getY(vertex) >= 0
                ) {
                    nearEdge = Math.max(nearEdge, ((1 - point.y) * height) / 2);
                }
                left = Math.min(left, pixel(point.x));
                right = Math.max(right, pixel(point.x));
            }
            expect(left).toBeGreaterThan(menuEdge);
            expect(right).toBeLessThan(width);
            const boxes = four.map((slot) => readScreenBox(slot, camera));
            const outlines = four.map((slot) => readOutline(slot, camera));
            // Clear the entire front tire.
            for (const box of boxes) {
                expect(pixel(box.min.x) - menuEdge).toBeGreaterThanOrEqual(12);
                expect(pixel(box.max.x)).toBeLessThan(width);
                expect(((1 - box.max.y) * height) / 2).toBeGreaterThan(
                    72 * unit,
                );
            }
            const tags = four.map((slot) => readTagBox(slot, camera));
            // Both the tag text and party marks have a minimum pixel
            // size. Leave room for the whole tag above the bottom row.
            const stripTop =
                height / 2 + (540 - 44 - 24) * unit - Math.max(28, 34 * unit);
            const tagFoot = ((1 - tags[0].max.y) * height) / 2;
            expect(tagFoot).toBeGreaterThan(nearEdge);
            expect(tagFoot + Math.max(42, 50 * unit)).toBeLessThan(
                stripTop - 5,
            );
            for (const [i, outline] of outlines.entries()) {
                for (const other of outlines.slice(i + 1))
                    expect(areApart(outline, other)).toBe(true);
                const tag = tags[i];
                expect(pixel(tag.min.x)).toBeGreaterThan(menuEdge);
                for (const other of tags.slice(i + 1))
                    expect(tag.intersectsBox(other)).toBe(false);
            }
            bays.dispose();
        },
    );

    //  The party strip, the top bar and the tags stop shrinking at their
    //  type floor, so on a short window they need more of the frame. Each
    //  height comes from the styles: the tag's padding, gap and two lines at
    //  1.5 line height, the strip's padding and marks, and a touch screen's
    //  taller bar. The rear tag keeps its rank and state on one line. A
    //  practicing friend's rear tag stands on the sand with no car, 23 units
    //  above its spot.
    worldTest.for([
        { width: 640, height: 360 },
        { width: 800, height: 450 },
        { width: 960, height: 540 },
        { width: 1280, height: 720 },
        { width: 1920, height: 1080 },
        { width: 3440, height: 1440 },
        { width: 960, height: 360 },
        { width: 1280, height: 360 },
        { width: 1920, height: 360 },
        { width: 1920, height: 720 },
        { width: 3268, height: 919 },
        { width: 3840, height: 1080 },
        { width: 4320, height: 1080 },
    ])(
        "keeps the full party's tags between the top bar and the strip at $width by $height",
        ({ width, height }, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = readLens(width / height);
            const shot = createLobbyShot();
            const unit = Math.min(width / 1920, height / 1080);
            const lineup = readLineup(4, camera.aspect);
            const tagHeight =
                10 * unit +
                1.5 * (Math.max(14, 15 * unit) + Math.max(12, 13 * unit));
            const practiceRise = 23 * unit;
            const stripTop =
                height / 2 + (540 - 44 - 24) * unit - Math.max(28, 34 * unit);
            const barBottom = Math.max(64, 72 * unit);
            const toPixels = (point: Vector3) =>
                ((1 - point.project(camera).y) * height) / 2;
            placeLobbyCamera(
                world,
                createLobbyCameraHold(),
                {
                    frameHeight: unit * 1080,
                    deltaSeconds: 1 / 60,
                    isLeaverHome: false,
                    isStill: false,
                },
                shot,
            );
            camera.position.copy(shot.eye);
            camera.lookAt(shot.target);
            camera.updateMatrixWorld();
            const tagTop =
                ((1 - readTagBox(lineup[0], camera).max.y) * height) / 2;
            expect(stripTop - (tagTop + tagHeight)).toBeGreaterThan(4);
            const rearFoot = readTagFoot(lineup[3], {
                eye: homeStage.eye,
                out: new Vector3(),
                rear: true,
            });
            expect(toPixels(rearFoot) - tagHeight - barBottom).toBeGreaterThan(
                8,
            );
            const practiceSpot = new Vector3(lineup[3].x, 0.03, lineup[3].z);
            expect(
                toPixels(practiceSpot) - practiceRise - tagHeight - barBottom,
            ).toBeGreaterThan(8);
        },
    );

    worldTest(
        "stops lifting the lineup below a 360-pixel frame",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const aimAt = (frameHeight: number) => {
                const shot = createLobbyShot();
                placeLobbyCamera(
                    world,
                    createLobbyCameraHold(),
                    {
                        frameHeight,
                        deltaSeconds: 1 / 60,
                        isLeaverHome: false,
                        isStill: true,
                    },
                    shot,
                );
                return shot.target.y;
            };
            expect(aimAt(320)).toBe(aimAt(360));
            expect(aimAt(360)).toBeLessThan(aimAt(380));
        },
    );

    it.each([16 / 9, 3440 / 1440, 1019 / 1266])(
        "keeps the player still as only the first friend follows the Practice camera at %f",
        (aspect) => {
            const slots = readLineup(4, aspect);
            for (const [share, shift] of [
                [0, 0],
                [0.5, -0.32],
                [1, -0.64],
            ]) {
                const eyeX = homeStage.eye.x + practiceStep.x * share;
                const offsets = slots.map((slot) =>
                    readPracticeOffset(slot, eyeX),
                );
                expect(offsets[1]).toBeCloseTo(shift);
                expect([offsets[0], offsets[2], offsets[3]]).toEqual([0, 0, 0]);
            }
        },
    );

    worldTest.for([16 / 9, 3440 / 1440, 1019 / 1266, 32 / 9, 48 / 9])(
        "frames the local car beside the Practice cards immediately with reduced motion at aspect %f",
        (aspect, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const lens = {
                frameHeight: 1080 * Math.min(1, aspect / (16 / 9)),
                deltaSeconds: 1 / 60,
                isLeaverHome: false,
                isStill: true,
            };
            const hold = createLobbyCameraHold();
            const home = createLobbyShot();
            const training = createLobbyShot();
            try {
                useHomePage.getState().setPage(HomePage.Modes);
                placeLobbyCamera(world, hold, lens, home);
                useHomePage.getState().setPage(HomePage.Training);
                placeLobbyCamera(world, hold, lens, training);
                expect(training.eye.x).toBeLessThan(home.eye.x);
                const camera = readLens(aspect);
                camera.position.copy(training.eye);
                camera.lookAt(training.target);
                camera.updateMatrixWorld();
                // Keep the lineup low in the shot. The grid covers the two
                // friends on the left, with the local car beside it.
                const outlines: Vector3[][] = [];
                for (const [index, slot] of readLineup(4, aspect).entries()) {
                    const offset = readPracticeOffset(slot, training.eye.x);
                    const outline = readOutline(
                        { ...slot, z: slot.z + offset },
                        camera,
                    );
                    for (const other of outlines)
                        expect(areApart(outline, other)).toBe(true);
                    outlines.push(outline);
                    const top = Math.max(...outline.map((point) => point.y));
                    const bottom = Math.min(...outline.map((point) => point.y));
                    const unit = Math.min(1, aspect / (16 / 9));
                    expect(top).toBeLessThan((-346 / 1080) * unit);
                    expect(bottom).toBeGreaterThan(-0.8 * unit);
                    if (index === 0) {
                        // The 1248-wide grid starts 48 pixels from the left.
                        // Leave the car beside it at the original one-fifth width.
                        const box = new Box3().setFromPoints(outline);
                        const scale = (16 / 9) * unit;
                        expect(box.min.x).toBeGreaterThan((336 / 960) * scale);
                        expect(box.max.x).toBeLessThan(scale);
                        expect(
                            (box.max.x - box.min.x) / (2 * scale),
                        ).toBeCloseTo(0.2, 1);
                    }
                }
            } finally {
                useHomePage.getState().setPage(HomePage.Modes);
            }
        },
    );

    worldTest.for([360, 1080])(
        "keeps the same centered view through Practice and back at 32:9, %i high",
        (frameHeight, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = readLens(32 / 9);
            const references = [readLens(16 / 9), readLens(2.4)];
            const hold = createLobbyCameraHold();
            const shot = createLobbyShot();
            const own = readLineup(4, camera.aspect)[0];
            const projectCar = (view: PerspectiveCamera) => {
                view.position.copy(shot.eye);
                view.lookAt(shot.target);
                view.updateMatrixWorld();
                return new Box3().setFromPoints(readOutline(own, view));
            };
            try {
                for (const destination of [
                    HomePage.Modes,
                    HomePage.Training,
                    HomePage.Modes,
                ]) {
                    useHomePage.getState().setPage(destination);
                    for (let frame = 0; frame <= 30; frame++) {
                        placeLobbyCamera(
                            world,
                            hold,
                            {
                                frameHeight,
                                deltaSeconds: 1 / 60,
                                isLeaverHome: false,
                                isStill: false,
                            },
                            shot,
                        );
                        const box = projectCar(camera);
                        expect(box.max.x).toBeLessThan(16 / 9);
                        expect(box.min.y).toBeGreaterThan(-1);
                        for (const reference of references) {
                            const expected = projectCar(reference);
                            expect(box.max.x).toBeCloseTo(expected.max.x, 6);
                            expect(box.min.y).toBeCloseTo(expected.min.y, 6);
                        }
                    }
                }
            } finally {
                useHomePage.getState().setPage(HomePage.Modes);
            }
        },
    );

    worldTest(
        "keeps the four banners clear of the right car on Home and Practice",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = readLens();
            const shot = createLobbyShot();
            const point = new Vector3();
            try {
                for (const page of [HomePage.Modes, HomePage.Training]) {
                    useHomePage.getState().setPage(page);
                    placeLobbyCamera(
                        world,
                        createLobbyCameraHold(),
                        {
                            frameHeight: 1080,
                            deltaSeconds: 1 / 60,
                            isLeaverHome: false,
                            isStill: false,
                        },
                        shot,
                    );
                    camera.position.copy(shot.eye);
                    camera.lookAt(shot.target);
                    camera.updateMatrixWorld();
                    let right = -1;
                    for (let i = 0; i < flagFeet.length; i += 3) {
                        point.fromArray(flagFeet, i).project(camera);
                        right = Math.max(right, point.x);
                    }
                    const rightCar = readScreenBox(
                        readLineup(4, camera.aspect)[2],
                        camera,
                    );
                    expect(right).toBeLessThan(rightCar.min.x);
                }
            } finally {
                useHomePage.getState().setPage(HomePage.Modes);
            }
        },
    );

    it.each(
        homeStage.lineups.flatMap((lineup, size) =>
            lineup.map((slot, index) => ({ slot, size: size + 1, index })),
        ),
    )("stands slot $index of a lobby of $size on level sand", ({ slot }) => {
        expect(
            measureGround(readArenaNumbers(tuningDefaults), slot.x, slot.z),
        ).toBe(0);
    });

    worldTest(
        "keeps every parked car in place as Invite moves to the next slot and disappears at four",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            for (const size of [1, 2, 3, 4]) {
                world.spawn(
                    CarTrait(),
                    TransformTrait(
                        createTransform({ position: new Vector3(0, 0, size) }),
                    ),
                );
                for (const aspect of [
                    4 / 3,
                    16 / 10,
                    16 / 9,
                    21 / 9,
                    3440 / 1440,
                ]) {
                    const full = readLineup(4, aspect);
                    expect(readLineup(size, aspect)).toEqual(
                        full.slice(0, size),
                    );
                    expect(readStageInvite(world, size, aspect)).toBe(
                        size === 4 ? null : full[size],
                    );
                }
            }
        },
    );

    worldTest.for([
        { aspect: 16 / 9, size: 1 },
        { aspect: 2000 / 993, size: 1 },
        { aspect: 2000 / 993, size: 2 },
        { aspect: 3440 / 1440, size: 4 },
    ])(
        "stands a lobby of $size in its slots at $aspect wherever the room holds the cars",
        ({ aspect, size }, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            // Off the menu's spots: rolled ahead, turned, and spread apart.
            const cars = Array.from({ length: size }, (_, index) =>
                world.spawn(
                    CarTrait(),
                    TransformTrait(
                        createTransform({
                            position: new Vector3(-12.4, 0.17, index * 5 - 0.3),
                            rotation: new Quaternion().setFromAxisAngle(
                                new Vector3(0, 1, 0),
                                facingBlueYaw + 0.4 - index,
                            ),
                        }),
                    ),
                ),
            );
            page.own = cars.at(-1);
            try {
                // The player's own slot comes first, then the friends'.
                const order = [page.own, ...cars.slice(0, -1)];
                for (const [index, slot] of readLineup(
                    size,
                    aspect,
                ).entries()) {
                    const car = order[index];
                    const stage = car && readStageMatrix(world, car, 1, aspect);
                    const at = car && readTrait(car, TransformTrait);
                    if (!stage || !at) throw new Error("No car in the slot.");
                    const stood = at.position.clone().applyMatrix4(stage);
                    expect(stood.x).toBeCloseTo(slot.x);
                    expect(stood.y).toBeCloseTo(0.17);
                    expect(stood.z).toBeCloseTo(slot.z);
                    const nose = new Vector3(0, 0, -1)
                        .applyQuaternion(at.rotation)
                        .transformDirection(stage);
                    expect(
                        MathUtils.radToDeg(Math.atan2(-nose.x, -nose.z)),
                    ).toBeCloseTo(slot.yawDegrees);
                }
                expect(readStageInvite(world, 1, aspect)).toBe(
                    size === 4 ? null : readLineup(4, aspect)[size],
                );
                //  Every free spot up to four invites, none moved.
                expect(readStageInvites(world, 1, aspect)).toEqual(
                    readLineup(4, aspect).slice(size),
                );
            } finally {
                page.own = undefined;
            }
        },
    );

    // A held playtest keeps one clock time while the page joins the room
    // again, so the player's car can arrive or change within a frame.
    worldTest(
        "moves the player's car to the nearest deck when the page learns which car it is on a held frame",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const aspect = 16 / 9;
            const lineup = readLineup(4, aspect);
            const cars = lineup.map((_, index) =>
                world.spawn(
                    CarTrait(),
                    TransformTrait(
                        createTransform({
                            position: new Vector3(-12, 0.17, index * 3),
                        }),
                    ),
                ),
            );
            const readStage = (car: Entity) => {
                const stage = readStageMatrix(world, car, 9, aspect);
                if (!stage) throw new Error("No car in the slot.");
                return stage;
            };
            /** Each car's slot in the lineup, by where it is drawn. */
            const readSlots = () =>
                cars.map((car) => {
                    const stage = readStage(car);
                    const at = readTrait(car, TransformTrait);
                    if (!at) throw new Error("The car has no pose.");
                    const stood = at.position.clone().applyMatrix4(stage);
                    const slot = lineup.findIndex(
                        ({ x, z }) =>
                            Math.hypot(stood.x - x, stood.z - z) < 1e-6,
                    );
                    expect(isRearPlacement(stage)).toBe(slot === 3);
                    return slot;
                });
            try {
                // No car is the player's yet: the nearest deck waits, so
                // the fourth car has no deck.
                expect(readStageMatrix(world, cars[3], 9, aspect)).toBeNull();
                page.own = cars[2];
                expect(readSlots()).toEqual([1, 2, 0, 3]);
                page.own = cars[0];
                expect(readSlots()).toEqual([0, 1, 2, 3]);

                // The tag reads the matrix its car was drawn with, the
                // Practice camera's shift included.
                const friend = readStage(cars[1]);
                const homeZ = friend.elements[14];
                followPracticeCamera(friend, homeStage.eye.x + practiceStep.x);
                expect(readStage(cars[1])).toBe(friend);
                expect(friend.elements[14]).toBeCloseTo(homeZ - 0.64);
            } finally {
                page.own = undefined;
            }
        },
    );

    it("frames the local car across the middle of Home with room underneath for its name", () => {
        const slot = homeStage.lineups[0][0];
        const car = readScreenBox(slot);
        expect(car.max.y).toBeGreaterThan(0);
        expect(car.min.y).toBeLessThan(0);
        expect(readTagBox(slot).min.y).toBeGreaterThan(-0.8);
    });

    it("leaves the first friend a third as wide as the local car to make room behind it", () => {
        const own = readScreenBox(homeStage.lineups[0][0]);
        const width = (own.max.x - own.min.x) / 2;
        const friend = readScreenBox(homeStage.lineups[1][1]);
        expect(width).toBeGreaterThan(0.38);
        expect((friend.max.x - friend.min.x) / 2).toBeGreaterThan(width / 3);
    });

    it.each(
        homeStage.lineups.map((lineup, size) => ({ lineup, size: size + 1 })),
    )(
        "keeps the rear tag above the gap and the other tags below their cars in a lobby of $size",
        ({ lineup }) => {
            const tags = lineup.map((slot) => readTagBox(slot));
            for (const [index, tag] of tags.entries()) {
                expect(tag.min.x).toBeGreaterThan((2 * 548) / 1920 - 1);
                expect(tag.min.y).toBeGreaterThan(-1);
                const car = readScreenBox(lineup[index]);
                if (index === 3) expect(tag.min.y).toBeGreaterThan(car.max.y);
                else
                    expect(tag.max.y).toBeLessThan((car.min.y + car.max.y) / 2);
                for (const other of tags.slice(index + 1))
                    expect(tag.intersectsBox(other)).toBe(false);
            }
        },
    );

    it("keeps a friend's tag on its arrival ring even when the eye is close", () => {
        const slot = homeStage.lineups[1][1];
        const foot = readTagFoot(slot, {
            eye: new Vector3(slot.x - 2, 0.5, slot.z),
            out: new Vector3(),
        });
        expect(slot.x - foot.x).toBeCloseTo(tagRadius);
    });

    it("hangs a car's tag on the sand at the near edge of its circle, nearer the eye than the car", () => {
        const slot = homeStage.lineups[1][1];
        const foot = readTagFoot(slot, {
            eye: homeStage.eye,
            out: new Vector3(),
        });
        const centre = new Vector3(slot.x, 0, slot.z);
        expect(foot.y).toBeLessThan(0.1);
        expect(
            foot.distanceTo(new Vector3(slot.x, foot.y, slot.z)),
        ).toBeCloseTo(tagRadius);
        expect(foot.distanceTo(homeStage.eye)).toBeLessThan(
            centre.distanceTo(homeStage.eye),
        );
    });

    it("takes a court spot onto its slot, the car's nose turned to the slot's", () => {
        const spot = { x: -14, z: 1.5, yaw: facingBlueYaw };
        const slot = homeStage.lineups[2][2];
        const matrix = placeOnSlot(spot, slot, new Matrix4());
        const moved = new Vector3(spot.x, 0.4, spot.z).applyMatrix4(matrix);
        expect(moved.x).toBeCloseTo(slot.x);
        expect(moved.y).toBeCloseTo(0.4);
        expect(moved.z).toBeCloseTo(slot.z);
        //  The nose, -z turned by the spot's yaw, ends turned by the slot's.
        const nose = new Vector3(0, 0, -1)
            .applyAxisAngle(new Vector3(0, 1, 0), spot.yaw)
            .transformDirection(matrix);
        const expected = new Vector3(0, 0, -1).applyAxisAngle(
            new Vector3(0, 1, 0),
            MathUtils.degToRad(slot.yawDegrees),
        );
        expect(nose.distanceTo(expected)).toBeLessThan(1e-6);
    });

    it("hangs a staged car's wheels as on the court, which it reads at the car's court spot", () => {
        const court: CarCourt = {
            surface: buildArenaSurface(readArenaNumbers(tuningDefaults)),
            side: Side.Orange,
        };
        const rest = readRest(tuningDefaults);
        const spot = { x: -14, z: 0, yaw: facingBlueYaw };
        const onCourt = {
            centre: new Vector3(spot.x, rest.height, spot.z),
            rotation: new Quaternion()
                .setFromAxisAngle(new Vector3(0, 1, 0), spot.yaw)
                .multiply(rest.attitude),
        };
        const matrix = placeOnSlot(
            spot,
            homeStage.lineups[0][0],
            new Matrix4(),
        );
        const drawn = {
            centre: onCourt.centre.clone().applyMatrix4(matrix),
            rotation: new Quaternion()
                .setFromRotationMatrix(matrix)
                .multiply(onCourt.rotation),
        };
        const court0 = readWheelTravel(onCourt, court, []);
        const read = readCourtPose(matrix, drawn, {
            centre: new Vector3(),
            rotation: new Quaternion(),
        });
        const staged = readWheelTravel(read, court, []);
        for (let index = 0; index < court0.length; index++)
            expect(staged[index]).toBeCloseTo(court0[index] ?? NaN, 6);
        //  Read where the stage draws it, the car stands off the court, and
        //  every wheel hangs at its stop.
        expect(readWheelTravel(drawn, court, [])).not.toEqual(court0);
    });

    worldTest.for([HomePage.Modes, HomePage.Training])(
        "holds the shot and deck projections for 26 seconds on %s with motion enabled",
        (destination, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = readLens();
            const hold = createLobbyCameraHold();
            const shot = createLobbyShot();
            const decks = readLineup(4, camera.aspect).map(
                ({ x, z }) => new Vector3(x, deckHeight, z),
            );
            const readFrame = () => {
                placeLobbyCamera(
                    world,
                    hold,
                    {
                        frameHeight: 1080,
                        deltaSeconds: 1 / 60,
                        isLeaverHome: false,
                        isStill: false,
                    },
                    shot,
                );
                camera.position.copy(shot.eye);
                camera.lookAt(shot.target);
                camera.updateMatrixWorld();
                return {
                    eye: shot.eye.clone(),
                    target: shot.target.clone(),
                    points: decks.map((point) => point.clone().project(camera)),
                };
            };
            try {
                useHomePage.getState().setPage(destination);
                const initial = readFrame();
                const eye = homeStage.eye.clone();
                if (destination === HomePage.Training) eye.add(practiceStep);
                expect(initial.eye).toEqual(eye);
                if (destination === HomePage.Modes)
                    expect(initial.target).toEqual(homeStage.target);
                for (let frame = 1; frame <= 26 * 60; frame++)
                    expect(readFrame()).toEqual(initial);
            } finally {
                useHomePage.getState().setPage(HomePage.Modes);
            }
        },
    );

    it("sways a car by under a quarter degree, each car on its own phase", () => {
        const most = Math.PI / 720;
        const turned = (id: number, seconds: number) =>
            addStageSway(new Quaternion(), id, seconds).angleTo(
                new Quaternion(),
            );
        for (let seconds = 0; seconds < 10; seconds += 0.3)
            expect(turned(7, seconds)).toBeLessThanOrEqual(most + 1e-9);
        expect(turned(1, 1.1)).not.toBeCloseTo(turned(2, 1.1), 4);
    });
});
