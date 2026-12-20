// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createSwivel,
    lookYawMost,
    readStickLook,
    readStickTravel,
    turnMouseLook,
    turnSwivel,
} from "../../../src/views/camera/stickLook";

//  The right stick's look: across turns the view round the car, up and
//  down tips it, each as far as the stick is pushed, as Rocket League's
//  stick does.

/** The engine's look for the stick's travel `x` and `y` past its dead
 *  zone: the direction times the travel squared, times the player's
 *  Controller look sensitivity, its up inverted where the player asked. */
function readEngineLook(
    x: number,
    y: number,
    sensitivity = 1,
    isInverted = false,
) {
    const scale = Math.hypot(x, y) * sensitivity;
    return { x: x * scale, y: (isInverted ? -y : y) * scale };
}

const degrees = (radians: number) => (radians * 180) / Math.PI;

describe("the stick's travel", () => {
    it.each([
        { name: "a third right", x: 1 / 3, y: 0 },
        { name: "full back", x: 0, y: -1 },
        { name: "half forward left", x: -0.35, y: 0.35 },
    ])("reads $name at any look sensitivity", ({ x, y }) => {
        for (const sensitivity of [0.5, 1, 2]) {
            const look = readEngineLook(x, y, sensitivity);
            const travel = readStickTravel(look, sensitivity);
            expect(travel.x).toBeCloseTo(x, 6);
            expect(travel.y).toBeCloseTo(y, 6);
        }
    });

    it("reads none at rest or at no look sensitivity", () => {
        for (const sensitivity of [0, 1]) {
            const travel = readStickTravel({ x: 0, y: 0 }, sensitivity);
            expect(travel.x).toBe(0);
            expect(travel.y).toBe(0);
        }
    });
});

/** The stick at `angle` degrees from straight forward, right positive,
 *  pushed `push` of the way. */
function readStick(angle: number, push: number) {
    const radians = (angle * Math.PI) / 180;
    return { x: Math.sin(radians) * push, y: Math.cos(radians) * push };
}

//  The mapping: the stick's travel across turns the view's yaw, left
//  positive, and its travel up and down the view's pitch, up positive,
//  each in proportion. A full push in any direction reaches the edge of
//  the look's reach, the diagonal both edges at once.
describe("the stick's look", () => {
    it.each([
        { name: "at rest", angle: 0, push: 0, yaw: 0, pitch: 0 },
        { name: "full forward", angle: 0, push: 1, yaw: 0, pitch: 30 },
        { name: "full back", angle: 180, push: 1, yaw: 0, pitch: -50 },
        { name: "full right", angle: 90, push: 1, yaw: -125, pitch: 0 },
        { name: "full left", angle: -90, push: 1, yaw: 125, pitch: 0 },
        {
            name: "full forward right",
            angle: 45,
            push: 1,
            yaw: -125,
            pitch: 30,
        },
        { name: "full forward left", angle: -45, push: 1, yaw: 125, pitch: 30 },
        { name: "full back right", angle: 135, push: 1, yaw: -125, pitch: -50 },
        { name: "full back left", angle: -135, push: 1, yaw: 125, pitch: -50 },
        {
            name: "a third right",
            angle: 90,
            push: 1 / 3,
            yaw: -125 / 3,
            pitch: 0,
        },
        { name: "half forward", angle: 0, push: 0.5, yaw: 0, pitch: 15 },
        { name: "half back", angle: 180, push: 0.5, yaw: 0, pitch: -25 },
        {
            name: "half forward right",
            angle: 45,
            push: 0.5,
            yaw: -62.5,
            pitch: 15,
        },
        {
            name: "full, a third of the way from right to forward",
            angle: 60,
            push: 1,
            yaw: -125,
            pitch: (30 * Math.cos(Math.PI / 3)) / Math.sin(Math.PI / 3),
        },
        { name: "right past a full push", angle: 90, push: 1.2, yaw: -125 },
        { name: "back past a full push", angle: 180, push: 1.2, pitch: -50 },
    ])("looks $name", ({ angle, push, yaw = 0, pitch = 0 }) => {
        const { x, y } = readStick(angle, push);
        const look = readStickLook(x, y);
        expect(degrees(look.yaw)).toBeCloseTo(yaw, 6);
        expect(degrees(look.pitch)).toBeCloseTo(pitch, 6);
    });

    it("gives each call its own look, kept after the next", () => {
        const right = readStickLook(1, 0);
        const up = readStickLook(0, 1);
        expect(degrees(right.yaw)).toBeCloseTo(-125, 6);
        expect(right.pitch).toBeCloseTo(0, 9);
        expect(up.yaw).toBeCloseTo(0, 9);
        expect(degrees(up.pitch)).toBeCloseTo(30, 6);
    });

    it("turns a third of the way right at any look sensitivity", () => {
        for (const sensitivity of [0.5, 1, 2]) {
            const look = readEngineLook(1 / 3, 0, sensitivity);
            const { x, y } = readStickTravel(look, sensitivity);
            expect(degrees(readStickLook(x, y).yaw)).toBeCloseTo(-125 / 3, 6);
        }
    });

    it("looks down on a push up where the player inverted the look", () => {
        const look = readEngineLook(0, 1, 1, true);
        const { x, y } = readStickTravel(look, 1);
        expect(degrees(readStickLook(x, y).pitch)).toBeCloseTo(-50, 6);
    });

    //  The target never jumps while the stick stays pushed, wherever it
    //  goes round.
    it.each([0.3, 0.7, 1])(
        "moves the look smoothly as the stick sweeps round at a push of %s",
        (push) => {
            let last = readStickLook(0, push);
            let lastYaw = last.yaw;
            let lastPitch = last.pitch;
            for (let step = 1; step <= 720; step++) {
                const { x, y } = readStick(step / 2, push);
                last = readStickLook(x, y);
                expect(Math.abs(last.yaw - lastYaw)).toBeLessThan(0.05);
                expect(Math.abs(last.pitch - lastPitch)).toBeLessThan(0.05);
                lastYaw = last.yaw;
                lastPitch = last.pitch;
            }
        },
    );
});

