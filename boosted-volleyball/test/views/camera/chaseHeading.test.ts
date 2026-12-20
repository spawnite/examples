// @vitest-environment node
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readFlatFrame, readFlatFrameNear } from "../../../src/car/drive";
import {
    createChaseHeadingHold,
    readChaseHeading,
    type ChaseHeadingHold,
} from "../../../src/views/camera/chaseHeading";

//  The chase camera's heading, the level way the eye stands behind the
//  car: steady on a wall and in proportion to the nose's lean there, and
//  in the air the nose's level part, as before.

const up = new Vector3(0, 1, 0);

/** The attitude whose nose and roof are the two unit vectors given. */
function readAttitude(nose: Vector3, roof: Vector3) {
    const right = nose.clone().cross(roof);
    const basis = new Matrix4().makeBasis(right, roof, nose.clone().negate());
    return new Quaternion().setFromRotationMatrix(basis);
}

/** The walls, each by the level way into it from the court. */
const walls = {
    side: new Vector3(1, 0, 0),
    end: new Vector3(0, 0, -1),
};

/** A car on the surface `curve` degrees round from the floor toward the
 *  wall that lies `into` from the court, 90 on the wall itself and past
 *  that over the top edge, its nose `lean` degrees off straight up the
 *  surface, positive to the car's right. */
function readOnSurface(curve: number, lean: number, into = walls.side) {
    const c = MathUtils.degToRad(curve);
    const l = MathUtils.degToRad(lean);
    const climb = into.clone().multiplyScalar(Math.cos(c));
    climb.y = Math.sin(c);
    const roof = into.clone().multiplyScalar(-Math.sin(c));
    roof.y = Math.cos(c);
    const right = climb.clone().cross(roof);
    const nose = climb
        .multiplyScalar(Math.cos(l))
        .addScaledVector(right, Math.sin(l));
    return readAttitude(nose, roof);
}

/** Degrees the heading stands off `from`, about +y, positive to the
 *  right as seen from above with `from` ahead. */
function readDegreesOff(heading: Vector3, from: Vector3) {
    const side = from.x * heading.z - from.z * heading.x;
    const along = from.x * heading.x + from.z * heading.z;
    return MathUtils.radToDeg(Math.atan2(side, along));
}

/** Reads the heading for each attitude in turn through one hold, and
 *  returns each frame's heading. */
function readRun(
    poses: { rotation: Quaternion; isGrounded: boolean }[],
    hold: ChaseHeadingHold = createChaseHeadingHold(),
) {
    return poses.map(({ rotation, isGrounded }) =>
        readChaseHeading(rotation, { hold, isGrounded }, new Vector3()).clone(),
    );
}

/** The largest turn of the heading from one frame to the next, degrees. */
function readLargestStep(headings: Vector3[]) {
    let largest = 0;
    for (let i = 1; i < headings.length; i++)
        largest = Math.max(
            largest,
            Math.abs(readDegreesOff(headings[i], headings[i - 1])),
        );
    return largest;
}

const leans = [-10, -5, -2, 0, 2, 5, 10];

describe("the chase heading on a wall", () => {
    //  The order's table: the nose 80, 85, 89 and 90 degrees up a wall,
    //  each leaning 0, 2, 5 and 10 degrees either way. Today's heading
    //  swings 63 degrees aside for a 2 degree lean at 89 and 90 degrees
    //  at 90. The fold reads the wall as the floor laid flat: straight up
    //  reads as straight into the wall, and a lean turns the view by the
    //  lean itself.
    for (const [name, into] of Object.entries(walls))
        for (const curve of [0, 30, 60, 80, 85, 89, 90])
            it.each(leans)(
                `turns by the lean alone on the ${name} wall's surface at ${curve} degrees, lean %i`,
                (lean) => {
                    const [heading] = readRun([
                        {
                            rotation: readOnSurface(curve, lean, into),
                            isGrounded: true,
                        },
                    ]);
                    expect(heading.y).toBe(0);
                    expect(heading.length()).toBeCloseTo(1, 9);
                    expect(readDegreesOff(heading, into)).toBeCloseTo(lean, 6);
                },
            );

    it("never jumps from the floor up the curve, through vertical and back down", () => {
        const poses: { rotation: Quaternion; isGrounded: boolean }[] = [];
        const add = (curve: number, lean: number) =>
            poses.push({
                rotation: readOnSurface(curve, lean),
                isGrounded: true,
            });
        //  Up the curve leaning 5 degrees, swung through straight up to
        //  5 the other way, turned round to face down the wall, and down
        //  the curve to the floor again, a degree a frame.
        for (let curve = 0; curve <= 90; curve++) add(curve, 5);
        for (let lean = 5; lean >= -5; lean -= 0.25) add(90, lean);
        for (let lean = -5; lean >= -180; lean--) add(90, lean);
        for (let curve = 90; curve >= 0; curve--) add(curve, -180);
        const headings = readRun(poses);
        expect(readLargestStep(headings)).toBeLessThanOrEqual(1.0001);
        //  Facing down the wall, the eye looks out over the court, as it
        //  does once the car drives off onto the floor.
        expect(
            readDegreesOff(headings.at(-1)!, walls.side.clone().negate()),
        ).toBeCloseTo(0, 6);
    });

    it("turns over the top edge onto the roof once, past the wall", () => {
        const headings = readRun(
            Array.from({ length: 181 }, (_, curve) => ({
                rotation: readOnSurface(curve, 0),
                isGrounded: true,
            })),
        );
        //  Steady into the wall well past straight up, then the one turn
        //  round a car driving onto the roof makes, as it comes to face
        //  back over the court upside down.
        for (const heading of headings.slice(0, 121))
            expect(readDegreesOff(heading, walls.side)).toBeCloseTo(0, 6);
        //  The turn round comes in one frame, about 38 degrees past the
        //  wall, and the swing eases the eye round at the stiffness.
        const turns = headings
            .slice(1)
            .map((heading, i) => Math.abs(readDegreesOff(heading, headings[i])))
            .flatMap((step, i) => (step > 1 ? [[i + 1, step]] : []));
        expect(turns).toHaveLength(1);
        expect(turns[0][0]).toBeGreaterThan(125);
        expect(turns[0][0]).toBeLessThan(131);
        expect(
            readDegreesOff(headings.at(-1)!, walls.side.clone().negate()),
        ).toBeCloseTo(0, 6);
    });

    it("reads a car driving along the wall by its nose", () => {
        const [heading] = readRun([
            { rotation: readOnSurface(90, 90), isGrounded: true },
        ]);
        expect(readDegreesOff(heading, walls.side)).toBeCloseTo(90, 6);
    });
});

