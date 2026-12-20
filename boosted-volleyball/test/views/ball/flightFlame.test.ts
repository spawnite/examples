// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { HitTier } from "../../../src/ball/hitTier";
import { Side } from "../../../src/rules/sides";
import {
    clearFlameTrack,
    createFlameTrack,
    createHeldFlame,
    isRimOnFlight,
    noteFlamePoint,
    readFlameLook,
    sampleFlame,
    stepHeldFlame,
    type FlameFrame,
    type HeldFlame,
} from "../../../src/views/ball/flightFlame";

//  The flight's flame: the drawn ball's last moments, sampled into the
//  ribbon's few points by the hit's heat.

/** A track of a ball flying along +x at `speed` for `seconds`, a frame at
 *  120 a second. */
function flyStraight(speed: number, seconds: number) {
    const track = createFlameTrack();
    for (let frame = 0; frame * (1 / 120) <= seconds + 1e-9; frame++) {
        const at = frame / 120;
        noteFlamePoint(track, at, new Vector3(speed * at, 2, 0));
    }
    return track;
}

const points = () => Array.from({ length: 12 }, () => new Vector3());

describe("sampleFlame", () => {
    it("lays its points evenly over the seconds asked, the newest first", () => {
        const out = points();
        const count = sampleFlame(
            flyStraight(10, 0.5),
            { seconds: 0.1, maxLength: 100, count: 11 },
            out,
        );
        expect(count).toBe(11);
        expect(out[0]?.x).toBeCloseTo(5);
        expect(out[10]?.x).toBeCloseTo(4);
        expect(out[5]?.x).toBeCloseTo(4.5);
    });

    it("stops at the longest a flame may be", () => {
        const out = points();
        const count = sampleFlame(
            flyStraight(30, 0.5),
            { seconds: 0.14, maxLength: 1.5, count: 12 },
            out,
        );
        expect(count).toBe(12);
        expect((out[0]?.x ?? 0) - (out[11]?.x ?? 0)).toBeCloseTo(1.5, 3);
        for (const [index, point] of out.slice(1).entries())
            expect(point.x).toBeLessThan(out[index]?.x ?? 0);
    });

    it("reaches back no further than the track holds", () => {
        const out = points();
        const count = sampleFlame(
            flyStraight(10, 0.05),
            { seconds: 0.14, maxLength: 100, count: 8 },
            out,
        );
        expect(count).toBe(8);
        expect(out[7]?.x).toBeCloseTo(0);
        expect(out[0]?.x).toBeCloseTo(0.5);
    });

    it("draws nothing from a single point, nor after the track is cleared", () => {
        const track = createFlameTrack();
        const out = points();
        const look = { seconds: 0.1, maxLength: 10, count: 8 };
        noteFlamePoint(track, 0, new Vector3());
        expect(sampleFlame(track, look, out)).toBe(0);
        noteFlamePoint(track, 1 / 120, new Vector3(0.1, 0, 0));
        expect(sampleFlame(track, look, out)).toBe(8);
        clearFlameTrack(track);
        expect(sampleFlame(track, look, out)).toBe(0);
    });
});

describe("readFlameLook", () => {
    it("reads back 0.6 s of flight, which three of the ball's widths cut short from about 11.5 m/s up", () => {
        expect(readFlameLook(false).seconds).toBeCloseTo(0.6);
    });

    it("lays 12 points and 8 at Low", () => {
        expect(readFlameLook(false).count).toBe(12);
        expect(readFlameLook(true).count).toBe(8);
    });
});

describe("the flame's track", () => {
    it("holds 0.6 s of frames at 360 a second", () => {
        const track = createFlameTrack();
        for (let frame = 0; frame <= 216; frame++)
            noteFlamePoint(track, frame / 360, new Vector3(frame, 0, 0));
        const out = points();
        sampleFlame(track, { seconds: 0.6, maxLength: 1000, count: 12 }, out);
        expect(out[11]?.x).toBeCloseTo(0);
    });
});

