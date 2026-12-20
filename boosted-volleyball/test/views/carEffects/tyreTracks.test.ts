import { describe, expect, it } from "vitest";
import {
    createTrackRibbon,
    cutSpacing,
    liftTrack,
    pressTrack,
    trackReach,
    type TrackRibbon,
    type TyrePress,
} from "../../../src/views/carEffects/tyreTracks";

const tyre: TyrePress = {
    x: 0,
    z: 0,
    moveX: 0,
    moveZ: -1,
    rollX: 0,
    rollZ: -1,
    strength: 1,
    seconds: 1,
};

/** Rolls a tyre `metres` ahead from `from`, a frame each 5 cm. */
function rollTyre(ribbon: TrackRibbon, metres: number, from = 0) {
    for (let at = 0; at <= metres; at += 0.05)
        pressTrack(ribbon, { ...tyre, z: from - at });
}

/** The drawn pieces' lengths along the track: those with sand pressed at
 *  either end. */
function readDrawnLengths({ mesh, place, mark }: TrackRibbon) {
    const index = mesh.geometry.index;
    if (!index) throw new Error("the ribbon has no index");
    const lengths: number[] = [];
    for (let at = 0; at < index.count; at += 6) {
        const here = index.getX(at);
        const next = index.getX(at + 2);
        if (mark.getX(here) === 0 && mark.getX(next) === 0) continue;
        const middle = (left: number) => ({
            x: (place.getX(left) + place.getX(left + 1)) / 2,
            z: (place.getZ(left) + place.getZ(left + 1)) / 2,
        });
        const [a, b] = [middle(here), middle(next)];
        lengths.push(Math.hypot(a.x - b.x, a.z - b.z));
    }
    return lengths;
}

describe("a tyre's track", () => {
    it("follows the tyre without a gap", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 10);
        const drawn = readDrawnLengths(ribbon);
        expect(drawn.reduce((sum, length) => sum + length, 0)).toBeCloseTo(
            10,
            1,
        );
        expect(Math.max(...drawn)).toBeLessThan(cutSpacing + 0.06);
    });

    it("never joins its newest cut to its oldest", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 90);
        expect(Math.max(...readDrawnLengths(ribbon))).toBeLessThan(
            cutSpacing + 0.06,
        );
    });

    it.each([
        { name: "a car at its boost's speed", step: 23 / 100, lifts: false },
        { name: "a slow page", step: 23 / 30, lifts: false },
        { name: "a car that hops along", step: 23 / 100, lifts: true },
    ])("takes back no cut $name still shows", ({ step, lifts }) => {
        const ribbon = createTrackRibbon();
        const { mark } = ribbon;
        const readMarks = () => Float32Array.from(mark.array);
        let before = readMarks();
        for (let frame = 0; frame < 3000; frame++) {
            pressTrack(ribbon, { ...tyre, z: -step * frame });
            if (lifts && frame % 40 === 39) liftTrack(ribbon);
            const now = readMarks();
            const tyreAt = ribbon.mesh.userData.along as number;
            for (let at = 0; at < now.length; at += 4) {
                const [strength = 0, , along = 0] = before.subarray(at, at + 3);
                const isTaken = strength > 0 && now[at] === 0;
                //  The cut under a tyre that lifts ends its own track.
                if (isTaken && tyreAt - along > 1)
                    expect(tyreAt - along).toBeGreaterThan(trackReach);
            }
            before = now;
        }
        expect(ribbon.along).toBeGreaterThan(trackReach * 2);
    });

    it("ends where the tyre leaves the sand and starts again where it lands", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 3);
        liftTrack(ribbon);
        rollTyre(ribbon, 3, -5);
        expect(Math.max(...readDrawnLengths(ribbon))).toBeLessThan(
            cutSpacing + 0.06,
        );
    });

    it("draws no line to where a car is set down", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 3);
        rollTyre(ribbon, 3, 20);
        expect(Math.max(...readDrawnLengths(ribbon))).toBeLessThan(
            cutSpacing + 0.06,
        );
    });

    it("draws no line to a car set down close by, once its track is ended", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 3);
        liftTrack(ribbon);
        //  1.5 m back from where it stood, within a tyre's own reach.
        rollTyre(ribbon, 1, -1.5);
        expect(Math.max(...readDrawnLengths(ribbon))).toBeLessThan(
            cutSpacing + 0.06,
        );
    });

    it("is wider where the tyre slides sideways", () => {
        const rolling = createTrackRibbon();
        const sliding = createTrackRibbon();
        rollTyre(rolling, 2);
        for (let at = 0; at <= 2; at += 0.05)
            pressTrack(sliding, { ...tyre, z: -at, rollX: 1, rollZ: 0 });
        const readWidth = ({ place, head }: TrackRibbon) =>
            Math.abs(place.getX(head * 2) - place.getX(head * 2 + 1));
        expect(readWidth(rolling)).toBeCloseTo(0.1);
        expect(readWidth(sliding)).toBeCloseTo(0.32);
    });

    it("writes nothing while the tyre stands", () => {
        const ribbon = createTrackRibbon();
        rollTyre(ribbon, 2);
        const { version } = ribbon.place;
        const last = { ...tyre, z: ribbon.z };
        pressTrack(ribbon, last);
        pressTrack(ribbon, last);
        expect(ribbon.place.version).toBe(version);
    });
});