/** A car that faced straight ahead on the floor, pitched `pitch` degrees
 *  nose up about its own right, then turned `lean` degrees about +y, and
 *  rolled `roll` degrees about its own nose. */
function readFlying(pitch: number, { lean = 0, roll = 0 } = {}) {
    const radians = MathUtils.degToRad;
    return new Quaternion()
        .setFromAxisAngle(up, radians(-lean))
        .multiply(
            new Quaternion().setFromAxisAngle(
                new Vector3(1, 0, 0),
                radians(pitch),
            ),
        )
        .multiply(
            new Quaternion().setFromAxisAngle(
                new Vector3(0, 0, -1),
                radians(roll),
            ),
        );
}

const ahead = new Vector3(0, 0, -1);

describe("the chase heading in the air", () => {
    //  The air keeps the nose's level part, on the side of the last
    //  frame's heading.
    it.each([30, 45, 60, 80, 89, 91, 100, 135, -30, -60, -89])(
        "reads the nose's level part %i degrees up, on the last heading's side",
        (pitch) => {
            for (const lean of [0, 15, 40, 90])
                for (const roll of [0, 45, 90, 180]) {
                    const rotation = readFlying(pitch, { lean, roll });
                    const hold = createChaseHeadingHold();
                    readChaseHeading(
                        readFlying(0),
                        { hold, isGrounded: true },
                        new Vector3(),
                    );
                    const heading = readChaseHeading(
                        rotation,
                        { hold, isGrounded: false },
                        new Vector3(),
                    );
                    const today = new Vector3();
                    readFlatFrameNear(rotation, {
                        near: ahead,
                        forward: today,
                        right: new Vector3(),
                    });
                    expect(heading.distanceTo(today)).toBeLessThan(1e-9);
                }
        },
    );

    it("keeps a loop through vertical facing where the car set out", () => {
        const poses = [{ rotation: readFlying(0), isGrounded: true }];
        for (let pitch = 1; pitch <= 360; pitch++)
            poses.push({ rotation: readFlying(pitch), isGrounded: false });
        for (const heading of readRun(poses))
            expect(readDegreesOff(heading, ahead)).toBeCloseTo(0, 6);
    });

    /** The heading before the fold, frame by frame: the nose's level
     *  part on a surface, and in the air on the side of the last frame's. */
    function readTodayRun(
        poses: { rotation: Quaternion; isGrounded: boolean }[],
    ) {
        let last: Vector3 | null = null;
        return poses.map(({ rotation, isGrounded }) => {
            const heading = new Vector3();
            if (isGrounded || !last)
                readFlatFrame(rotation, heading, new Vector3());
            else
                readFlatFrameNear(rotation, {
                    near: last,
                    forward: heading,
                    right: new Vector3(),
                });
            last = heading;
            return heading;
        });
    }

    for (const lean of [-10, -5, -2, 0, 2, 5, 10])
        it.each([1, -1])(
            `reads a jump off a wall leaning ${lean} degrees as before, the nose then pitching %i degree a frame`,
            (way) => {
                //  On the wall, then off it with the nose pitching toward
                //  the court or the wall, past vertical and on.
                const poses = [
                    { rotation: readOnSurface(90, lean), isGrounded: true },
                ];
                for (let step = 1; step <= 120; step++)
                    poses.push({
                        rotation: readOnSurface(90 + way * step, lean),
                        isGrounded: false,
                    });
                const headings = readRun(poses);
                const today = readTodayRun(poses);
                expect(readDegreesOff(headings[0], walls.side)).toBeCloseTo(
                    lean,
                    6,
                );
                for (let i = 1; i < poses.length; i++)
                    expect(headings[i].distanceTo(today[i])).toBeLessThan(1e-9);
            },
        );

    it("takes the nose's level part off a wall, leaning aside near vertical", () => {
        //  The wall's heading turns by the lean, and the air's by the
        //  nose's level part, which near vertical lies along the wall.
        const rotation = readOnSurface(90, 5);
        const [onWall, flying] = readRun([
            { rotation, isGrounded: true },
            { rotation, isGrounded: false },
        ]);
        expect(readDegreesOff(onWall, walls.side)).toBeCloseTo(5, 6);
        expect(readDegreesOff(flying, walls.side)).toBeCloseTo(90, 6);
    });
});
