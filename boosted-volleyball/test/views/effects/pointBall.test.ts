// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MatchPhase } from "../../../src/rules/match";
import {
    ContactPart,
    readPointRingShare,
    isEndBallHidden,
    createPointHides,
    confirmLandingHide,
    cuePointHide,
    isBallHiddenByPoint,
    isContactPartShown,
    noteLandingHide,
    notePointHide,
    notePracticeHide,
    type PointRecord,
} from "../../../src/views/effects/pointBall";

//  A point scored at 100 s, its effect taking the ball
//  0.4 s later.
const pointAt = 100;
const after = 0.4;
const atPoint: PointRecord = {
    phase: MatchPhase.Point,
    phaseAtSeconds: pointAt,
};

/** The match record as it stands at `phase`, from `phaseAtSeconds`. */
function record(changes: Partial<PointRecord>): PointRecord {
    return { ...atPoint, ...changes };
}

/** A record with the point's hide noted. */
function hideThePoint(afterSeconds = after) {
    const hides = createPointHides();
    notePointHide(hides, atPoint, { pointAtSeconds: pointAt, afterSeconds });
    return hides;
}

describe("a point's effect hiding the ball", () => {
    it("hides nothing where no effect asked", () => {
        expect(
            isBallHiddenByPoint(createPointHides(), {
                nowSeconds: 101,
                record: atPoint,
                heldAtSeconds: null,
            }),
        ).toBe(false);
    });

    it.each([
        { name: "before its moment", nowSeconds: 100.2, hidden: false },
        { name: "from its moment", nowSeconds: 100.4, hidden: true },
        { name: "while the dead ball rests", nowSeconds: 103, hidden: true },
    ])(
        "shows the ball by the effect's word $name",
        ({ nowSeconds, hidden }) => {
            expect(
                isBallHiddenByPoint(hideThePoint(), {
                    nowSeconds,
                    record: atPoint,
                    heldAtSeconds: null,
                }),
            ).toBe(hidden);
        },
    );

    it("hides a ball still flying at once where the effect asks no wait", () => {
        expect(
            isBallHiddenByPoint(hideThePoint(0), {
                nowSeconds: pointAt,
                record: atPoint,
                heldAtSeconds: null,
            }),
        ).toBe(true);
    });

    it("shows the ball again from the next serve's hold, and for good", () => {
        const hides = hideThePoint();
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 103,
                record: record({
                    phase: MatchPhase.Countdown,
                    phaseAtSeconds: 102.5,
                }),
                heldAtSeconds: 102.5,
            }),
        ).toBe(false);
        expect(hides.size).toBe(0);
    });

    it("shows the ball once the match moves on, though the page drew no frame of the hold", () => {
        const hides = hideThePoint();
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 104,
                record: record({
                    phase: MatchPhase.Playing,
                    phaseAtSeconds: 103.5,
                }),
                heldAtSeconds: null,
            }),
        ).toBe(false);
        expect(hides.size).toBe(0);
    });

    it("takes no word that arrives once the point is over", () => {
        const hides = createPointHides();
        notePointHide(
            hides,
            record({ phase: MatchPhase.Playing, phaseAtSeconds: 103.5 }),
            { pointAtSeconds: pointAt, afterSeconds: after },
        );
        expect(hides.size).toBe(0);
    });

    it("takes no word for another point than the one the match shows", () => {
        const hides = createPointHides();
        notePointHide(hides, record({ phaseAtSeconds: 120 }), {
            pointAtSeconds: pointAt,
            afterSeconds: after,
        });
        expect(hides.size).toBe(0);
    });

    it("leaves the ball to the winners' shot even if its point effect cues late", () => {
        const hides = hideThePoint(Infinity);
        const over = record({ phase: MatchPhase.Over, phaseAtSeconds: 102 });
        cuePointHide(hides, { pointAtSeconds: pointAt, afterSeconds: 0.06 });
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 102,
                record: over,
                heldAtSeconds: null,
            }),
        ).toBe(false);
        expect(hides.size).toBe(0);
        expect(isEndBallHidden(over)).toBe(true);
    });

    it("takes no cue for a point whose hide the match already ended, or never noted", () => {
        const hides = hideThePoint(Infinity);
        //  The next serve's hold ends it before the cue.
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 100.04,
                record: record({
                    phase: MatchPhase.Countdown,
                    phaseAtSeconds: 100.02,
                }),
                heldAtSeconds: 100.02,
            }),
        ).toBe(false);
        cuePointHide(hides, { pointAtSeconds: pointAt, afterSeconds: 0.05 });
        cuePointHide(hides, { pointAtSeconds: 108, afterSeconds: 0.05 });
        expect(hides.size).toBe(0);
    });

    it("drops the hide at a new match", () => {
        const hides = hideThePoint();
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 101,
                record: record({
                    phase: MatchPhase.Countdown,
                    phaseAtSeconds: 101,
                }),
                heldAtSeconds: 101,
            }),
        ).toBe(false);
        expect(hides.size).toBe(0);
    });

    it("keeps a hold from before the point from ending the hide", () => {
        expect(
            isBallHiddenByPoint(hideThePoint(), {
                nowSeconds: 101,
                record: atPoint,
                heldAtSeconds: 90,
            }),
        ).toBe(true);
    });
});

