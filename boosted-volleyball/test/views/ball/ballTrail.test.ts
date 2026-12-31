// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    createFlameRibbon,
    readRibbonSeen,
} from "../../../src/views/ball/flameRibbon";
import type { FlameRecord } from "../../../src/views/ball/hitWatch";
import {
    ballTrailLook,
    createBallTrail,
    createBallTrailRibbon,
    readBallTrailLength,
    readBallTrailShare,
    stepBallTrail,
    type BallTrailFrame,
} from "../../../src/views/ball/ballTrail";

//  The ball's own trail: thin, in the colour of the side whose touch the
//  ball flies on, shown while the ball is fast.

const speeds = {
    from: tuningDefaults.ballSpeedTrailFrom,
    whole: tuningDefaults.ballSpeedTrailWhole,
};

/** A flight launched at 0 s along x at `speed`, the touch's `launches`. */
function flight(
    speed: number,
    launches = 1,
    changes: Partial<FlameRecord> = {},
): FlameRecord {
    return {
        atSeconds: 0,
        position: { x: 0, y: 3, z: 0 },
        velocity: { x: speed, y: 0, z: 0 },
        gravity: { x: 0, y: -9.8, z: 0 },
        held: false,
        launches,
        ...changes,
    };
}

/** A frame of a ball flying along x at `speed`, `seconds` in. */
function fly(
    seconds: number,
    speed: number,
    changes: Partial<BallTrailFrame> = {},
): BallTrailFrame {
    return {
        drawn: new Vector3(speed * seconds, 3, 0),
        drawnSeconds: seconds,
        delta: 1 / 60,
        isPlaced: false,
        isBetween: false,
        flight: flight(speed),
        speed,
        side: Side.Blue,
        ...changes,
    };
}

