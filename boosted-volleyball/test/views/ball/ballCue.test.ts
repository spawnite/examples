// @vitest-environment node
import { hudTopBandUnits } from "../../../src/hud/kit/topBand";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { MatchPhase } from "../../../src/rules/match";
import {
    ballCueInset,
    isBallArrowShown,
    readBallCue,
} from "../../../src/views/ball/ballCue";

//  The car's lens on a 16:9 screen: 90° across.
const lens = { tanHalfHeight: 9 / 16, aspect: 16 / 9, rows: 1080 };
const radius = 1.15;

describe("the ball's arrow", () => {
    it.for([
        { name: "in the middle of the frame", view: [0, 0, -15] },
        { name: "partly over the frame's top", view: [8, 8.4, -15] },
        { name: "whole under the score", view: [0, 5, -15] },
        { name: "near the eye, off to the side", view: [3, 0, 0.5] },
    ])("shows none for a ball $name", ({ view }) => {
        expect(readBallCue(new Vector3(...view), radius, lens)).toBeNull();
    });

    it.for([
        {
            name: "high over the frame",
            view: [0, 30, -10],
            x: 0,
            y: 1 - (2 * (hudTopBandUnits + 12)) / 1080,
            degrees: 90,
        },
        {
            name: "far off to the right",
            view: [40, 0, -10],
            x: ballCueInset.x,
            y: 0,
            degrees: 0,
        },
        {
            name: "behind the eye on the left",
            view: [-10, 0, 8],
            x: -ballCueInset.x,
            y: 0,
            degrees: 180,
        },
        {
            name: "straight behind the eye",
            view: [0, 0, 12],
            x: 0,
            y: -ballCueInset.y,
            degrees: -90,
        },
    ])(
        "points the way to a ball $name, from the frame's edge",
        ({ view, x, y, degrees }) => {
            const cue = readBallCue(new Vector3(...view), radius, lens);
            expect(cue?.x).toBeCloseTo(x, 6);
            expect(cue?.y).toBeCloseTo(y, 6);
            expect(cue?.angle).toBeCloseTo((degrees * Math.PI) / 180, 6);
            expect(cue?.opacity).toBe(1);
        },
    );

    it.each([
        [1056, 660],
        [1920, 1080],
        [3440, 1440],
    ])("shows the whole arrow below the score on %i × %i", (width, rows) => {
        const cue = readBallCue(new Vector3(0, 30, -10), radius, {
            ...lens,
            aspect: width / rows,
            rows,
        });
        expect(cue).not.toBeNull();
        expect(((1 - (cue?.y ?? 1)) * rows) / 2).toBeGreaterThan(
            hudTopBandUnits * Math.max(0.75, rows / 1080),
        );
    });

    it("fades in as the ball's lower third leaves the frame's top", () => {
        const opacities = [8.6, 9.1, 9.5, 10.5].map(
            (height) =>
                readBallCue(new Vector3(7, height, -15), radius, lens)
                    ?.opacity ?? 0,
        );
        expect(opacities[0]).toBe(0);
        expect(opacities[1]).toBeGreaterThan(0);
        expect(opacities[1]).toBeLessThan(opacities[2] ?? 0);
        expect(opacities[3]).toBe(1);
    });

    it("keeps its side as the ball passes beside the eye from ahead to behind", () => {
        const ahead = readBallCue(new Vector3(8, 1, -0.01), radius, lens);
        const behind = readBallCue(new Vector3(8, 1, 0.01), radius, lens);
        expect(ahead?.x).toBeCloseTo(ballCueInset.x, 6);
        expect(behind?.x).toBeCloseTo(ballCueInset.x, 6);
        expect(
            Math.abs((ahead?.angle ?? 1) - (behind?.angle ?? 0)),
        ).toBeLessThan(0.01);
    });

    it.each([-15, 15])(
        "keeps a diagonal arrow below the score until its tail passes the plate at x = %i",
        (x) => {
            const cue = readBallCue(new Vector3(x, 30, -10), radius, lens);
            expect(cue?.y).toBeCloseTo(1 - (2 * (hudTopBandUnits + 12)) / 1080);
            expect(cue?.angle).toBeCloseTo(Math.atan2(30, x));
        },
    );

    it("stands the arrow on the frame's edge on a wide screen too", () => {
        const cue = readBallCue(new Vector3(30, 30, -10), radius, {
            ...lens,
            aspect: 3440 / 1440,
        });
        expect(
            Math.max(
                Math.abs(cue?.x ?? 0) / ballCueInset.x,
                Math.abs(cue?.y ?? 0) / ballCueInset.y,
            ),
        ).toBeCloseTo(1, 6);
    });

    //  Each edge of the frame is a plane through the eye, and the ball shows
    //  while its sphere crosses any of them: its centre's distance to the
    //  plane, `gap` metres past it, against its radius.
    it.for([
        { name: "frame's top edge", axis: "y", sign: 1, aspect: 16 / 9 },
        { name: "frame's bottom edge", axis: "y", sign: -1, aspect: 16 / 9 },
        { name: "frame's right edge", axis: "x", sign: 1, aspect: 16 / 9 },
        { name: "frame's left edge", axis: "x", sign: -1, aspect: 16 / 9 },
        {
            name: "wide screen's right edge",
            axis: "x",
            sign: 1,
            aspect: 21 / 9,
        },
        { name: "narrow screen's top edge", axis: "y", sign: 1, aspect: 4 / 3 },
    ])(
        "shows none for a ball that still shows at the $name, and points to one wholly past it",
        ({ axis, sign, aspect }) => {
            const depth = 15;
            const tan =
                axis === "y" ? lens.tanHalfHeight : lens.tanHalfHeight * aspect;
            const slant = Math.hypot(1, tan);
            /** The ball's centre `gap` metres past the edge's plane. */
            const at = (gap: number) => {
                const across = sign * (depth * tan + gap * slant);
                //  Beside the score, which hides a ball before the top does.
                return axis === "y"
                    ? new Vector3(7, across, -depth)
                    : new Vector3(across, 0, -depth);
            };
            const lensHere = { ...lens, aspect };
            //  The top gives way to the arrow from the ball's lower third.
            const isTop = axis === "y" && sign === 1;
            expect(
                readBallCue(
                    at(radius * (isTop ? 0.3 : 0.95)),
                    radius,
                    lensHere,
                ),
            ).toBeNull();
            expect(
                readBallCue(at(radius * 1.5), radius, lensHere),
            ).not.toBeNull();
        },
    );

    it("is whole by the time a ball of any size has gone over the top", () => {
        for (const depth of [5, 15, 40]) {
            const slant = Math.hypot(1, lens.tanHalfHeight);
            const height = depth * lens.tanHalfHeight + radius * slant;
            const cue = readBallCue(
                new Vector3(depth * 0.6, height, -depth),
                radius,
                lens,
            );
            expect(cue?.opacity, `${depth} m`).toBeGreaterThan(0.9);
        }
    });

    it.each([
        [1056, 660],
        [1920, 1080],
        [3440, 1440],
    ])(
        "points to a ball the score hides before it leaves the frame on %i × %i",
        (width, rows) => {
            const depth = 15;
            const screen = { ...lens, aspect: width / rows, rows };
            /** The ball's centre `radii` past the score's foot. */
            const at = (x: number, radii: number) => {
                const foot =
                    1 -
                    (2 * hudTopBandUnits * Math.max(0.75, rows / 1080)) / rows;
                return new Vector3(
                    x,
                    depth * foot * lens.tanHalfHeight + radii * radius,
                    -depth,
                );
            };
            expect(readBallCue(at(0, 0), radius, screen)).toBeNull();
            const cue = readBallCue(at(0, 1.2), radius, screen);
            expect(cue?.opacity).toBeGreaterThan(0.3);
            expect(cue?.angle).toBeCloseTo(Math.PI / 2, 6);
            //  Clear of the plates the same height shows the ball itself.
            expect(readBallCue(at(6, 1.2), radius, screen)).toBeNull();
        },
    );

    it("shows whole for a ball out of the frame just over the car", () => {
        //  5.5 m from the eye, nearly overhead.
        expect(
            readBallCue(new Vector3(0, 4.8, -2.7), radius, lens)?.opacity,
        ).toBe(1);
    });

    it("points to a ball wholly past a corner of the frame", () => {
        const cue = readBallCue(new Vector3(14, 10, -15), radius, lens);
        expect(cue?.x).toBeGreaterThan(0);
        expect(cue?.y).toBeGreaterThan(0);
    });
});

describe("when the ball's arrow may show", () => {
    const play = {
        matchPhase: MatchPhase.Playing,
        isBallHidden: false,
        isPrivateSetup: false,
        isHome: false,
    };

    it("shows in play", () => {
        expect(isBallArrowShown(play)).toBe(true);
    });

    it.for([
        {
            name: "over a finished match",
            gates: { matchPhase: MatchPhase.Over },
        },
        {
            name: "while a point's effect hides the ball",
            gates: { isBallHidden: true },
        },
        //  The setup holds the ball above its frame on purpose.
        { name: "on the private setup", gates: { isPrivateSetup: true } },
        //  The home's stage stands off the court, where the ball waits.
        { name: "on the home", gates: { isHome: true } },
    ])("shows none $name", ({ gates }) => {
        expect(isBallArrowShown({ ...play, ...gates })).toBe(false);
    });
});
