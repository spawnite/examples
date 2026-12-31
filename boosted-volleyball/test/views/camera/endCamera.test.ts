// @vitest-environment node
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureShell,
} from "../../../src/arena/surface";
import { readCarStance } from "../../../src/car/car";
import { readBoardLeftShare } from "../../../src/hud/endBoard";
import { readCelebrationSpot, readServeSpot } from "../../../src/rules/match";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    readEndRest,
    frameResults,
    readEndFrames,
    solveEndFraming,
} from "../../../src/views/camera/endCamera";

//  The held shot keeps the eye inside the shell and frames both winners
//  on the default court and on the small courts the Rules sliders allow:
//  square walls, deep corner walls, and walls curved deep.

const small = { ...tuningDefaults, arenaLength: 32, arenaWidth: 30 };
const courts = {
    default: tuningDefaults,
    "smallest, deep corners": { ...small, cornerCut: 14 },
    "smallest, deep corners, square walls": {
        ...small,
        cornerCut: 14,
        curveRadius: 0,
    },
    "smallest, square corners, deep curves": {
        ...small,
        cornerCut: 0,
        curveRadius: 6,
    },
};

/** The narrowest lens the camera setting gives, 60 degrees across a 16:9
 *  screen, as three.js's fov top to bottom. */
const aspect = 16 / 9;
const narrowLens = {
    fov: MathUtils.radToDeg(
        2 * Math.atan(Math.tan(MathUtils.degToRad(30)) / aspect),
    ),
    aspect,
};

describe.each(Object.entries(courts))(
    "the end's eye on the %s court",
    (_, tuning) => {
        const court = readArenaNumbers(tuning);
        it.each([Side.Orange, Side.Blue])(
            "frames %s's winners on their marks",
            (winner) => {
                const rest = readEndRest(winner, court);
                const height = readCarStance(tuning).boxHeight;
                const points = [0, 1].map((seat) => {
                    const spot = readCelebrationSpot(tuning, winner, seat);
                    return { x: spot.x, y: height, z: spot.z, radius: 0.9 };
                });
                expect(solveEndFraming(points, rest, narrowLens).isFramed).toBe(
                    true,
                );
            },
        );
    },
);

describe("the framing solver on a small court", () => {
    const court = readArenaNumbers(
        courts["smallest, deep corners, square walls"],
    );
    const rest = readEndRest(Side.Blue, court);

    it("trades the slide for the pull where the slide alone cannot frame them", () => {
        const points = [2.5, -2.5].map((z) => ({
            x: 9,
            y: 0.25,
            z,
            radius: 0.9,
        }));
        expect(solveEndFraming(points, rest, narrowLens).isFramed).toBe(true);
    });
});

const screens = {
    "1366x768": 1366 / 768,
    "1920x1080": 16 / 9,
    "3440x1440": 3440 / 1440,
    "1019x1266": 1019 / 1266,
};

/** The widest lens the camera setting gives, 110 degrees across 16:9. */
const wideFov = MathUtils.radToDeg(
    2 * Math.atan(Math.tan(MathUtils.degToRad(55)) / aspect),
);

/** The rightmost point of the ball's outline on the screen, 0 at the left
 *  and 1 at the right, read from points over the whole sphere. */
function readSampledBallRight(
    camera: PerspectiveCamera,
    center: { x: number; y: number; z: number },
    radius: number,
) {
    const point = new Vector3();
    let right = 0;
    for (let ring = 0; ring <= 64; ring++) {
        const polar = (Math.PI * ring) / 64;
        for (let step = 0; step < 128; step++) {
            const around = (2 * Math.PI * step) / 128;
            point
                .set(
                    center.x + radius * Math.sin(polar) * Math.cos(around),
                    center.y + radius * Math.cos(polar),
                    center.z + radius * Math.sin(polar) * Math.sin(around),
                )
                .project(camera);
            if (point.z < 1) right = Math.max(right, (point.x + 1) / 2);
        }
    }
    return right;
}

describe.each(Object.entries(courts))(
    "the held shot on the %s court",
    (_, tuning) => {
        it.each([Side.Orange, Side.Blue])(
            "keeps the eye inside and the held ball clear for %s",
            (winner) => {
                const court = readArenaNumbers(tuning);
                const surface = buildArenaSurface(court);
                const ball = readServeSpot(
                    tuning,
                    winner === Side.Orange ? Side.Blue : Side.Orange,
                    court,
                );
                for (const screenAspect of Object.values(screens)) {
                    for (const fov of [narrowLens.fov, wideFov]) {
                        const camera = new PerspectiveCamera(
                            fov,
                            screenAspect,
                            0.01,
                            500,
                        );
                        const { eye, target } = frameResults(camera, {
                            frames: readEndFrames(winner, tuning),
                            placement: {
                                eye: new Vector3(),
                                target: new Vector3(),
                            },
                            push: 1,
                        });
                        expect(
                            measureShell(surface, eye, makeSurfaceHit())
                                .clearance,
                        ).toBeGreaterThanOrEqual(0.29);
                        camera.position.copy(eye);
                        camera.lookAt(target);
                        camera.updateMatrixWorld();
                        expect(
                            readSampledBallRight(
                                camera,
                                ball,
                                tuning.ballRadius,
                            ),
                        ).toBeLessThan(readBoardLeftShare(screenAspect));
                    }
                }
            },
        );
    },
);

