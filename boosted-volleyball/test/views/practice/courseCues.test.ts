// @vitest-environment node
import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { builtCourses, courseLayouts } from "../../../src/practice/courses";
import { CarBody } from "../../../src/views/car/carBodies";
import {
    cameraRanges,
    carLens,
    defaultCameraNumbers,
} from "../../../src/settings/cameraSettings";
import {
    pointerCeiling,
    readCarInFrame,
    readDrawnPointerBox,
    readPointerPlace,
    readPointerTurn,
    type FrameBox,
} from "../../../src/views/practice/coursePointer";
import { placeCarEye } from "../../../src/views/camera/carEye";
import { carefulStyles, flyCourse, newcomer } from "../../practice/coursePilot";

//  The course's pointer swept along each circuit's clean flown line, to
//  the landing, at every tick and at each size the stills are shot at,
//  from the game's own chase boom at its default and at the ends of the
//  player's settings: wherever it shows, the whole drawn body stays off
//  the drawn car and in the frame's middle, clear of the HUD round its edges.

/** The sizes the course's stills are shot at, in pixels. */
const frames = [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
    { width: 3440, height: 1440 },
];

/** The boom, metres behind and over the car, the look's tilt and the
 *  lens across, in degrees: the game's default, and the settings that
 *  draw the car largest and smallest. */
const booms = [
    {
        name: "the default",
        distance: defaultCameraNumbers.distance,
        height: defaultCameraNumbers.height,
        angleDegrees: defaultCameraNumbers.angleDegrees,
        lensDegrees: carLens.degrees,
    },
    {
        name: "the closest",
        distance: cameraRanges.distance[0],
        height: cameraRanges.height[0],
        angleDegrees: cameraRanges.angleDegrees[0],
        lensDegrees: carLens.min,
    },
    {
        name: "the farthest",
        distance: cameraRanges.distance[1],
        height: cameraRanges.height[1],
        angleDegrees: cameraRanges.angleDegrees[1],
        lensDegrees: carLens.max,
    },
];

/** The stock body, and the sold skin whose wing reaches highest. */
const bodies = [CarBody.RallyBuggy, CarBody.ApexGt];

const yAxis = new Vector3(0, 1, 0);
const xAxis = new Vector3(1, 0, 0);
const nose = new Quaternion();
const eye = { eye: new Vector3(), target: new Vector3() };

/** Whether two frame boxes overlap. */
const isOverlap = (one: FrameBox, other: FrameBox) =>
    one.left < other.right &&
    one.right > other.left &&
    one.bottom < other.top &&
    one.top > other.bottom;

/** Whether a box stands in the frame and under the HUD's plates. */
const isUnderHud = (box: FrameBox) =>
    box.left >= -1 &&
    box.right <= 1 &&
    box.bottom >= -1 &&
    box.top <= pointerCeiling;

describe("the course's pointer along each flown line", () => {
    it.each(builtCourses)("keeps %s's pointer off the car", (id) => {
        const layout = courseLayouts[id];
        //  Long enough for the grand lap, the longest.
        const run = flyCourse(layout, carefulStyles[id] ?? newcomer, {
            limitSeconds: 180,
        });
        expect(run.isFinished).toBe(true);
        const camera = new PerspectiveCamera(60, 1, 0.1, 2000);
        const heading = new Vector3();
        const attitude = new Quaternion();
        const car: FrameBox = { left: 0, right: 0, bottom: 0, top: 0 };
        let landing = 0;
        let wanted = 0;
        for (let tick = 6; tick < run.path.length; tick++) {
            const seconds = (tick + 1) / 60;
            const gateIndex = run.gateSeconds.filter(
                (passed) => passed <= seconds,
            ).length;
            //  Past the last ring the pointer leads to the landing deck.
            const gate = layout.gates[gateIndex];
            if (!gate) landing++;
            const centre = run.path[tick];
            heading.copy(centre).sub(run.path[tick - 6]);
            const climb = heading.y;
            heading.setY(0);
            if (heading.lengthSq() < 1e-6) continue;
            //  The car's nose, -z in its own frame, along the heading, and
            //  pitched up or down the way it flies.
            const pitch = Math.atan2(climb, heading.length());
            heading.normalize();
            const yaw = Math.atan2(-heading.x, -heading.z);
            attitude
                .setFromAxisAngle(yAxis, yaw)
                .multiply(nose.setFromAxisAngle(xAxis, pitch));
            for (const boom of booms) {
                for (const { width, height } of frames) {
                    const aspect = width / height;
                    const tanAcross = Math.tan(
                        ((boom.lensDegrees / 2) * Math.PI) / 180,
                    );
                    camera.aspect = aspect;
                    camera.fov =
                        (2 * Math.atan(tanAcross / aspect) * 180) / Math.PI;
                    camera.updateProjectionMatrix();
                    for (const body of bodies) {
                        //  The chase camera as the game places it, its boom
                        //  lengthened where the lens would crop the car.
                        placeCarEye(
                            {
                                at: centre,
                                attitude,
                                body,
                                aim: heading,
                                ball: centre,
                                blend: 0,
                                distance: boom.distance,
                                height: boom.height,
                                angleDegrees: boom.angleDegrees,
                                highestDegrees: 0,
                                ballPlace: 0,
                                ballRadius: 0,
                                tiltPastCarDegrees: 0,
                                halfHeightDegrees: camera.fov / 2,
                                aspect,
                            },
                            eye,
                        );
                        camera.position.copy(eye.eye);
                        camera.lookAt(eye.target);
                        camera.updateMatrixWorld();
                        const turn = readPointerTurn(
                            layout,
                            gateIndex,
                            false,
                            camera,
                        );
                        if (turn === null) continue;
                        wanted++;
                        readCarInFrame({ body, centre, attitude, camera }, car);
                        const tanHalfHeight =
                            1 / camera.projectionMatrix.elements[5];
                        const place = readPointerPlace(
                            turn,
                            aspect,
                            tanHalfHeight,
                            car,
                        );
                        const where = `${id} pointer at tick ${tick}, ${body} at ${boom.name} boom, ${width} by ${height}`;
                        //  The boom keeps the whole car in the frame, so
                        //  the pointer always finds room over or beside it.
                        if (!place) throw new Error(`${where}: hidden`);
                        //  The body as drawn: leaned, rolled, bevelled,
                        //  with its rim, and nearer the eye than the car.
                        const pointer = readDrawnPointerBox(
                            turn,
                            aspect,
                            tanHalfHeight,
                            place,
                        );
                        expect(isOverlap(pointer, car), where).toBe(false);
                        expect(isUnderHud(pointer), where).toBe(true);
                    }
                }
            }
        }
        //  The sweep reached the landing, not only the rings, and called
        //  for the pointer on the way.
        expect(landing).toBeGreaterThan(0);
        expect(wanted).toBeGreaterThan(0);
    });
});
