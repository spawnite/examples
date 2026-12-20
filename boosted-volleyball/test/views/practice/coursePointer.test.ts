// @vitest-environment node
import {
    PerspectiveCamera,
    Quaternion,
    Vector3,
    WebGPUCoordinateSystem,
} from "three";
import { describe, expect, it } from "vitest";
import { CourseId } from "../../../src/practice/activity";
import { courseLayouts } from "../../../src/practice/courses";
import {
    deckSeenInset,
    isDeckInView,
    isGoalBehindCar,
    isTurnRound,
    pointerAt,
    pointerCeiling,
    pointerOutline,
    pointerSide,
    readBeaconStrength,
    readOutlineBox,
    readPointerOutline,
    readPointerAngle,
    readPointerPlace,
    readDrawnPointerBox,
    readPointerTurn,
    readTurnRoundOutline,
    turnRoundOutline,
} from "../../../src/views/practice/coursePointer";
import {
    createChaseHeadingHold,
    readChaseHeading,
    type ChaseHeadingHold,
} from "../../../src/views/camera/chaseHeading";

//  The course's pointer: whether the landing deck shows in the frame, and
//  where it stands in the frame, which way it turns and which glyph it
//  draws.

/** An eye at `at` looking at `look`, as the chase camera stands. */
function readEye(
    at: [number, number, number],
    look: [number, number, number],
    aspect = 16 / 9,
) {
    const camera = new PerspectiveCamera(58.8, aspect, 0.1, 2000);
    camera.position.set(...at);
    camera.lookAt(...look);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

describe("isDeckInView", () => {
    const deck = courseLayouts[CourseId.BayPierRun].endPad;
    const [x, y, z] = deck.center;

    it("holds for a deck ahead in the frame", () => {
        const camera = readEye([x + 40, y + 8, z], [x, y, z]);
        expect(isDeckInView(deck, camera)).toBe(true);
    });

    it("fails for a deck close behind the eye", () => {
        //  Ten metres past the deck, looking away from it: inside the
        //  radius a ball's cue drops, where the old test read it as seen.
        const camera = readEye([x - 10, y + 3, z], [x - 40, y + 3, z]);
        expect(isDeckInView(deck, camera)).toBe(false);
    });

    it("fails for a deck under the frame's bottom edge", () => {
        //  High over the deck, looking level at the horizon.
        const camera = readEye([x, y + 60, z], [x - 100, y + 60, z]);
        expect(isDeckInView(deck, camera)).toBe(false);
    });

    it("holds while the deck's middle has left the frame and its side has not", () => {
        //  Turning away from the deck a degree at a time, at the first turn
        //  that puts its middle past the frame's side.
        const middle = new Vector3(x, y, z);
        for (let degrees = 0; degrees < 90; degrees++) {
            const turn = (degrees * Math.PI) / 180;
            const camera = readEye(
                [x + 30, y + 5, z],
                [x + 30 - 30 * Math.cos(turn), y + 5, z + 30 * Math.sin(turn)],
            );
            const seen = middle.clone().project(camera);
            if (Math.abs(seen.x) <= 1) continue;
            expect(isDeckInView(deck, camera)).toBe(true);
            return;
        }
        throw new Error("the deck never left the frame");
    });
    it("fails for a deck that shows only a sliver in the frame's corner", () => {
        //  The page's camera high over the lap's beach, the landing deck
        //  past the frame's bottom right corner but for a few pixels of its
        //  top's corner, under the HUD's boost meter.
        const lap = courseLayouts[CourseId.BayGrandLap].endPad;
        const camera = new PerspectiveCamera(58.72, 16 / 9, 0.1, 1000);
        camera.coordinateSystem = WebGPUCoordinateSystem;
        camera.position.set(5.217, 26.919, -24.218);
        camera.quaternion.set(-0.0163, 0.78212, 0.02048, 0.62258);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        //  Of the deck's box, a decimetre apart over its faces, some points
        //  stand in the frame, and none inside its outer band.
        const [cx, cy, cz] = lap.center;
        const [width, depth] = lap.size;
        const point = new Vector3();
        let seen = 0;
        let inside = 0;
        for (let u = 0; u <= 1; u += 1 / 160)
            for (let v = 0; v <= 1; v += 1 / 160)
                for (const [px, py, pz] of [
                    [u, 1, v],
                    [u, 0, v],
                    [0, v, u],
                    [1, v, u],
                    [u, v, 0],
                    [u, v, 1],
                ]) {
                    point
                        .set(
                            cx - width / 2 + px * width,
                            -2 + py * (cy + 2),
                            cz - depth / 2 + pz * depth,
                        )
                        .applyMatrix4(camera.matrixWorldInverse);
                    if (point.z >= -0.1) continue;
                    const tan = Math.tan((58.72 * Math.PI) / 360);
                    const x = point.x / -point.z / (tan * (16 / 9));
                    const y = point.y / -point.z / tan;
                    if (Math.abs(x) <= 1 && Math.abs(y) <= 1) seen++;
                    if (
                        Math.abs(x) <= deckSeenInset &&
                        Math.abs(y) <= deckSeenInset
                    )
                        inside++;
                }
        expect(seen).toBeGreaterThan(0);
        expect(inside).toBe(0);
        expect(isDeckInView(lap, camera)).toBe(false);
    });

    it("fails for a deck wholly nearer than the near plane, through a WebGPU lens", () => {
        //  The eye just inside the deck's far side, looking away: the 6 cm
        //  of deck ahead of it stand inside the 0.1 m near plane.
        const camera = new PerspectiveCamera(58.8, 16 / 9, 0.1, 2000);
        camera.coordinateSystem = WebGPUCoordinateSystem;
        const edge = x + deck.size[0] / 2;
        camera.position.set(edge - 0.06, y - 0.5, z);
        camera.lookAt(edge + 10, y - 0.5, z);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        expect(isDeckInView(deck, camera)).toBe(false);
    });
});

describe("isDeckInView at each landing's edge cases", () => {
    /** An eye looking level along `along` through a lens `across` degrees
     *  wide on a 16:9 frame. */
    function readLevelEye(
        at: [number, number, number],
        along: [number, number],
        across: number,
    ) {
        const aspect = 16 / 9;
        const tan = Math.tan((across * Math.PI) / 360);
        const camera = new PerspectiveCamera(
            (2 * Math.atan(tan / aspect) * 180) / Math.PI,
            aspect,
            0.1,
            2000,
        );
        camera.position.set(...at);
        camera.lookAt(at[0] + along[0], at[1], at[2] + along[1]);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        return camera;
    }

    it.each([
        {
            name: "the lap's deck wholly in the outer band, its middle inside the frame",
            course: CourseId.BayGrandLap as const,
            at: [224, 5, -210] as [number, number, number],
            along: [-1, 0] as [number, number],
            across: 60,
            isSeen: false,
        },
        {
            name: "Steps' deck's skirt across the frame, its top and foot past it",
            course: CourseId.BaySteps as const,
            at: [-96, 8, -107] as [number, number, number],
            along: [0, 1] as [number, number],
            across: 90,
            isSeen: true,
        },
    ])(
        "reads $name as seen: $isSeen",
        ({ course, at, along, across, isSeen }) => {
            const camera = readLevelEye(at, along, across);
            expect(isDeckInView(courseLayouts[course].endPad, camera)).toBe(
                isSeen,
            );
        },
    );
});

describe("readPointerTurn", () => {
    const lap = courseLayouts[CourseId.BayGrandLap];
    const last = lap.gates.length;
    const [dx, dy, dz] = lap.endPad.center;
    const [rx, ry, rz] = lap.gates[3].center;
    /** A 60-degree lap view with the deck wholly in the frame's outer
     *  band and its centre still on screen. */
    const outerBand = () => {
        const tan = Math.tan(Math.PI / 6);
        const camera = new PerspectiveCamera(
            (2 * Math.atan(tan / (16 / 9)) * 180) / Math.PI,
            16 / 9,
            0.1,
            2000,
        );
        camera.position.set(224, 5, -210);
        camera.lookAt(214, 5, -210);
        camera.updateMatrixWorld();
        return camera;
    };

    it.each([
        {
            name: "the result",
            gate: last,
            isResult: true,
            camera: () => readEye([dx + 40, dy + 8, dz], [dx - 40, dy + 8, dz]),
            isShown: false,
        },
        {
            name: "a deck behind the eye",
            gate: last,
            isResult: false,
            camera: () => readEye([dx + 40, dy + 8, dz], [dx + 80, dy + 8, dz]),
            isShown: true,
            isTurnRound: true,
        },
        {
            name: "the lap's deck close behind and under the eye past ring 19",
            gate: last,
            isResult: false,
            camera: () =>
                readEye([dx - 2, dy + 14, dz + 18], [dx - 2, dy + 10, dz + 48]),
            isShown: true,
            isTurnRound: true,
        },
        {
            name: "the deck under and behind the eye, past it high and level",
            gate: last,
            isResult: false,
            camera: () =>
                readEye([dx, dy + 30, dz + 10], [dx, dy + 30, dz + 60]),
            isShown: true,
            isTurnRound: true,
        },
        {
            name: "the deck under and ahead of the eye, high and level, to dive to",
            gate: last,
            isResult: false,
            camera: () =>
                readEye([dx, dy + 30, dz - 10], [dx, dy + 30, dz + 40]),
            isShown: true,
            isTurnRound: false,
        },
        {
            name: "a deck in plain view",
            gate: last,
            isResult: false,
            camera: () => readEye([dx + 40, dy + 8, dz], [dx, dy, dz]),
            isShown: false,
        },
        {
            name: "a deck in the frame's outer band alone",
            gate: last,
            isResult: false,
            camera: outerBand,
            isShown: true,
            isTurnRound: false,
        },
        {
            name: "a ring in plain view",
            gate: 3,
            isResult: false,
            camera: () => readEye([rx + 30, ry, rz], [rx, ry, rz]),
            isShown: false,
        },
        {
            name: "a ring behind the eye",
            gate: 3,
            isResult: false,
            camera: () => readEye([rx + 30, ry, rz], [rx + 60, ry, rz]),
            isShown: true,
            isTurnRound: true,
        },
        {
            name: "a ring under the frame ahead, to dive to",
            gate: 3,
            isResult: false,
            camera: () =>
                readEye([rx + 20, ry + 40, rz], [rx - 20, ry + 40, rz]),
            isShown: true,
            isTurnRound: false,
        },
        {
            name: "a ring abeam on the right",
            gate: 3,
            isResult: false,
            camera: () => readEye([rx, ry, rz - 30], [rx + 30, ry, rz - 30]),
            isShown: true,
            isTurnRound: false,
        },
    ])(
        "shows for $name: $isShown",
        ({ gate, isResult, camera, isShown, isTurnRound }) => {
            const turn = readPointerTurn(lap, gate, isResult, camera());
            expect(turn !== null).toBe(isShown);
            if (turn) {
                expect(turn.isTurnRound).toBe(isTurnRound);
                expect(turn.isLanding).toBe(gate === last);
                if (isTurnRound)
                    expect([
                        readTurnRoundOutline(1),
                        readTurnRoundOutline(-1),
                    ]).toContain(turn.outline);
                else expect(turn.outline).toBe(pointerOutline);
            }
        },
    );

    it("dives straight down to a ring under the frame ahead", () => {
        const camera = readEye([rx + 20, ry + 40, rz], [rx - 20, ry + 40, rz]);
        const turn = readPointerTurn(lap, 3, false, camera);
        expect(Math.sin(turn?.angle ?? 0)).toBeLessThan(-0.9);
    });

    it("turns right to a ring abeam on the right", () => {
        const camera = readEye([rx, ry, rz - 30], [rx + 30, ry, rz - 30]);
        const turn = readPointerTurn(lap, 3, false, camera);
        expect(Math.cos(turn?.angle ?? Math.PI)).toBeGreaterThan(0.9);
    });
});

describe("isTurnRound", () => {
    const level = new Vector3(0, 0, -1);
    it.each([
        { degrees: 0, isRound: false },
        { degrees: 100, isRound: false },
        { degrees: 115, isRound: false },
        { degrees: 125, isRound: true },
        { degrees: 180, isRound: true },
    ])(
        "reads a goal $degrees degrees off the look as turn round: $isRound",
        ({ degrees, isRound }) => {
            const radians = (degrees * Math.PI) / 180;
            const toward = new Vector3(
                Math.sin(radians) * 20,
                0,
                -Math.cos(radians) * 20,
            );
            expect(isTurnRound(level, toward)).toBe(isRound);
        },
    );

    it.each([
        {
            name: "far under and a little behind",
            toward: [0, -30, 10],
            isRound: true,
        },
        {
            name: "far under and a little ahead",
            toward: [0, -30, -10],
            isRound: false,
        },
        { name: "straight under", toward: [0, -30, 0], isRound: false },
        {
            name: "far over and a little behind",
            toward: [0, 30, 10],
            isRound: true,
        },
    ] as const)(
        "reads a goal $name by its bearing across the water: $isRound",
        ({ toward, isRound }) => {
            expect(isTurnRound(level, new Vector3(...toward))).toBe(isRound);
        },
    );

    it("reads the bearing across the water through a pitched look", () => {
        const pitched = new Vector3(0, -0.6, -0.8);
        expect(isTurnRound(pitched, new Vector3(0, -30, 10))).toBe(true);
        expect(isTurnRound(pitched, new Vector3(0, 10, -10))).toBe(false);
    });

    it("curls the turn round glyph the way the goal lies", () => {
        const right = readTurnRoundOutline(1);
        const left = readTurnRoundOutline(-1);
        const tipOf = (outline: readonly { x: number; y: number }[]) =>
            outline.reduce((low, point) => (point.y < low.y ? point : low));
        //  The head points down on the side to turn toward.
        expect(tipOf(right).x).toBeGreaterThan(0);
        expect(tipOf(left).x).toBeLessThan(0);
    });
});

describe("isGoalBehindCar", () => {
    const first = courseLayouts[CourseId.BayFirstFlight];
    const ring = new Vector3(...first.gates[0].center);
    const west = new Vector3(-1, 0, 0);
    it.each([
        {
            name: "First flight's ring 1 missed, flying west past it",
            at: [-51, 8, -70],
            forward: west,
            isPointerTurnRound: false,
            isBehind: true,
        },
        {
            name: "First flight's ring 1 ahead from the beach",
            at: [-36, 8, -63],
            forward: west,
            isPointerTurnRound: false,
            isBehind: false,
        },
        {
            name: "ring 1 off to the side, 100 degrees off the nose",
            //  The ring 10 m away, 100 degrees round from the nose.
            at: [
                -46 - 10 * Math.sin((100 * Math.PI) / 180),
                8,
                -63 - 10 * Math.cos((100 * Math.PI) / 180),
            ],
            forward: new Vector3(0, 0, 1),
            isPointerTurnRound: false,
            isBehind: false,
        },
        {
            name: "ring 1 ahead of the nose while the swung camera turns round",
            at: [-36, 8, -63],
            forward: west,
            isPointerTurnRound: true,
            isBehind: true,
        },
        {
            name: "ring 1 behind the nose with its rim still in the frame, the pointer resting",
            at: [-40, 8, -63],
            forward: new Vector3(1, 0, 0),
            isPointerTurnRound: false,
            isBehind: true,
        },
    ] as const)(
        "reads $name as behind: $isBehind",
        ({ at, forward, isPointerTurnRound, isBehind }) => {
            expect(
                isGoalBehindCar({
                    at: new Vector3(...at),
                    forward,
                    goal: ring,
                    isPointerTurnRound,
                }),
            ).toBe(isBehind);
        },
    );
});

describe("the course's heading, the chase camera's", () => {
    const first = courseLayouts[CourseId.BayFirstFlight];
    const ring = new Vector3(...first.gates[0].center);
    const at = new Vector3(-36, 8, -63);
    const west = new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        Math.PI / 2,
    );
    /** Facing west, pitched `degrees` about the car's own x, nose down
     *  for a forward flip. */
    const flipped = (degrees: number) =>
        west
            .clone()
            .multiply(
                new Quaternion().setFromAxisAngle(
                    new Vector3(1, 0, 0),
                    (-degrees * Math.PI) / 180,
                ),
            );
    /** A hold that last read the car facing west on a deck. */
    function readWestHold() {
        const hold = createChaseHeadingHold();
        readChaseHeading(west, { hold, isGrounded: true }, new Vector3());
        return hold;
    }

    it.each([0, 45, 89, 91, 135, 179])(
        "keeps a forward flip's heading west at %i degrees, the ring ahead",
        (degrees) => {
            const hold = readWestHold();
            const out = new Vector3();
            for (let step = 0; step <= degrees; step++)
                readChaseHeading(
                    flipped(step),
                    { hold, isGrounded: false },
                    out,
                );
            expect(out.x).toBeLessThan(0);
            expect(
                isGoalBehindCar({
                    at,
                    forward: out,
                    goal: ring,
                    isPointerTurnRound: false,
                }),
            ).toBe(false);
        },
    );

    it("takes the nose's own heading with none kept, as after a Retry", () => {
        const heading = readChaseHeading(
            flipped(135),
            { hold: createChaseHeadingHold(), isGrounded: false },
            new Vector3(),
        );
        expect(heading.x).toBeGreaterThan(0);
    });

    it("takes the nose's own on the ground, then keeps it on the next takeoff", () => {
        //  Last read flying east, then a half flip landed on the deck
        //  facing west.
        const hold: ChaseHeadingHold = { last: new Vector3(1, 0, 0) };
        const landed = readChaseHeading(
            flipped(0),
            { hold, isGrounded: true },
            new Vector3(),
        );
        expect(landed.x).toBeLessThan(-0.99);
        //  Off the deck again and pitched nose down, still west, so the
        //  ring ahead stays ahead.
        const flying = readChaseHeading(
            flipped(100),
            { hold, isGrounded: false },
            new Vector3(),
        );
        expect(flying.x).toBeLessThan(-0.99);
        expect(
            isGoalBehindCar({
                at,
                forward: flying,
                goal: ring,
                isPointerTurnRound: false,
            }),
        ).toBe(false);
    });

    it("follows a real turn, which moves the nose a little each frame", () => {
        const hold = readWestHold();
        const out = new Vector3();
        for (let degrees = 0; degrees <= 180; degrees += 10) {
            const turn = new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                Math.PI / 2 + (degrees * Math.PI) / 180,
            );
            readChaseHeading(turn, { hold, isGrounded: false }, out);
        }
        //  Turned round to face east.
        expect(out.x).toBeGreaterThan(0.99);
    });
});