/** A line-up with time for a jump alone, and one that fits the double
 *  jump after it. */
const lineUps = {
    "a jump": {
        celebrationSeconds: 3,
        rise: 0.8,
        leastPush: 1.35,
    },
    "a double jump": { celebrationSeconds: 7, rise: 3.9, leastPush: 1.5 },
};

it("shows the winners at least half again as large where they only jump", () => {
    const readSpan = (celebrationSeconds: number) => {
        const camera = new PerspectiveCamera(narrowLens.fov, aspect);
        const { eye, target } = frameResults(camera, {
            frames: readEndFrames(Side.Orange, {
                ...tuningDefaults,
                celebrationSeconds,
            }),
            placement: { eye: new Vector3(), target: new Vector3() },
            push: 0,
        });
        camera.position.copy(eye);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const [first, second] = [0, 1].map((seat) => {
            const { x, z } = readCelebrationSpot(
                tuningDefaults,
                Side.Orange,
                seat,
            );
            return new Vector3(x, 0.5, z).project(camera).x;
        });
        return Math.abs(first - second);
    };
    expect(readSpan(lineUps["a jump"].celebrationSeconds)).toBeGreaterThan(
        1.5 * readSpan(lineUps["a double jump"].celebrationSeconds),
    );
});

// Both modes and both sides of the result share these bounds. Project
// the corners of each car's footprint and roof, with room for a spoiler.
describe.each(Object.entries(screens))("results at %s", (_, screenAspect) => {
    it.each(
        Object.entries(lineUps).flatMap(([move, lineUp]) =>
            [Side.Orange, Side.Blue].map((winner) => ({
                move,
                winner,
                ...lineUp,
            })),
        ),
    )(
        "frames the $winner winners from $move to the close shot",
        ({ winner, celebrationSeconds, rise, leastPush }) => {
            const { boxHeight, footprintRadius } =
                readCarStance(tuningDefaults);
            const frames = readEndFrames(winner, {
                ...tuningDefaults,
                celebrationSeconds,
            });
            for (const fov of [narrowLens.fov, wideFov]) {
                const camera = new PerspectiveCamera(fov, screenAspect);
                const spans = [];
                for (const push of [0, 0.25, 0.5, 0.75, 1]) {
                    const { eye, target } = frameResults(camera, {
                        frames,
                        placement: {
                            eye: new Vector3(),
                            target: new Vector3(),
                        },
                        push,
                    });
                    camera.position.copy(eye);
                    camera.lookAt(target);
                    camera.updateMatrixWorld();
                    const centers = [];
                    for (const seat of [0, 1]) {
                        const { x, z } = readCelebrationSpot(
                            tuningDefaults,
                            winner,
                            seat,
                        );
                        centers.push(
                            new Vector3(x, boxHeight, z).project(camera).x,
                        );
                        // A name and two accolades take 110 of 1080 lines.
                        // They only appear after the camera settles.
                        if (push === 1) {
                            const label = new Vector3(x, -0.22, z).project(
                                camera,
                            );
                            expect((1 - label.y) / 2).toBeLessThan(0.75);
                        }
                        const roof =
                            boxHeight * 2 + 0.15 + (push === 0 ? rise : 0);
                        for (const y of [0, roof])
                            for (let step = 0; step < 32; step++) {
                                const angle = (step * Math.PI) / 16;
                                const point = new Vector3(
                                    x + footprintRadius * Math.cos(angle),
                                    y,
                                    z + footprintRadius * Math.sin(angle),
                                ).project(camera);
                                expect((point.x + 1) / 2).toBeGreaterThan(
                                    push === 1 ? 0.02 : 0.015,
                                );
                                expect((point.x + 1) / 2).toBeLessThan(
                                    readBoardLeftShare(screenAspect) - 0.01,
                                );
                                expect((1 - point.y) / 2).toBeGreaterThan(
                                    push === 1 ? 0.24 : 0.17,
                                );
                                expect((1 - point.y) / 2).toBeLessThan(
                                    push === 1 ? 0.82 : 0.84,
                                );
                            }
                    }
                    spans.push(Math.abs(centers[0] - centers[1]));
                }
                expect(spans).toEqual(
                    [...spans].sort((left, right) => left - right),
                );
                // At the peak keep the two centers at least 12% of the
                // framed width apart, and use the extra headroom in portrait.
                const share = Math.min(1, aspect / screenAspect);
                expect(spans[0] / (2 * share)).toBeGreaterThan(
                    screenAspect < 1 ? 0.16 : 0.12,
                );
                expect(spans.at(-1)).toBeGreaterThan(leastPush * spans[0]);
            }
        },
    );
});