describe("a hit's contact on a ball a point's effect hides", () => {
    it.for([
        { part: ContactPart.Puff, hidden: true, shown: false },
        { part: ContactPart.Column, hidden: true, shown: false },
        { part: ContactPart.Burst, hidden: true, shown: true },
        { part: ContactPart.Puff, hidden: false, shown: true },
        { part: ContactPart.Column, hidden: false, shown: true },
        { part: ContactPart.Burst, hidden: false, shown: true },
    ])(
        "shows a $part: $shown, where the ball is hidden: $hidden",
        ({ part, hidden, shown }) => {
            expect(isContactPartShown(part, hidden)).toBe(shown);
        },
    );
});

describe("a practice point's effect hiding the ball", () => {
    it.each([
        {
            name: "lies where it came down",
            ball: { heldAtSeconds: null, launchedAtSeconds: 98 },
            isHidden: true,
        },
        {
            name: "is held again for the next try",
            ball: { heldAtSeconds: 101, launchedAtSeconds: 101 },
            isHidden: false,
        },
        {
            name: "is fed again without a hold",
            ball: { heldAtSeconds: null, launchedAtSeconds: 101 },
            isHidden: false,
        },
    ])("reads $isHidden once the ball $name", ({ ball, isHidden }) => {
        const hides = createPointHides();
        notePracticeHide(hides, pointAt);
        cuePointHide(hides, { pointAtSeconds: pointAt, afterSeconds: after });
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 101,
                record: undefined,
                ...ball,
            }),
        ).toBe(isHidden);
    });
});

describe("a match ball's hide from the frame the page draws it down", () => {
    //  The page draws the ball down at 100 s, ahead of the room, whose
    //  point comes a tick later. The fan takes the ball 0.05 s in.
    const landedAt = pointAt;
    const scoredAt = landedAt + 1 / 60;
    const playing = record({ phase: MatchPhase.Playing, phaseAtSeconds: 90 });
    const scored = record({ phaseAtSeconds: scoredAt });
    function hideTheLanding() {
        const hides = createPointHides();
        noteLandingHide(hides, landedAt);
        cuePointHide(hides, { pointAtSeconds: landedAt, afterSeconds: 0.05 });
        return hides;
    }

    it.each([
        {
            name: "lies before the room's word",
            ball: { record: playing, launchedAtSeconds: 98 },
            isHidden: true,
        },
        {
            name: "hops dead once the room scores it",
            ball: { record: scored, launchedAtSeconds: scoredAt },
            isHidden: true,
        },
        {
            name: "flies on from a later launch the room corrected to",
            ball: { record: playing, launchedAtSeconds: landedAt + 0.02 },
            isHidden: false,
        },
    ])("reads $isHidden while the ball $name", ({ ball, isHidden }) => {
        const hides = hideTheLanding();
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: landedAt + 0.1,
                heldAtSeconds: null,
                ...ball,
            }),
        ).toBe(isHidden);
        expect(hides.size).toBe(isHidden ? 1 : 0);
    });

    it("hands the hide to the room's point at the moment it was cued", () => {
        const hides = hideTheLanding();
        confirmLandingHide(hides, scored, {
            landedAtSeconds: landedAt,
            pointAtSeconds: scoredAt,
        });
        expect(hides.size).toBe(1);
        const read = (nowSeconds: number, changes: Partial<PointRecord> = {}) =>
            isBallHiddenByPoint(hides, {
                nowSeconds,
                record: { ...scored, ...changes },
                heldAtSeconds: null,
                launchedAtSeconds: scoredAt,
            });
        expect(read(landedAt + 0.04)).toBe(false);
        expect(read(landedAt + 0.05)).toBe(true);
        expect(read(103)).toBe(true);
        //  The next serve shows it, as any point's hide.
        expect(
            read(104, { phase: MatchPhase.Countdown, phaseAtSeconds: 103.5 }),
        ).toBe(false);
        expect(hides.size).toBe(0);
    });

    it("keeps an uncued hide uncued as the room's point takes it", () => {
        const hides = createPointHides();
        noteLandingHide(hides, landedAt);
        confirmLandingHide(hides, scored, {
            landedAtSeconds: landedAt,
            pointAtSeconds: scoredAt,
        });
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 103,
                record: scored,
                heldAtSeconds: null,
            }),
        ).toBe(false);
        cuePointHide(hides, { pointAtSeconds: scoredAt, afterSeconds: 0.05 });
        expect(
            isBallHiddenByPoint(hides, {
                nowSeconds: 103,
                record: scored,
                heldAtSeconds: null,
            }),
        ).toBe(true);
    });
});

it("fades the mark on impact and keeps it off through results", () => {
    expect(readPointRingShare(atPoint, pointAt)).toBe(1);
    expect(readPointRingShare(atPoint, pointAt + 0.1)).toBeGreaterThan(0);
    expect(readPointRingShare(atPoint, pointAt + 0.1)).toBeLessThan(1);
    expect(readPointRingShare(atPoint, pointAt + 0.4)).toBe(0);
    for (const phase of [MatchPhase.Countdown, MatchPhase.Playing]) {
        expect(readPointRingShare(record({ phase }), 105)).toBe(1);
        expect(isEndBallHidden(record({ phase }))).toBe(false);
    }
    const end = record({ phase: MatchPhase.Over });
    expect(readPointRingShare(end, 111)).toBe(0);
    expect(isEndBallHidden(end)).toBe(true);
});
