// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { test } from "@spawnite/engine/testing";
import { GatherNodeTrait } from "../../src/gathering/nodes";
import { NodeKind } from "../../src/gathering/resources";
import {
    findAimedSite,
    isOtherPress,
    isSameSwing,
    isStanceMoved,
    keepTiming,
    readBittenSite,
    readDrawnTiming,
    readStrokeNode,
    readSwingStartAtSeconds,
} from "../../src/woodsman/chopWarp";

//  Which swing a chop's play belongs to, read from its record's timing, so
//  a play that picks a stroke up where it stood keeps that swing's trunk
//  and no other.

describe("the swing a chop's play belongs to", () => {
    it("reads a play from the stroke's start and its continuation as one swing", () => {
        const pressed = { atSeconds: 300 / 30, start: 0, speed: 1 };
        //  The last stroke swapped in 16 ticks later, 0.53 s into the clip
        //  at 30 ticks a second.
        const continued = { atSeconds: 316 / 30, start: 16 / 30, speed: 1 };
        expect(readSwingStartAtSeconds(continued)).toBeCloseTo(
            readSwingStartAtSeconds(pressed),
        );
    });

    it("reads a continuation of a later swing as another swing", () => {
        const earlier = { atSeconds: 300 / 30, start: 0, speed: 1 };
        const later = { atSeconds: 360 / 30, start: 16 / 30, speed: 1 };
        expect(
            Math.abs(
                readSwingStartAtSeconds(later) -
                    readSwingStartAtSeconds(earlier),
            ),
        ).toBeGreaterThan(1 / 30);
    });
});

describe("whether a new chop play keeps the last play's trunk", () => {
    const pressed = { atSeconds: 300 / 30, start: 0, speed: 1 };
    const pressedAtSeconds = readSwingStartAtSeconds(pressed);

    it("keeps it for the same swing's stroke picked up at its strike", () => {
        expect(
            isSameSwing(
                { atSeconds: 316 / 30, start: 16 / 30, speed: 1 },
                pressedAtSeconds,
                30,
            ),
        ).toBe(true);
    });

    it("finds it again for a later swing picked up where the page missed its press, at a tree or a rock", () => {
        expect(
            isSameSwing(
                { atSeconds: 360 / 30, start: 16 / 30, speed: 1 },
                pressedAtSeconds,
                30,
            ),
        ).toBe(false);
    });

    it("finds it again for any play from its clip's start, and for a play with no record", () => {
        expect(
            isSameSwing(
                { atSeconds: 300 / 30, start: 0, speed: 1 },
                pressedAtSeconds,
                30,
            ),
        ).toBe(false);
        expect(isSameSwing(undefined, pressedAtSeconds, 30)).toBe(false);
        expect(
            isSameSwing(
                { atSeconds: 316 / 30, start: 16 / 30, speed: 1 },
                Number.NaN,
                30,
            ),
        ).toBe(false);
    });
});

describe("the node a chop's play is aimed at", () => {
    const tickRate = 30;
    const first = {
        siteId: "marked-tree:10:20",
        swingStartAtSeconds: 10,
        pressId: 1,
    };
    const second = {
        siteId: "marked-tree:14:20",
        swingStartAtSeconds: 11.4,
        pressId: 2,
    };

    it("reads the target of the play's own swing, whichever is newer", () => {
        //  The second press lands before the first stroke's clip ends, so a
        //  page that draws behind the room still draws the first.
        const targets = [first, second];
        expect(
            findAimedSite(
                targets,
                { atSeconds: 10, start: 0, speed: 1 },
                tickRate,
            ),
        ).toBe(first.siteId);
        expect(
            findAimedSite(
                targets,
                { atSeconds: 11.4, start: 0, speed: 1 },
                tickRate,
            ),
        ).toBe(second.siteId);
    });

    it("reads the same target for the last stroke swapped in at the strike", () => {
        expect(
            findAimedSite(
                [first],
                { atSeconds: 10 + 16 / 30, start: 16 / 30, speed: 1 },
                tickRate,
            ),
        ).toBe(first.siteId);
    });

    it("reads the target of a drawn play the page kept no record of, from the seconds into its clip the body drew", () => {
        //  The stream brought the first stroke and the swap that replaced
        //  it between two poses, and the body still draws the first 0.4 s
        //  in, as it stands at 10.4 s.
        const drawn = readDrawnTiming({ timeSeconds: 0.4 }, 10.4);
        expect(findAimedSite([first, second], drawn, tickRate)).toBe(
            first.siteId,
        );
    });

    it("reads the target whose swing starts nearest the play's, where two lie within a tick", () => {
        //  At 20 Hz the next press's target lands while this one's play
        //  still draws, its start 0.04 s on.
        const next = { ...second, swingStartAtSeconds: 10.04, pressId: 2 };
        expect(
            findAimedSite(
                [first, next],
                { atSeconds: 10, start: 0, speed: 1 },
                20,
            ),
        ).toBe(first.siteId);
        expect(
            findAimedSite(
                [first, next],
                { atSeconds: 10.04, start: 0, speed: 1 },
                20,
            ),
        ).toBe(next.siteId);
    });

    it("reads nothing for a play no target is of, such as one older than the targets kept", () => {
        expect(
            findAimedSite(
                [first],
                { atSeconds: 12, start: 0, speed: 1 },
                tickRate,
            ),
        ).toBeUndefined();
        expect(findAimedSite([first], undefined, tickRate)).toBeUndefined();
    });

    it("reads an empty site for a swing at the air", () => {
        expect(
            findAimedSite(
                [{ siteId: "", swingStartAtSeconds: 10, pressId: 1 }],
                { atSeconds: 10, start: 0, speed: 1 },
                tickRate,
            ),
        ).toBe("");
    });
});