//  The live frame: the engine's look at the default sensitivity, a frame
//  at 60 Hz.
const frame = 1 / 60;

describe("the swivel", () => {
    it("turns straight across, never round behind, from a full left to a full right", () => {
        const swivel = createSwivel();
        const left = readStick(-90, 1);
        const right = readStick(90, 1);
        for (let step = 0; step < 240; step++)
            turnSwivel(swivel, readEngineLook(left.x, left.y), 1, frame);
        let last = swivel.yaw;
        for (let step = 0; step < 240; step++) {
            const yaw = turnSwivel(
                swivel,
                readEngineLook(right.x, right.y),
                1,
                frame,
            ).yaw;
            expect(yaw).toBeLessThanOrEqual(last + 1e-9);
            expect(Math.abs(yaw)).toBeLessThanOrEqual(lookYawMost + 1e-9);
            last = yaw;
        }
        expect(degrees(last)).toBeCloseTo(-125, 1);
    });

    it("comes home from a look up and aside once let go", () => {
        const swivel = createSwivel();
        const corner = readStick(-45, 1);
        for (let step = 0; step < 240; step++)
            turnSwivel(swivel, readEngineLook(corner.x, corner.y), 1, frame);
        for (let step = 0; step < 300; step++)
            turnSwivel(swivel, { x: 0, y: 0 }, 1, frame);
        expect(swivel.yaw).toBe(0);
        expect(swivel.pitch).toBe(0);
    });
});