describe("the pointer's shapes", () => {
    it("gives the arrow a tail narrower than its head", () => {
        const box = readOutlineBox(pointerOutline);
        const tail = pointerOutline.filter(
            (point) => point.x < box.left + 0.01,
        );
        const tailWidth =
            Math.max(...tail.map((point) => point.y)) -
            Math.min(...tail.map((point) => point.y));
        expect(tail.length).toBeGreaterThanOrEqual(2);
        expect(tailWidth).toBeLessThan((box.top - box.bottom) / 2);
    });

    it("centres each shape on its middle", () => {
        for (const outline of [pointerOutline, turnRoundOutline]) {
            const box = readOutlineBox(outline);
            expect(Math.abs(box.left + box.right)).toBeLessThan(0.02);
            expect(Math.abs(box.top + box.bottom)).toBeLessThan(0.02);
        }
    });
});

describe("readBeaconStrength", () => {
    it.each([
        { metres: 0, strength: "none" },
        { metres: 12, strength: "none" },
        { metres: 24, strength: "none" },
        { metres: 30, strength: "none" },
        { metres: 35, strength: "some" },
        { metres: 50, strength: "some" },
        { metres: 60, strength: "full" },
        { metres: 110, strength: "full" },
        { metres: 400, strength: "full" },
    ])(
        "stands at $strength strength $metres m across the water from the deck",
        ({ metres, strength }) => {
            const value = readBeaconStrength(metres);
            if (strength === "none") expect(value).toBe(0);
            else if (strength === "full") expect(value).toBe(1);
            else {
                expect(value).toBeGreaterThan(0);
                expect(value).toBeLessThan(1);
            }
        },
    );

    it("rises with distance", () => {
        const strengths = [0, 25, 30, 35, 40, 45, 50, 55, 60, 90].map(
            readBeaconStrength,
        );
        for (let index = 1; index < strengths.length; index++)
            expect(strengths[index]).toBeGreaterThanOrEqual(
                strengths[index - 1],
            );
    });
});