describe("the ball's trail", () => {
    it.for([
        { name: "a soft touch's", speed: 7, share: [0, 0] },
        { name: "a solid hit's", speed: 14, share: [0.2, 0.8] },
        { name: "a smash's", speed: 22, share: [1, 1] },
    ])("shows $share of itself at $name speed", ({ speed, share }) => {
        const shown = readBallTrailShare(speed, speeds);
        expect(shown).toBeGreaterThanOrEqual(share[0] ?? 0);
        expect(shown).toBeLessThanOrEqual(share[1] ?? 0);
    });

    it.for([
        { name: "where it starts", speed: speeds.from, widths: 0.9 },
        { name: "once whole", speed: speeds.whole, widths: 2 },
    ])(
        "runs past the ball's back by $widths of its widths $name",
        ({ speed, widths }) => {
            //  The ribbon's head is at the ball's leading side and the laid
            //  flight runs back from its centre, as long as the flight it
            //  reads back, or its longest, whichever is shorter.
            //  These widths assume a 1.15 m ball. At 1.5 m, the same
            //  0.4 seconds of flight leaves only 0.83 and 1.9 widths.
            const radius = 1.15;
            const laid = Math.min(
                ballTrailLook.seconds * speed,
                readBallTrailLength(radius, readBallTrailShare(speed, speeds)),
            );
            expect((laid - radius) / (radius * 2)).toBeGreaterThanOrEqual(
                widths,
            );
        },
    );

    it("draws while the ball is fast and fades once it slows", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 20; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        expect(trail.opacity).toBe(1);
        expect(trail.track.count).toBe(20);
        for (let frame = 20; frame < 40; frame++)
            stepBallTrail(trail, fly(frame / 60, 5), speeds);
        expect(trail.opacity).toBe(0);
    });

    it("takes the colour of the side whose touch the ball flies on, and starts again at each new touch", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        expect(trail.side).toBe(Side.Blue);
        stepBallTrail(
            trail,
            fly(10 / 60, 20, { flight: flight(20, 2), side: Side.Orange }),
            speeds,
        );
        expect(trail.side).toBe(Side.Orange);
        expect(trail.track.count).toBe(1);
    });

    it("starts again where the ball was put somewhere, and lays nothing between", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        stepBallTrail(trail, fly(10 / 60, 20, { isPlaced: true }), speeds);
        expect(trail.track.count).toBe(1);
        stepBallTrail(trail, fly(11 / 60, 20, { isBetween: true }), speeds);
        expect(trail.track.count).toBe(1);
    });

    it("draws nothing for a ball no side touched", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(trail, fly(frame / 60, 20, { side: null }), speeds);
        expect(trail.opacity).toBe(0);
    });

    it("shows none at a soft touch that follows a fast hit, though the fast one still showed", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        expect(trail.opacity).toBe(1);
        const soft = flight(7, 2);
        stepBallTrail(
            trail,
            fly(10 / 60, 7, { flight: soft, side: Side.Orange }),
            speeds,
        );
        expect(trail.opacity).toBe(0);
        stepBallTrail(
            trail,
            fly(11 / 60, 7, { flight: soft, side: Side.Orange }),
            speeds,
        );
        expect(trail.opacity).toBe(0);
    });

    it("starts again where the room's flight for the same touch differs from the guess", () => {
        const trail = createBallTrail();
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        //  The room accepts touch 1 on another path: same count, new flight.
        const accepted = flight(20, 1, { velocity: { x: 18, y: 6, z: 0 } });
        stepBallTrail(trail, fly(10 / 60, 20, { flight: accepted }), speeds);
        expect(trail.track.count).toBe(1);
        stepBallTrail(trail, fly(11 / 60, 20, { flight: accepted }), speeds);
        expect(trail.track.count).toBe(2);
    });

    it("starts again from the first frame where the drawn clock steps back", () => {
        const trail = createBallTrail();
        for (let frame = 10; frame < 20; frame++)
            stepBallTrail(trail, fly(frame / 60, 20), speeds);
        stepBallTrail(trail, fly(5 / 60, 20), speeds);
        expect(trail.track.count).toBe(1);
        stepBallTrail(trail, fly(6 / 60, 20), speeds);
        expect(trail.track.count).toBe(2);
    });

    it("starts again where a held ball is launched", () => {
        const trail = createBallTrail();
        const held = flight(0, 1, { held: true });
        for (let frame = 0; frame < 10; frame++)
            stepBallTrail(
                trail,
                fly(frame / 60, 0, {
                    flight: held,
                    drawn: new Vector3(0, 3, 0),
                }),
                speeds,
            );
        expect(trail.opacity).toBe(0);
        const launched = flight(20, 1, { atSeconds: 10 / 60 });
        stepBallTrail(trail, fly(10 / 60, 20, { flight: launched }), speeds);
        expect(trail.track.count).toBe(1);
        expect(trail.opacity).toBe(1);
    });

    it.for([
        {
            name: "hit away at 25° off the line of sight",
            degrees: 25,
            seen: [1, 1],
            tail: [0.2, 0.45],
        },
        {
            name: "hit away at 10°",
            degrees: 10,
            seen: [0.3, 0.7],
            tail: [0, 0],
        },
        {
            name: "straight down the line of sight",
            degrees: 3,
            seen: [0, 0],
            tail: [0, 0],
        },
    ])("shows $seen of itself for a ball $name", ({ degrees, seen, tail }) => {
        //  Each ribbon as its material reads its look: the thin trail fades
        //  end on later than the hit's tail.
        const cosine = Math.cos((degrees * Math.PI) / 180);
        const shown = readRibbonSeen(createBallTrailRibbon().look, cosine);
        const tailShown = readRibbonSeen(createFlameRibbon().look, cosine);
        expect(shown).toBeGreaterThanOrEqual(seen[0] ?? 0);
        expect(shown).toBeLessThanOrEqual(seen[1] ?? 0);
        expect(tailShown).toBeGreaterThanOrEqual(tail[0] ?? 0);
        expect(tailShown).toBeLessThanOrEqual(tail[1] ?? 0);
    });
});
