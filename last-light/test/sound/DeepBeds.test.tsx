// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { readyRendererForTest } from "@spawnite/engine";
import {
    deepDrone,
    deepWind,
    edgeWindDrone,
    lanternWarmth,
    nightCrickets,
} from "@spawnite/assets/sounds";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bandStarts, Band } from "../../src/gathering/bands";
import { lineRadius, pinePosition } from "../../src/lantern/claims";
import { ClaimBed, DeepBeds } from "../../src/sound/DeepBeds";
import { ShotAcoustics } from "../../src/sound/acoustics";

//  The Deep's beds as zones: the woods' crickets under everything, one bed
//  for each band past the line, and a claim's warm bed inside its light,
//  above them all, while its lantern burns.

type Zone = Record<string, unknown> & {
    contains?: (position: { x: number; y: number; z: number }) => boolean;
};
const zones = vi.hoisted(() => [] as Zone[]);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    AmbienceZone: (props: Zone) => {
        zones.push(props);
        return null;
    },
}));
afterEach(() => {
    zones.length = 0;
});

/** A place `depth` metres past the line, due east of the Pine. */
const pastLine = (depth: number) => ({
    x: pinePosition.x + lineRadius + depth,
    y: 3,
    z: pinePosition.z,
});

/** The acoustics named at `place`: the highest priority of the zones
 *  holding it that name any, as the engine reads them. */
function readAcoustics(place: { x: number; y: number; z: number }) {
    const naming = zones.filter(
        (zone) =>
            zone.acoustics !== undefined &&
            (zone.global === true || zone.contains?.(place) === true),
    );
    naming.sort(
        (a, b) => ((b.priority as number) ?? 0) - ((a.priority as number) ?? 0),
    );
    return naming[0]?.acoustics;
}

/** The bed that leads at `place`: the highest priority of the zones
 *  holding it. */
function readLead(place: { x: number; y: number; z: number }) {
    const holding = zones.filter(
        (zone) => zone.global === true || zone.contains?.(place) === true,
    );
    holding.sort(
        (a, b) => ((b.priority as number) ?? 0) - ((a.priority as number) ?? 0),
    );
    return holding[0]?.url;
}

describe("the Deep's beds", () => {
    it("plays the woods inside the line and each band's bed past it, a drone under the edge's wind", async () => {
        await readyRendererForTest();
        await create(<DeepBeds />);
        expect(readLead(pastLine(-20))).toBe(nightCrickets);
        expect(readLead(pastLine(10))).toBe(edgeWindDrone);
        expect(readLead(pastLine(bandStarts[Band.Second] + 10))).toBe(deepWind);
        expect(readLead(pastLine(bandStarts[Band.Third] + 10))).toBe(deepDrone);
        expect(readLead(pastLine(bandStarts[Band.Fourth] + 10))).toBe(
            deepDrone,
        );
    });

    it("names the bowl's acoustics open inside the line and the wood's past it, so a shot's tail answers there", async () => {
        await readyRendererForTest();
        await create(<DeepBeds />);
        expect(readAcoustics(pastLine(-20))).toBe(ShotAcoustics.Open);
        for (const depth of [10, 120, 300, 420])
            expect(readAcoustics(pastLine(depth))).toBe(ShotAcoustics.Forest);
    });

    it("turns from the woods to the Deep within the first second of a crossing", async () => {
        await readyRendererForTest();
        await create(<DeepBeds />);
        const bedOf = (url: string) => zones.find((zone) => zone.url === url);
        //  The crickets fall silent at once, the edge's wind rises in a
        //  second, and a band's edge deeper in drifts over 3 s.
        expect(bedOf(nightCrickets)?.fadeOutSeconds).toBeLessThanOrEqual(0.5);
        expect(bedOf(edgeWindDrone)?.fadeInSeconds).toBeLessThanOrEqual(1);
        expect(bedOf(deepWind)?.fadeInSeconds).toBe(3);
    });

    it("holds each band's bed in exactly one zone", async () => {
        await readyRendererForTest();
        await create(<DeepBeds />);
        for (const depth of [5, 120, 300, 420])
            expect(
                zones.filter((zone) => zone.contains?.(pastLine(depth))),
            ).toHaveLength(1);
    });
});

describe("a claim's bed", () => {
    it("plays the warm bed within the light's radius above every band, while it burns", async () => {
        await readyRendererForTest();
        const at = { x: pinePosition.x + 40, z: pinePosition.z };
        const renderer = await create(<ClaimBed at={at} radius={14} isLit />);
        const [bed] = zones;
        expect(bed.url).toBe(lanternWarmth);
        //  On the ground: 13 m out holds at any height, 15 m out does not.
        expect(bed.contains?.({ x: at.x + 13, y: 30, z: at.z })).toBe(true);
        expect(bed.contains?.({ x: at.x, y: 0, z: at.z - 15 })).toBe(false);
        await create(<DeepBeds />);
        const bands = zones.slice(1);
        for (const band of bands)
            expect(bed.priority as number).toBeGreaterThan(
                (band.priority as number) ?? 0,
            );
        zones.length = 0;
        await renderer.update(<ClaimBed at={at} radius={14} isLit={false} />);
        expect(zones).toEqual([]);
    });
});