describe("readPointerAngle", () => {
    const lens = {
        tanHalfHeight: Math.tan((58.8 * Math.PI) / 360),
        aspect: 16 / 9,
    };

    it.each([
        {
            name: "a goal on the frame's right edge",
            view: [9.5, 0, -10],
            angle: 0,
        },
        {
            name: "a goal over the frame",
            view: [0, 30, -10],
            angle: Math.PI / 2,
        },
        {
            name: "a goal straight behind",
            view: [0, 0, 10],
            angle: -Math.PI / 2,
        },
        {
            name: "a goal behind on the left",
            view: [-5, 0, 10],
            angle: Math.PI,
        },
    ])("turns toward $name", ({ view, angle }) => {
        const turned = readPointerAngle(new Vector3(...view), lens);
        expect(Math.cos(turned)).toBeCloseTo(Math.cos(angle), 6);
        expect(Math.sin(turned)).toBeCloseTo(Math.sin(angle), 6);
    });
});

describe("readPointerOutline", () => {
    it("turns the chevron about its own middle, so it stays in one place", () => {
        const middles = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => {
            const outline = readPointerOutline((step * Math.PI) / 4, 1);
            const ys = outline.map((point) => point.y);
            const xs = outline.map((point) => point.x);
            return {
                y: (Math.min(...ys) + Math.max(...ys)) / 2,
                x: (Math.min(...xs) + Math.max(...xs)) / 2,
            };
        });
        for (const middle of middles) {
            expect(Math.abs(middle.y - pointerAt)).toBeLessThan(0.05);
            expect(Math.abs(middle.x)).toBeLessThan(0.05);
        }
    });

    it("points its tip the way it turns", () => {
        const right = readPointerOutline(0, 1);
        const up = readPointerOutline(Math.PI / 2, 1);
        expect(Math.max(...right.map((point) => point.x))).toBeGreaterThan(
            0.05,
        );
        expect(Math.max(...up.map((point) => point.y))).toBeGreaterThan(
            pointerAt + 0.05,
        );
    });

    it("narrows across a wider frame, as the lens draws it", () => {
        const square = readPointerOutline(0, 1);
        const wide = readPointerOutline(0, 2);
        const width = (outline: typeof square) =>
            Math.max(...outline.map((point) => point.x)) -
            Math.min(...outline.map((point) => point.x));
        expect(width(wide)).toBeCloseTo(width(square) / 2, 6);
    });
});

