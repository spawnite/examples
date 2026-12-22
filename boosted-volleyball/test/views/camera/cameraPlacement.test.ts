// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    createPlacementWatch,
    Placement,
    takePlacement,
    type PlacementFrame,
    type PlacementWatch,
} from "../../../src/views/camera/cameraPlacement";

//  Whether the car or the ball was put somewhere since the last frame, which
//  the camera takes its new pose for at once.

const stepSeconds = 1 / 60;
const car = { entity: 1 as unknown as Entity, teleports: 0 };
const ball = {
    entity: 2 as unknown as Entity,
    drawnAt: new Vector3(),
    placedAtSeconds: [3],
    drawnAtSeconds: 10,
};
const other = 3 as unknown as Entity;
const start: PlacementFrame = { car, ball, isBallCam: true, stepSeconds };

/** What a frame with `changes`, after one of `before`, reads. */
function readAfter(changes: Partial<PlacementFrame>, before = start) {
    const watch = createPlacementWatch();
    takePlacement(watch, before);
    return takePlacement(watch, { ...before, ...changes });
}

interface Case {
    name: string;
    changes: Partial<PlacementFrame>;
    before?: PlacementFrame;
    placed?: Placement;
}

/** The ball put somewhere at each of `times`, drawn at 10 s. */
const putAt = (...times: number[]) => ({
    ...ball,
    placedAtSeconds: [3, ...times],
});

