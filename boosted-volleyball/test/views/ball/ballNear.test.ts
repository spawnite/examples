// @vitest-environment node
import {
    type Camera,
    Euler,
    MathUtils,
    OrthographicCamera,
    PerspectiveCamera,
    Quaternion,
    Vector2,
    Vector3,
    Vector4,
} from "three";
import { describe, expect, it } from "vitest";
import { carSize } from "../../../src/car/car";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    outlineLeastPixels,
    outlineMostPixels,
    pushOutlinePoint,
    readBallRimShare,
    readBallShown,
    readOutlinePixels,
    rimShownFrom,
    rimWholeFrom,
} from "../../../src/views/ball/ballNear";
import { useCameraSettings } from "../../../src/settings/cameraSettings";

const radius = 1.15;

it("hides the ball while the eye is within its surface and shows it whole further out", () => {
    for (const size of [0.4, 0.9, radius, 1.5]) {
        expect(readBallShown(0, size)).toBe(0);
        expect(readBallShown(size + 0.2, size)).toBe(0);
        const halfway = readBallShown(size * 2.35, size);
        expect(halfway).toBeGreaterThan(0);
        expect(halfway).toBeLessThan(1);
        expect(readBallShown(6, size)).toBe(1);
    }
});

it("is mostly gone by where it spans the frame's height", () => {
    const halfHeight = MathUtils.degToRad(createLens().fov / 2);
    const { distance } = useCameraSettings.getInitialState();
    for (const size of [tuningDefaults.ballRadius, radius])
        expect(
            readBallShown(size / Math.sin(halfHeight), size, distance),
        ).toBeLessThan(0.35);
});

//  The Camera settings' nearest and furthest distance, and the default.
it.for([1.5, 2, 2.85, 5])(
    "shows a ball at rest on the car's roof whole with the camera %s m behind",
    (distance) => {
        const size = tuningDefaults.ballRadius;
        for (const height of [0.4, 1.25, 2.5]) {
            const onRoof = Math.hypot(distance, height - carSize[1] / 2 - size);
            expect(readBallShown(onRoof, size, distance)).toBe(1);
        }
    },
);

it("keeps a ball whole out to a near camera's own distance, though it fills the frame there", () => {
    const size = tuningDefaults.ballRadius;
    const spansFrame =
        size / Math.sin(MathUtils.degToRad(createLens().fov / 2));
    expect(readBallShown(spansFrame, size, 1.5)).toBe(1);
});

/** The ball file's hull, the points its rim is drawn through, at the
 *  file's 0.9 m radius. */
const filePoints = (() => {
    const flat = models.volleyball.hullPoints;
    const points: Vector3[] = [];
    for (let at = 0; at < flat.length; at += 3)
        points.push(new Vector3(flat[at], flat[at + 1], flat[at + 2]));
    return points;
})();
const fileRadius = 0.9;
/** A turn the ball rests at, so no file axis lines up with the lens. */
const turn = new Quaternion().setFromEuler(new Euler(0.4, 1.1, 0.2));

interface Screen {
    width: number;
    height: number;
}
const fullHd: Screen = { width: 1920, height: 1080 };
const ultrawide: Screen = { width: 3840, height: 1080 };

/** The chase camera on `screen`, at a field of view in degrees across a
 *  16:9 screen: 90 by default, 110 the widest the setting gives. A
 *  landscape screen keeps the 16:9 screen's height, as the engine's field
 *  of view conversion does, so a wider one sees more at the sides. */