describe("the node the drawn stroke bites", () => {
    const aimed = "marked-tree:14:20";
    const nearer = "marked-tree:10:20";
    const nearest = () => nearer;

    it("bites the aimed node from the stroke's first frame, where a nearer one stands in reach", () => {
        expect(readBittenSite(null, aimed, nearest)).toBe(aimed);
    });

    it("bites nothing for a swing at the air, whatever stands near", () => {
        expect(readBittenSite(null, "", nearest)).toBeNull();
    });

    it("bites the nearest node where no target is the stroke's", () => {
        expect(readBittenSite(null, undefined, nearest)).toBe(nearer);
    });

    it("takes a target that changed before the warp turned him", () => {
        expect(
            readBittenSite({ site: nearer, hasTurned: false }, aimed, nearest),
        ).toBe(aimed);
    });

    it("keeps the node it turned him to through a correction or a refusal", () => {
        const drawn = { site: aimed, hasTurned: true };
        expect(readBittenSite(drawn, nearer, nearest)).toBe(aimed);
        expect(readBittenSite(drawn, "", nearest)).toBe(aimed);
        expect(readBittenSite(drawn, undefined, nearest)).toBe(aimed);
    });
});

describe("whether a drawn chop play is another press's", () => {
    it("reads the same press as the same swing, retimed or not, turned or not", () => {
        for (const isRetimed of [false, true])
            for (const hasTurned of [false, true])
                expect(
                    isOtherPress({
                        drawn: { pressId: 4, hasTurned },
                        target: { pressId: 4 },
                        isRetimed: isRetimed,
                    }),
                ).toBe(false);
    });

    it("reads another press's target as a new swing whenever it arrives, retimed or not", () => {
        for (const isRetimed of [false, true])
            for (const hasTurned of [false, true])
                expect(
                    isOtherPress({
                        drawn: { pressId: 4, hasTurned },
                        target: { pressId: 5 },
                        isRetimed: isRetimed,
                    }),
                ).toBe(true);
    });

    it("reads a retime with no press to match as new only before the warp turned him", () => {
        expect(
            isOtherPress({
                drawn: { pressId: null, hasTurned: false },
                target: { pressId: 5 },
                isRetimed: true,
            }),
        ).toBe(true);
        expect(
            isOtherPress({
                drawn: { pressId: null, hasTurned: true },
                target: { pressId: 5 },
                isRetimed: true,
            }),
        ).toBe(false);
        expect(
            isOtherPress({
                drawn: { pressId: 4, hasTurned: false },
                target: undefined,
                isRetimed: true,
            }),
        ).toBe(true);
        expect(
            isOtherPress({
                drawn: { pressId: 4, hasTurned: true },
                target: undefined,
                isRetimed: true,
            }),
        ).toBe(false);
        expect(
            isOtherPress({
                drawn: { pressId: 4, hasTurned: false },
                target: undefined,
                isRetimed: false,
            }),
        ).toBe(false);
        expect(
            isOtherPress({
                drawn: { pressId: null, hasTurned: false },
                target: { pressId: 5 },
                isRetimed: false,
            }),
        ).toBe(false);
    });
});

describe("whether a pick's stance moved since its contact was read", () => {
    const feet = new Vector3(10, 0.5, 20);

    it("reads a stance with no contact read yet as moved", () => {
        expect(isStanceMoved(null, feet)).toBe(true);
    });

    it("keeps the contact through a correction of the timing alone", () => {
        expect(isStanceMoved(feet.clone(), feet)).toBe(false);
        expect(isStanceMoved(new Vector3(10.002, 0.5, 20), feet)).toBe(false);
    });

    it("reads the contact again where a correction moves his feet round the stone or up it", () => {
        expect(isStanceMoved(new Vector3(10.1, 0.5, 20), feet)).toBe(true);
        expect(isStanceMoved(new Vector3(10, 0.6, 20), feet)).toBe(true);
    });
});

test("reads a node the stroke felled where it stood, and none for a site the page does not hold", ({
    world,
}) => {
    const siteId = "marked-tree:10:20";
    spawn(requireAuthority(world), {
        position: [10, 0.5, 20],
        traits: [
            GatherNodeTrait({
                siteId,
                kind: NodeKind.MarkedTree,
                health: 0,
                reach: 2,
            }),
        ],
    });
    const node = readStrokeNode(world, siteId);
    expect(node?.kind).toBe(NodeKind.MarkedTree);
    expect([node?.position.x, node?.position.z]).toEqual([10, 20]);
    expect(readStrokeNode(world, "marked-tree:99:99")).toBeUndefined();
});

describe("the plays' timings a page keeps", () => {
    const record = (plays: number, atSeconds: number) => ({
        plays,
        atSeconds,
        start: 0,
        speed: 1,
    });

    it("keeps the drawn play's timing when the shared play counter jumps past it", () => {
        //  A standing chop numbers its upper body's play 1 and its legs' 2,
        //  then the felling swap's are 3 and 4, before a page drawing
        //  behind the room has drawn play 1 out.
        const timings = new Map<
            number,
            { atSeconds: number; start: number; speed: number }
        >();
        keepTiming(timings, record(1, 10));
        keepTiming(timings, record(2, 10));
        keepTiming(timings, record(3, 10.5));
        keepTiming(timings, record(4, 10.5));
        expect(timings.get(1)?.atSeconds).toBe(10);
        keepTiming(timings, record(5, 11.7));
        expect(timings.has(1)).toBe(false);
        expect(timings.get(2)?.atSeconds).toBe(10);
    });
});