describe("a placement the camera cuts to", () => {
    it("is the first frame", () => {
        expect(takePlacement(createPlacementWatch(), start)).toBe(
            Placement.Car,
        );
    });

    it.each<Case>([
        {
            name: "a car set down",
            changes: { car: { ...car, teleports: 1 } },
        },
        { name: "a new car", changes: { car: { ...car, entity: other } } },
        {
            name: "a ball put somewhere the draw has reached",
            changes: { ball: putAt(9.9) },
            placed: Placement.Ball,
        },
        {
            name: "a new ball",
            changes: { ball: { ...ball, entity: other } },
            placed: Placement.Ball,
        },
        {
            name: "the ball's first frame",
            changes: { ball },
            before: { ...start, ball: null },
            placed: Placement.Ball,
        },
        {
            name: "both at once",
            changes: { car: { ...car, teleports: 1 }, ball: putAt(9.9) },
        },
    ])("is $name", ({ changes, before, placed = Placement.Car }) => {
        expect(readAfter(changes, before)).toBe(placed);
    });

    it.each<Case>([
        { name: "a still frame", changes: {} },
        {
            name: "a ball that flew on its way, hit or not",
            changes: { ball: { ...ball, drawnAtSeconds: 10.3 } },
        },
        {
            name: "a ball put far off in the chase",
            changes: { ball: putAt(9.9), isBallCam: false },
        },
        { name: "a ball that goes", changes: { ball: null } },
    ])("is not $name", ({ changes, before }) => {
        expect(readAfter(changes, before)).toBe(Placement.None);
    });

    //  A ball put somewhere in the chase is an old one by the time the ball
    //  camera is switched on, whose turn toward it is its own.
    it("is over a frame later", () => {
        const watch = createPlacementWatch();
        takePlacement(watch, { ...start, isBallCam: false });
        const moved = { ...start, ball: putAt(9.9) };
        takePlacement(watch, { ...moved, isBallCam: false });
        expect(takePlacement(watch, moved)).toBe(Placement.None);
    });

    const cut = "cut";
    /** Drawn between its two places: the camera holds. */
    const between = "between";
    const none = "none";
    const readFrame = (watch: PlacementWatch, frame: PlacementFrame) => {
        const placement = takePlacement(watch, frame);
        if (watch.isBallBetween) {
            expect(placement).toBe(Placement.None);
            return between;
        }
        return placement === Placement.Ball ? cut : none;
    };

    /** What each frame drawn at `frames` reads, the record of the ball's
     *  placements received by then as `received` has it. */
    const draw = (
        frames: readonly number[],
        received: (frame: number) => readonly number[],
    ) => {
        const watch = createPlacementWatch();
        takePlacement(watch, {
            ...start,
            ball: { ...ball, drawnAtSeconds: 9.6 },
        });
        return frames.map((drawnAtSeconds, frame) =>
            readFrame(watch, {
                ...start,
                ball: { ...putAt(...received(frame)), drawnAtSeconds },
            }),
        );
    };

    //  The page draws the ball behind the room, so it holds a placement's
    //  time while the old flight is still drawn on.
    it.each([
        //  A 240 Hz screen: three frames stand the ball between its two
        //  places, and the view cuts on the one that draws its new place.
        {
            rate: "fast",
            frames: [9.95, 9.98, 9.9875, 9.9917, 9.9958, 10.0001, 10.0042],
            cuts: [none, none, between, between, between, cut, none],
        },
        //  Slow frames, which pass the placement within one.
        {
            rate: "slow",
            frames: [9.7, 9.9, 10.2, 10.5],
            cuts: [none, none, cut, none],
        },
    ])(
        "waits for the draw to reach the ball's at a $rate rate",
        ({ frames, cuts }) => {
            expect(draw(frames, () => [10])).toEqual(cuts);
        },
    );

    //  A record keeps its times to a tenth of a millisecond, so a placement
    //  reads a little before its tick or a little after it.
    it.each([
        { rounded: "down", tick: 59, at: 0.9833 },
        { rounded: "up", tick: 61, at: 1.0167 },
    ])(
        "is one whole tick's frame, with its time rounded $rounded",
        ({ tick, at }) => {
            const drawTicks = (...ticks: number[]) => {
                const watch = createPlacementWatch();
                const drawn = ticks.map((each) => each / 60);
                takePlacement(watch, {
                    ...start,
                    ball: { ...ball, placedAtSeconds: [], drawnAtSeconds: 0.9 },
                });
                return drawn.map((drawnAtSeconds) =>
                    readFrame(watch, {
                        ...start,
                        ball: {
                            ...ball,
                            placedAtSeconds: [at],
                            drawnAtSeconds,
                        },
                    }),
                );
            };
            expect(drawTicks(tick - 1, tick, tick + 1)).toEqual([
                none,
                cut,
                none,
            ]);
            expect(
                drawTicks(tick - 1.5, tick - 0.5, tick + 0.5, tick + 1.5),
            ).toEqual([none, between, cut, none]);
            //  Just past the step before it, and just short of its own.
            expect(drawTicks(tick - 1, tick - 0.999, tick, tick + 0.5)).toEqual(
                [none, between, cut, none],
            );
            expect(
                drawTicks(tick - 0.5, tick - 0.001, tick + 0.5, tick + 1),
            ).toEqual([between, between, cut, none]);
        },
    );

    //  A ball near the player's own car is drawn ahead of the room's word.
    it("is the frame that hears of it, where the draw is past it", () => {
        expect(
            draw([9.95, 10.02, 10.04], (frame) => (frame > 0 ? [10] : [])),
        ).toEqual([none, cut, none]);
    });

    //  A drill's reset and the hold after it, or a feed on the way to the
    //  draw: each shows at its own time.
    it("is each of two the draw has not reached", () => {
        expect(
            draw([9.9, 10.005, 10.05, 10.102, 10.2], () => [10, 10.1]),
        ).toEqual([none, cut, none, cut, none]);
    });

    //  A hit on the way to the draw, a wall after it and a draw that speeds
    //  up to catch the room: the ball goes its own way, at any frame rate,
    //  and the placement before them keeps its time.
    it("is the placement alone, with a hit heard of beside it", () => {
        expect(draw([9.9, 10.005, 10.12, 10.4], () => [10])).toEqual([
            none,
            cut,
            none,
            none,
        ]);
    });

    it("is not two turns of the ball in slow frames", () => {
        expect(draw([9.7, 10, 10.3, 10.6], () => [])).toEqual([
            none,
            none,
            none,
            none,
        ]);
    });

    //  A drill puts both on one tick, the page draws the car at once, and the
    //  camera faces where the ball stands: never a place between.
    it("is the car's at once and the ball's on its own frame", () => {
        const watch = createPlacementWatch();
        const left = new Vector3(-12, 3, 10);
        const put = new Vector3(4, 3, -6);
        const frames = [
            { at: 9.98, share: 0, teleports: 0 },
            { at: 9.99, share: 0.4, teleports: 1 },
            { at: 9.995, share: 0.7, teleports: 1 },
            { at: 10.001, share: 1, teleports: 1 },
        ].map(({ at, share, teleports }) => {
            const placement = takePlacement(watch, {
                ...start,
                car: { ...car, teleports },
                ball: {
                    ...putAt(10),
                    drawnAtSeconds: at,
                    drawnAt: left.clone().lerp(put, share),
                },
            });
            return { placement, stands: watch.ballStands.toArray() };
        });
        expect(frames.slice(1)).toEqual([
            { placement: Placement.Car, stands: left.toArray() },
            { placement: Placement.None, stands: left.toArray() },
            { placement: Placement.Ball, stands: put.toArray() },
        ]);
    });

    //  A point's effect hides the ball while the dead ball hops on, and a
    //  page that draws it behind its own clock shows it again before it
    //  draws the next serve.
    it("leaves a hidden ball where it last stood until the serve is drawn", () => {
        const watch = createPlacementWatch();
        const impact = new Vector3(6, 1, 2);
        const hopped = new Vector3(14, 1, 4);
        const serve = new Vector3(-9, 3, 0);
        const frames = [
            { at: 9, drawnAt: impact, isHidden: false },
            { at: 9.5, drawnAt: hopped, isHidden: true },
            { at: 9.8, drawnAt: hopped, isHidden: false },
            { at: 10, drawnAt: serve, isHidden: false },
            { at: 10.1, drawnAt: hopped, isHidden: false },
        ].map(({ at, drawnAt, isHidden }) => {
            const placement = takePlacement(watch, {
                ...start,
                ball: { ...putAt(10), drawnAtSeconds: at, drawnAt, isHidden },
            });
            return { placement, stands: watch.ballStands.toArray() };
        });
        expect(frames.slice(1)).toEqual([
            { placement: Placement.None, stands: impact.toArray() },
            { placement: Placement.None, stands: impact.toArray() },
            { placement: Placement.Ball, stands: serve.toArray() },
            { placement: Placement.None, stands: hopped.toArray() },
        ]);
    });
});