describe("stepHeldFlame", () => {
    /** The flame `readFlame` answers for launch `launch` from `from`, on
     *  a flight along `along`. */
    const burning = (
        launch: number,
        from: number,
        along = 20,
        glow = 1,
        tier = HitTier.Heavy,
    ) => ({
        launch,
        heat: 0.5,
        tier,
        glow,
        side: Side.Blue,
        from,
        record: {
            atSeconds: from,
            position: new Vector3(0, 3, 0),
            velocity: new Vector3(along, 0, 0),
            gravity: new Vector3(0, -9.81, 0),
            held: false,
            launches: launch,
        },
    });

    /** Draws `frames` frames at 120 a second of the ball flying along +x at
     *  20 m/s, 3 m up, from the drawn moment `seconds`, with `flame`. */
    function fly(
        held: HeldFlame,
        flame: ReturnType<typeof burning> | null,
        {
            seconds = 0,
            frames = 6,
            ...rest
        }: Partial<FlameFrame> & { seconds?: number; frames?: number } = {},
    ) {
        for (let frame = 0; frame < frames; frame++) {
            const at = seconds + frame / 120;
            stepHeldFlame(held, flame, {
                drawn: new Vector3(20 * at, 3, 0),
                drawnSeconds: at,
                delta: 1 / 120,
                isPlaced: false,
                isBetween: false,
                ...rest,
            });
        }
    }

    const sampled = (held: HeldFlame) => {
        const out = points();
        const laid = sampleFlame(
            held.track,
            {
                seconds: 0.14,
                maxLength: 100,
                count: 12,
                since: held.since,
                until: held.until,
            },
            out,
        );
        return out.slice(0, laid);
    };

    it("draws from the flame's own start alone, never the flight before it", () => {
        const held = createHeldFlame();
        fly(held, null, { frames: 12 });
        fly(held, burning(4, 0.1), { seconds: 0.1, frames: 6 });
        expect(held.opacity).toBe(1);
        const laid = sampled(held);
        expect(laid.length).toBeGreaterThan(1);
        for (const point of laid)
            expect(point.x).toBeGreaterThanOrEqual(20 * 0.1 - 1e-6);
    });

    it("is as whole as the flame's glow while it burns", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0, 20, 0.4));
        expect(held.opacity).toBeCloseTo(0.4);
    });

    it("fades on the stretch it last drew, with its own hit's heat, tier and side", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0, 20, 1, HitTier.Heavy));
        expect(held.tier).toBe(HitTier.Heavy);
        fly(held, burning(4, 0, 20, 1, HitTier.Medium));
        expect(held.tier).toBe(HitTier.Medium);
        const until = held.until;
        fly(held, null, { seconds: 0.05, frames: 3 });
        expect(held.opacity).toBeLessThan(1);
        expect(held.opacity).toBeGreaterThan(0);
        expect(held.until).toBe(until);
        expect(held.heat).toBe(0.5);
        expect(held.tier).toBe(HitTier.Medium);
        expect(held.side).toBe(Side.Blue);
        for (const point of sampled(held))
            expect(point.x).toBeLessThanOrEqual(20 * until + 1e-6);
    });

    it("keeps the rim on the flight it burned on, and never on another", () => {
        const held = createHeldFlame();
        const lit = burning(4, 0);
        fly(held, lit);
        expect(isRimOnFlight(held, lit.record)).toBe(true);
        //  Fading on the same flight past its window.
        fly(held, null, { seconds: 0.05, frames: 3 });
        expect(held.opacity).toBeGreaterThan(0);
        expect(isRimOnFlight(held, lit.record)).toBe(true);
        //  A light touch, the room's confirmed one or a refused guess's
        //  launch flown again: a new flight with no glow of its own.
        const touched = burning(5, 0.08, -6).record;
        expect(isRimOnFlight(held, touched)).toBe(false);
        expect(isRimOnFlight(held, burning(3, -0.5).record)).toBe(false);
        expect(isRimOnFlight(held, null)).toBe(false);
    });

    it("drops the rim where the ball was put somewhere while lit", () => {
        const held = createHeldFlame();
        const lit = burning(4, 0);
        fly(held, lit);
        fly(held, null, { seconds: 0.05, frames: 1, isPlaced: true });
        expect(held.opacity).toBe(0);
        expect(isRimOnFlight(held, lit.record)).toBe(false);
    });

    it("keeps its track where the flame burns on the same flight, and starts it again on another", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0));
        //  The room's identical launch: the same flight.
        fly(held, burning(4, 0), { seconds: 0.05, frames: 1 });
        expect(held.track.count).toBe(7);
        //  A correction of the same launch, and then the refused guess's
        //  earlier launch flown again, each while the drawn clock runs on.
        fly(held, burning(4, 0, 24), { seconds: 0.06, frames: 1 });
        expect(held.track.count).toBe(1);
        fly(held, burning(4, 0, 24), { seconds: 0.07, frames: 1 });
        fly(held, burning(3, 0), { seconds: 0.08, frames: 1 });
        expect(held.track.count).toBe(1);
        expect(held.opacity).toBe(1);
    });

    it("joins no frame drawn while nothing burned, as a light guess's path the room refuses", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0));
        fly(held, null, { seconds: 0.05, frames: 3 });
        expect(held.track.count).toBe(6);
        fly(held, burning(4, 0), { seconds: 0.08, frames: 1 });
        expect(held.track.count).toBe(1);
    });

    it("cuts the track where the ball was put somewhere, however near", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0));
        fly(held, null, { seconds: 0.05, frames: 1, isPlaced: true });
        expect(held.opacity).toBe(0);
        expect(held.track.count).toBeLessThanOrEqual(1);
    });

    it("notes no frame drawn between where the ball left and where it was put", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0));
        fly(held, null, { seconds: 0.05, frames: 2, isBetween: true });
        expect(held.track.count).toBe(6);
    });

    it("starts the track again where the drawn clock steps back", () => {
        const held = createHeldFlame();
        fly(held, burning(4, 0), { seconds: 1 });
        fly(held, burning(4, 0), { seconds: 0.5, frames: 1 });
        expect(held.track.count).toBe(1);
    });
});