function createLens(screen = fullHd, across = 90) {
    const half = Math.tan(MathUtils.degToRad(across / 2)) / (16 / 9);
    const camera = new PerspectiveCamera(
        MathUtils.radToDeg(2 * Math.atan(half)),
        screen.width / screen.height,
    );
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

/** An orthographic shot `height` metres tall on a 1080p screen. */
function createFlatLens(height: number) {
    const half = height / 2;
    const aspect = fullHd.width / fullHd.height;
    const camera = new OrthographicCamera(
        -half * aspect,
        half * aspect,
        half,
        -half,
        0.1,
        200,
    );
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

/** The widest and narrowest gap, in pixels of a 1080p screen's height,
 *  between the projected rims of a ball at `centre`, in the camera's
 *  space, and of its outline: the ball file's hull, turned and scaled,
 *  and each of its points pushed as the outline's shader pushes it. Read
 *  along 72 directions on the screen. */
function measureOutline(
    camera: Camera,
    screen: Screen,
    centre: Vector3,
    ballRadius: number,
) {
    const distance = centre.length();
    const pixels = readOutlinePixels({
        distance,
        radius: ballRadius,
        projectionScale: camera.projectionMatrix.elements[5],
        isOrthographic: camera instanceof OrthographicCamera,
    });
    const aspect = screen.width / screen.height;
    const scale = ballRadius / fileRadius;
    //  Screen places in pixels of a 1080p screen's height on both axes.
    const toScreen = (clip: Vector4) =>
        new Vector2(
            ((clip.x / clip.w) * 1080 * aspect) / 2,
            ((clip.y / clip.w) * 1080) / 2,
        );
    const ball: Vector2[] = [];
    const outline: Vector2[] = [];
    for (const point of filePoints) {
        const outward = point.clone().normalize().applyQuaternion(turn);
        const at = point
            .clone()
            .multiplyScalar(scale)
            .applyQuaternion(turn)
            .add(centre);
        const clip = new Vector4(at.x, at.y, at.z, 1).applyMatrix4(
            camera.projectionMatrix,
        );
        const step = new Vector4(
            outward.x,
            outward.y,
            outward.z,
            0,
        ).applyMatrix4(camera.projectionMatrix);
        //  The eye's ray to the point: from the lens's centre, or straight
        //  ahead for an orthographic shot.
        const ray =
            camera instanceof OrthographicCamera
                ? new Vector3(0, 0, -1)
                : at.clone();
        const rimWay = outward.clone().cross(ray);
        const along = new Vector4(rimWay.x, rimWay.y, rimWay.z, 0).applyMatrix4(
            camera.projectionMatrix,
        );
        ball.push(toScreen(clip));
        outline.push(
            toScreen(
                pushOutlinePoint(clip.clone(), step, along, { aspect, pixels }),
            ),
        );
    }
    const rim = (points: Vector2[], way: Vector2) =>
        Math.max(...points.map((point) => point.dot(way)));
    let widest = 0;
    let narrowest = Infinity;
    for (let step = 0; step < 360; step += 5) {
        const angle = MathUtils.degToRad(step);
        const way = new Vector2(Math.cos(angle), Math.sin(angle));
        const gap = rim(outline, way) - rim(ball, way);
        widest = Math.max(widest, gap);
        narrowest = Math.min(narrowest, gap);
    }
    //  Every point of the ball inside the frame, so the pose is one the
    //  player sees whole.
    const halfWidth = (1080 * aspect) / 2;
    const isInFrame = ball.every(
        (point) => Math.abs(point.x) <= halfWidth && Math.abs(point.y) <= 540,
    );
    return { widest, narrowest, pixels, isInFrame };
}

const cap = outlineMostPixels + 0.05;
//  The file's facets narrow the rim's thinnest side a little, most where
//  a wide lens stretches it: 1.93 px for a 2 px rim on a 32:9 screen.
const facetShort = 0.15;
const floor = outlineLeastPixels - facetShort;

describe("the ball's outline on screen", () => {
    it("widens the default ball's edge slightly as the pale rim comes in", () => {
        const projectionScale = createLens().projectionMatrix.elements[5];
        const pixels = (distance: number) =>
            readOutlinePixels({ distance, radius, projectionScale });
        expect(pixels(8)).toBe(2);
        expect(pixels(25)).toBeCloseTo(2.2, 1);
        expect(pixels(rimWholeFrom)).toBe(2);
    });

    it("allows the full width for the largest ball on the narrowest lens", () => {
        const projectionScale = createLens(fullHd, 60).projectionMatrix
            .elements[5];
        const pixels = (distance: number) =>
            readOutlinePixels({ distance, radius: 1.5, projectionScale });
        expect(pixels(8)).toBe(2);
        expect(pixels((rimShownFrom + rimWholeFrom) / 2)).toBeCloseTo(2.5);
        expect(pixels(rimWholeFrom)).toBe(3);
    });

    const poses: [string, Screen, number, Vector3, number][] = [
        [
            "at the near limit, centred",
            fullHd,
            90,
            new Vector3(0, 0, -(radius + 1.2)),
            radius,
        ],
        ["at 5 m, centred", fullHd, 90, new Vector3(0, 0, -5), radius],
        ["at 5 m, off to the side", fullHd, 90, new Vector3(3, 0, -5), radius],
        ["at 8 m, in a corner", fullHd, 90, new Vector3(6, 3, -8), radius],
        ["at 70 m, centred", fullHd, 90, new Vector3(0, 0, -70), radius],
        [
            "at 70 m, off to the side",
            fullHd,
            90,
            new Vector3(36, 0, -Math.sqrt(70 * 70 - 36 * 36)),
            radius,
        ],
        [
            "at the widest lens, near and off to the side",
            fullHd,
            110,
            new Vector3(5, 1, -5),
            radius,
        ],
        [
            "at the widest lens, 70 m in a corner",
            fullHd,
            110,
            new Vector3(53, 20, -41.12177),
            radius,
        ],
        [
            "on a 32:9 screen at the widest lens, 70 m",
            ultrawide,
            110,
            new Vector3(65, 8, -24.718414),
            radius,
        ],
        [
            "for a 0.4 m ball at the widest lens, 6.7 m off axis",
            fullHd,
            110,
            new Vector3(1.24, 0.48, -1).setLength(6.72),
            0.4,
        ],
        ["for a 1.6 m ball, near", fullHd, 90, new Vector3(1.5, 0.5, -5), 1.6],
    ];
    for (const [name, screen, across, centre, ballRadius] of poses) {
        it(`stays between ${outlineLeastPixels} and ${outlineMostPixels} px ${name}`, () => {
            const lens = createLens(screen, across);
            const { widest, narrowest, pixels, isInFrame } = measureOutline(
                lens,
                screen,
                centre,
                ballRadius,
            );
            expect(isInFrame).toBe(true);
            expect(widest).toBeLessThanOrEqual(cap);
            expect(narrowest).toBeGreaterThanOrEqual(pixels - facetShort);
            expect(narrowest).toBeGreaterThanOrEqual(floor);
        });
    }

    it("sizes an orthographic shot's outline by its own view", () => {
        const { widest, narrowest } = measureOutline(
            createFlatLens(4),
            fullHd,
            new Vector3(0, 0, -70),
            radius,
        );
        expect(widest).toBeLessThanOrEqual(cap);
        expect(narrowest).toBeGreaterThanOrEqual(floor);
    });
});

describe("readBallRimShare", () => {
    it("leaves the near ball alone and gives the far ball its whole pale rim", () => {
        expect(readBallRimShare(5)).toBe(0);
        expect(readBallRimShare(rimShownFrom)).toBe(0);
        const between = readBallRimShare((rimShownFrom + rimWholeFrom) / 2);
        expect(between).toBeGreaterThan(0);
        expect(between).toBeLessThan(1);
        expect(readBallRimShare(rimWholeFrom)).toBe(1);
        expect(readBallRimShare(80)).toBe(1);
    });

    it("never falls as the ball moves away", () => {
        let last = 0;
        for (let distance = 0; distance <= 100; distance += 0.5) {
            const share = readBallRimShare(distance);
            expect(share).toBeGreaterThanOrEqual(last);
            last = share;
        }
    });
});