describe("the swivel's pace", () => {
    /** Seconds until the swivel stands within 5% of the way to where it
     *  settles, from rest at `angle` and `push`, on the axis named. */
    function readSettleSeconds(
        angle: number,
        push: number,
        axis: "yaw" | "pitch",
        sensitivity = 1,
    ) {
        const swivel = createSwivel();
        const { x, y } = readStick(angle, push);
        const look = readEngineLook(x, y, sensitivity);
        const target = readStickLook(x, y)[axis];
        for (let step = 1; step <= 600; step++) {
            turnSwivel(swivel, look, sensitivity, frame);
            if (Math.abs(swivel[axis] - target) <= 0.05 * Math.abs(target))
                return step * frame;
        }
        return Infinity;
    }

    it.each([
        { name: "a small look aside", angle: 90, push: 0.2, axis: "yaw" },
        { name: "a full look aside", angle: 90, push: 1, axis: "yaw" },
        { name: "a full look up", angle: 0, push: 1, axis: "pitch" },
        { name: "a full look down", angle: 180, push: 1, axis: "pitch" },
        { name: "the diagonal's yaw", angle: 45, push: 1, axis: "yaw" },
        { name: "the diagonal's pitch", angle: 45, push: 1, axis: "pitch" },
    ] as const)("settles $name in about a second", ({ angle, push, axis }) => {
        const seconds = readSettleSeconds(angle, push, axis);
        expect(seconds).toBeGreaterThan(1.15);
        expect(seconds).toBeLessThan(1.25);
    });

    it.each(["yaw", "pitch"] as const)(
        "returns 95% of the way home on its %s in about 0.6 seconds",
        (axis) => {
            const swivel = createSwivel();
            const push = readStick(axis === "yaw" ? 90 : 180, 1);
            for (let step = 0; step < 300; step++)
                turnSwivel(swivel, readEngineLook(push.x, push.y), 1, frame);
            const start = Math.abs(swivel[axis]);
            const turns: number[] = [];
            let seconds = 0;
            //  At most three seconds, so a swivel that never returns fails
            //  rather than hangs.
            for (let step = 0; step < 180; step++) {
                if (Math.abs(swivel[axis]) <= 0.05 * start) break;
                const before = Math.abs(swivel[axis]);
                turnSwivel(swivel, { x: 0, y: 0 }, 1, frame);
                turns.push(before - Math.abs(swivel[axis]));
                seconds += frame;
            }
            expect(Math.abs(swivel[axis])).toBeLessThanOrEqual(0.05 * start);
            expect(seconds).toBeGreaterThanOrEqual(0.55);
            expect(seconds).toBeLessThanOrEqual(0.65);
            expect(turns[turns.length - 1]).toBeLessThan(turns[0] / 4);
        },
    );

    it("swivels faster at a higher look sensitivity", () => {
        expect(readSettleSeconds(90, 1, "yaw", 2)).toBeLessThan(
            readSettleSeconds(90, 1, "yaw", 1),
        );
    });
});

//  The mouse, its middle button held, turns the same look within the same
//  reach, and the player's Invert look turns its up and down over.
describe("the mouse look", () => {
    it.each([
        { name: "far right", dx: 4000, dy: 0, yaw: -125, pitch: 0 },
        { name: "far left", dx: -4000, dy: 0, yaw: 125, pitch: 0 },
        { name: "far up", dx: 0, dy: -4000, yaw: 0, pitch: 30 },
        { name: "far down", dx: 0, dy: 4000, yaw: 0, pitch: -50 },
        {
            name: "a little up and right",
            dx: 20,
            dy: -20,
            yaw: -5.73,
            pitch: 5.73,
        },
    ])(
        "holds a move $name within the stick's reach",
        ({ dx, dy, yaw, pitch }) => {
            const swivel = createSwivel();
            turnMouseLook(swivel, { x: dx, y: dy }, false);
            expect(degrees(swivel.yaw)).toBeCloseTo(yaw, 1);
            expect(degrees(swivel.pitch)).toBeCloseTo(pitch, 1);
        },
    );

    it("looks down on a move up where the player inverted the look", () => {
        const swivel = createSwivel();
        turnMouseLook(swivel, { x: 0, y: -4000 }, true);
        expect(degrees(swivel.pitch)).toBeCloseTo(-50, 6);
    });

    it("eases home from where the mouse left it once its button is let go", () => {
        const swivel = createSwivel();
        turnMouseLook(swivel, { x: 300, y: -100 }, false);
        let last = Math.hypot(swivel.yaw, swivel.pitch);
        for (let step = 0; step < 300; step++) {
            turnSwivel(swivel, { x: 0, y: 0 }, 1, frame);
            const gap = Math.hypot(swivel.yaw, swivel.pitch);
            expect(gap).toBeLessThanOrEqual(last + 1e-9);
            last = gap;
        }
        expect(last).toBe(0);
    });
});