describe("readPointerPlace", () => {
    const aspect = 16 / 9;
    /** The default lens's half height at 16:9. */
    const tanHalfHeight = Math.tan((58.8 / 2) * (Math.PI / 180));
    const arrow = (angle: number) => ({
        angle,
        outline: pointerOutline,
        isTurnRound: false,
    });
    const turnRound = {
        angle: 0,
        outline: readTurnRoundOutline(1),
        isTurnRound: true,
    };
    const boxAt = (
        shape: Parameters<typeof readDrawnPointerBox>[0],
        at: { x: number; y: number },
    ) => readDrawnPointerBox(shape, aspect, tanHalfHeight, at);

    it("stands just over the car's roof while the car sits under it", () => {
        const car = { left: -0.2, right: 0.2, bottom: -1, top: -0.4 };
        expect(readPointerPlace(arrow(0), aspect, tanHalfHeight, car)).toEqual({
            x: 0,
            y: pointerAt,
        });
        expect(readPointerPlace(arrow(0), aspect, tanHalfHeight, null)).toEqual(
            { x: 0, y: pointerAt },
        );
    });

    it.each([
        { name: "an arrow", shape: arrow(Math.PI / 2) },
        { name: "the turn round glyph", shape: turnRound },
    ])(
        "lifts $name's drawn body over a car whose roof reaches it",
        ({ shape }) => {
            //  The default boom at 16:9 draws the car's top this high.
            const car = { left: -0.2, right: 0.2, bottom: -1, top: -0.25 };
            const place = readPointerPlace(shape, aspect, tanHalfHeight, car);
            if (!place) throw new Error("the pointer was hidden");
            expect(place.x).toBe(0);
            expect(boxAt(shape, place).bottom).toBeGreaterThanOrEqual(
                car.top + 0.03 - 1e-9,
            );
            expect(boxAt(shape, place).top).toBeLessThanOrEqual(pointerCeiling);
        },
    );

    it("moves beside a car too tall to clear, the side it points first", () => {
        const car = { left: -0.3, right: 0.3, bottom: -1, top: 0.6 };
        const right = readPointerPlace(arrow(0), aspect, tanHalfHeight, car);
        const left = readPointerPlace(
            arrow(Math.PI),
            aspect,
            tanHalfHeight,
            car,
        );
        if (!right || !left) throw new Error("the pointer was hidden");
        expect(boxAt(arrow(0), right).left).toBeGreaterThan(car.right);
        expect(boxAt(arrow(0), right).right).toBeLessThanOrEqual(pointerSide);
        expect(boxAt(arrow(Math.PI), left).right).toBeLessThan(car.left);
        expect(boxAt(arrow(Math.PI), left).top).toBeLessThanOrEqual(
            pointerCeiling,
        );
    });

    it.each([
        { side: 1, name: "right" },
        { side: -1, name: "left" },
    ])(
        "moves the turn round glyph to the $name of a tall car, its head's side",
        ({ side }) => {
            const car = { left: -0.3, right: 0.3, bottom: -1, top: 0.6 };
            const shape = {
                angle: 0,
                outline: readTurnRoundOutline(side),
                isTurnRound: true,
            };
            const place = readPointerPlace(shape, aspect, tanHalfHeight, car);
            if (!place) throw new Error("the pointer was hidden");
            expect(Math.sign(place.x)).toBe(side);
        },
    );

    it("hides where the car fills the frame", () => {
        const car = { left: -0.95, right: 0.95, bottom: -1, top: 0.9 };
        expect(
            readPointerPlace(arrow(0), aspect, tanHalfHeight, car),
        ).toBeNull();
    });
});

describe("readDrawnPointerBox", () => {
    const tanHalfHeight = Math.tan((58.8 / 2) * (Math.PI / 180));
    const at = { x: 0.3, y: pointerAt };

    it.each(
        [0, 1, 2, 3, 4, 5, 6, 7].flatMap((step) => [
            {
                name: `an arrow turned ${step * 45} degrees`,
                shape: {
                    angle: (step * Math.PI) / 4,
                    outline: pointerOutline,
                    isTurnRound: false,
                },
            },
        ]),
    )("holds $name's flat outline", ({ shape }) => {
        const flat = readOutlineBox(
            readPointerOutline(shape.angle, 16 / 9, at, shape.outline),
        );
        const drawn = readDrawnPointerBox(shape, 16 / 9, tanHalfHeight, at);
        expect(drawn.left).toBeLessThan(flat.left);
        expect(drawn.right).toBeGreaterThan(flat.right);
        expect(drawn.bottom).toBeLessThan(flat.bottom);
        expect(drawn.top).toBeGreaterThan(flat.top);
    });
});
