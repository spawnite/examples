import { describe, expect, it } from "vitest";
import {
    CombTint,
    findSquareTexel,
    followTellSpan,
    isSameTellMask,
    orderTellTexels,
    paintTellChange,
    paintTellFrame,
    paintTellMask,
    pressTellLane,
    readTellFrame,
    TellMaskChannel,
    TellPhase,
    tellTexelsPerMetre,
    type TellMask,
    type TellReading,
    type TellSpan,
} from "../../src/combat/groundTell";
import { isInSwingArea, SwingShape } from "../../src/combat/swordplay";

const degrees = Math.PI / 180;
const shapes = {
    wedge: {
        swing: {
            shape: SwingShape.Arc,
            reach: 2.2,
            arcRadians: 80 * degrees,
            width: 0,
        },
        aim: { x: 0.6, z: 0.8 },
    },
    strip: {
        swing: { shape: SwingShape.Line, reach: 3, arcRadians: 0, width: 1.2 },
        aim: { x: 1, z: 0 },
    },
    circle: {
        swing: {
            shape: SwingShape.Arc,
            reach: 2.2,
            arcRadians: 2 * Math.PI,
            width: 0,
        },
        aim: { x: 0, z: 1 },
    },
};

/** The texel's middle as an offset from the source, in metres. */
function readTexelMiddle(
    mask: ReturnType<typeof paintTellMask>,
    column: number,
    row: number,
) {
    return {
        x: mask.left + (column + 0.5) / tellTexelsPerMetre,
        z: mask.top + (row + 0.5) / tellTexelsPerMetre,
    };
}

describe("paintTellMask", () => {
    const diagonal = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
    const placed = {
        ...shapes,
        "diagonal strip": { swing: shapes.strip.swing, aim: diagonal },
    };
    for (const [name, { swing, aim }] of Object.entries(placed))
        it(`holds a ${name}'s whole area, from a source off the texels' grid`, () => {
            const source = { x: 3.217, z: -8.443 };
            const mask = paintTellMask(swing, aim, source);
            const isDrawnAt = (at: { x: number; z: number }) => {
                const column = Math.floor(
                    (at.x - mask.left) * tellTexelsPerMetre,
                );
                const row = Math.floor((at.z - mask.top) * tellTexelsPerMetre);
                return (
                    column >= 0 &&
                    row >= 0 &&
                    column < mask.columns &&
                    row < mask.rows &&
                    mask.data[(row * mask.columns + column) * 4] > 0
                );
            };
            //  The middles of the world's own texels, well past the reach.
            let inside = 0;
            const across = Math.ceil(4 * tellTexelsPerMetre);
            const firstColumn = Math.floor(source.x * tellTexelsPerMetre);
            const firstRow = Math.floor(source.z * tellTexelsPerMetre);
            for (let row = -across; row <= across; row++)
                for (let column = -across; column <= across; column++) {
                    const at = {
                        x:
                            (firstColumn + column + 0.5) / tellTexelsPerMetre -
                            source.x,
                        z:
                            (firstRow + row + 0.5) / tellTexelsPerMetre -
                            source.z,
                    };
                    const isReached = isInSwingArea(swing, aim, at, 0);
                    expect(isDrawnAt(at), `${at.x}, ${at.z}`).toBe(isReached);
                    if (isReached) inside++;
                }
            expect(inside).toBeGreaterThan(100);
        });

    it("fits a wedge's texels to the wedge, not the circle round it", () => {
        const texels = ({ columns, rows }: { columns: number; rows: number }) =>
            columns * rows;
        const wedge = paintTellMask(shapes.wedge.swing, shapes.wedge.aim);
        const circle = paintTellMask(shapes.circle.swing, shapes.circle.aim);
        expect(texels(wedge)).toBeLessThan(texels(circle) / 2);
    });

    it("draws a wedge's trials from the whole square its reach spans", () => {
        const wedge = paintTellMask(shapes.wedge.swing, shapes.wedge.aim);
        const circle = paintTellMask(shapes.circle.swing, shapes.circle.aim);
        const isInside = (texel: number | null) =>
            texel !== null && wedge.data[texel + TellMaskChannel.Inside] > 0;
        let inside = 0;
        for (let texel = 0; texel < wedge.data.length; texel += 4)
            if (isInside(texel)) inside++;
        let hits = 0;
        for (let row = 0; row < circle.rows; row++)
            for (let column = 0; column < circle.columns; column++) {
                const across = (column + 0.5) / circle.columns;
                const down = (row + 0.5) / circle.rows;
                if (isInside(findSquareTexel(wedge, across, down))) hits++;
            }
        expect(hits).toBe(inside);
    });

    it.for([
        ["a diagonal wedge", diagonal, { x: 0, z: 0 }],
        ["a wedge off the grid", shapes.wedge.aim, { x: 0.37, z: -1.11 }],
    ] as const)(
        "breaks %s's crease where the circle round it breaks",
        ([, aim, source]) => {
            const wedge = paintTellMask(shapes.wedge.swing, aim, source);
            const circle = paintTellMask(
                shapes.circle.swing,
                shapes.circle.aim,
                source,
            );
            const paint = (mask: TellMask) => {
                const into = new Uint8Array(mask.data.length);
                paintTellFrame(mask, { front: 0 }, into);
                return into;
            };
            const wedgePicture = paint(wedge);
            const circlePicture = paint(circle);
            const across = Math.round(
                (wedge.left - circle.left) * tellTexelsPerMetre,
            );
            const down = Math.round(
                (wedge.top - circle.top) * tellTexelsPerMetre,
            );
            let shared = 0;
            for (let row = 0; row < wedge.rows; row++)
                for (let column = 0; column < wedge.columns; column++) {
                    const texel = (row * wedge.columns + column) * 4;
                    const circleTexel =
                        ((row + down) * circle.columns + column + across) * 4;
                    if (
                        !wedge.data[texel + TellMaskChannel.Crease] ||
                        !circle.data[circleTexel + TellMaskChannel.Crease]
                    )
                        continue;
                    shared++;
                    expect(
                        [...wedgePicture.subarray(texel, texel + 4)],
                        `${column}, ${row}`,
                    ).toEqual([
                        ...circlePicture.subarray(circleTexel, circleTexel + 4),
                    ]);
                }
            expect(shared).toBeGreaterThan(20);
        },
    );

    for (const [name, { swing, aim }] of Object.entries(shapes))
        it(`marks inside exactly the texels a ${name}'s hit test reaches`, () => {
            const mask = paintTellMask(swing, aim);
            let inside = 0;
            for (let row = 0; row < mask.rows; row++)
                for (let column = 0; column < mask.columns; column++) {
                    const at = readTexelMiddle(mask, column, row);
                    const isMarked =
                        mask.data[
                            (row * mask.columns + column) * 4 +
                                TellMaskChannel.Inside
                        ] > 0;
                    expect(isMarked, `${at.x}, ${at.z}`).toBe(
                        isInSwingArea(swing, aim, at, 0),
                    );
                    if (isMarked) inside++;
                }
            expect(inside).toBeGreaterThan(100);
        });

    it("creases the inside texels within two of an outside one", () => {
        const mask = paintTellMask(shapes.circle.swing, shapes.circle.aim);
        const read = (column: number, row: number, channel: TellMaskChannel) =>
            column < 0 || row < 0 || column >= mask.columns || row >= mask.rows
                ? 0
                : mask.data[(row * mask.columns + column) * 4 + channel];
        let creased = 0;
        for (let row = 0; row < mask.rows; row++)
            for (let column = 0; column < mask.columns; column++) {
                const isInside = read(column, row, TellMaskChannel.Inside) > 0;
                const isEdge =
                    isInside &&
                    [
                        [1, 0],
                        [-1, 0],
                        [0, 1],
                        [0, -1],
                        [2, 0],
                        [-2, 0],
                        [0, 2],
                        [0, -2],
                    ].some(
                        ([across, down]) =>
                            read(
                                column + across,
                                row + down,
                                TellMaskChannel.Inside,
                            ) === 0,
                    );
                expect(read(column, row, TellMaskChannel.Crease) > 0).toBe(
                    isEdge,
                );
                if (isEdge) creased++;
            }
        expect(creased).toBeGreaterThan(20);
    });

    it("counts the depth from 0 at the source to 255 at the far edge", () => {
        const { swing, aim } = shapes.strip;
        const mask = paintTellMask(swing, aim);
        const depthAt = (x: number) => {
            const column = Math.floor((x - mask.left) * tellTexelsPerMetre);
            const row = Math.floor((0 - mask.top) * tellTexelsPerMetre);
            return mask.data[
                (row * mask.columns + column) * 4 + TellMaskChannel.Depth
            ];
        };
        expect(depthAt(0.03)).toBeLessThan(10);
        expect(depthAt(1.5)).toBeGreaterThan(115);
        expect(depthAt(1.5)).toBeLessThan(140);
        expect(depthAt(2.97)).toBeGreaterThan(245);
    });

    it("sets a ring's front out from its post to its rim", () => {
        const mask = paintTellMask(shapes.circle.swing, shapes.circle.aim);
        const depthAt = (x: number) => {
            const column = Math.floor((x - mask.left) * tellTexelsPerMetre);
            const row = Math.floor((0 - mask.top) * tellTexelsPerMetre);
            return mask.data[
                (row * mask.columns + column) * 4 + TellMaskChannel.Depth
            ];
        };
        expect(depthAt(-0.2)).toBeLessThan(30);
        expect(depthAt(2.1)).toBeGreaterThan(225);
    });
});

describe("paintTellMask's combed lines", () => {
    const { swing, aim } = shapes.wedge;
    const readTints = (mask: ReturnType<typeof paintTellMask>) =>
        new Set(
            mask.data.filter(
                (value, index) => index % 4 === TellMaskChannel.Comb && value,
            ),
        );

    it("combs grass in stems' colours and bare ground in dust's", () => {
        const onGrass = readTints(paintTellMask(swing, aim));
        const onDirt = readTints(
            paintTellMask(swing, aim, { x: 0, z: 0 }, () => false),
        );
        expect(onGrass.size).toBeGreaterThan(1);
        expect([...onDirt]).toEqual([CombTint.Dust]);
        expect(onGrass.has(CombTint.Dust)).toBe(false);
    });
});

describe("paintTellFrame", () => {
    const { swing, aim } = shapes.wedge;
    const mask = paintTellMask(swing, aim);
    const frame = new Uint8Array(mask.data.length);
    const alphaAt = (texel: number) => frame[texel * 4 + 3];
    const texels = mask.data.length / 4;
    const read = (texel: number, channel: TellMaskChannel) =>
        mask.data[texel * 4 + channel];

    it("draws the crease whole from the start, and nothing outside the area", () => {
        paintTellFrame(mask, { front: 0 }, frame);
        for (let texel = 0; texel < texels; texel++) {
            if (read(texel, TellMaskChannel.Crease) > 0)
                expect(alphaAt(texel)).toBeGreaterThan(100);
            if (read(texel, TellMaskChannel.Inside) === 0)
                expect(alphaAt(texel)).toBe(0);
        }
    });

    /** Each inside texel but the crease's: its depth from the far edge,
     *  its brightness and its opacity. */
    const readGround = (front: number) => {
        paintTellFrame(mask, { front }, frame);
        return Array.from({ length: texels }, (_, texel) => texel)
            .filter(
                (texel) =>
                    read(texel, TellMaskChannel.Inside) > 0 &&
                    read(texel, TellMaskChannel.Crease) === 0,
            )
            .map((texel) => ({
                depth: read(texel, TellMaskChannel.Depth) / 255,
                brightness: frame[texel * 4 + 1],
                alpha: alphaAt(texel),
            }));
    };

    it("darkens the whole area from the first frame", () => {
        for (const { brightness, alpha } of readGround(0)) {
            expect(brightness).toBeLessThan(60);
            expect(alpha).toBeGreaterThan(100);
        }
    });

    it("draws a pale line across the area where the front stands", () => {
        const front = readGround(0.5).filter(
            ({ depth }) => depth > 0.46 && depth <= 0.49,
        );
        expect(front.length).toBeGreaterThan(5);
        for (const { brightness } of front)
            expect(brightness).toBeGreaterThan(150);
    });

    it("combs pale lines only behind the front", () => {
        const ground = readGround(0.7);
        const pale = ground.filter(({ brightness }) => brightness > 100);
        expect(pale.every(({ depth }) => depth <= 0.7)).toBe(true);
        expect(pale.filter(({ depth }) => depth < 0.6).length).toBeGreaterThan(
            40,
        );
    });

    it.for(Object.entries(shapes))(
        "repaints a %s's moved front to the picture a whole paint makes",
        ([, { swing, aim }]) => {
            const mask = paintTellMask(swing, aim);
            if (swing.shape === SwingShape.Line)
                pressTellLane(mask, aim, () => true);
            const order = orderTellTexels(mask);
            const changed = new Uint8Array(mask.data.length);
            const whole = new Uint8Array(mask.data.length);
            let painted = 0;
            paintTellFrame(mask, { front: painted }, changed);
            for (const front of [
                0.004, 0.1, 0.13, 0.5, 0.42, 0.97, 1, 1, 0.2,
            ]) {
                paintTellChange(
                    mask,
                    order,
                    { from: painted, to: front },
                    changed,
                );
                painted = front;
                paintTellFrame(mask, { front }, whole);
                expect(changed).toEqual(whole);
            }
        },
    );
});

describe("pressTellLane", () => {
    const aim = { x: 0.6, z: 0.8 };
    const swing = {
        shape: SwingShape.Line,
        reach: 5.5,
        arcRadians: 0,
        width: 0.5,
    };
    const createLane = (isGrass: () => boolean) => {
        return paintTellMask(swing, aim, { x: 0, z: 0 }, isGrass);
    };
    const paint = (mask: ReturnType<typeof paintTellMask>, front: number) => {
        const frame = new Uint8Array(mask.data.length);
        paintTellFrame(mask, { front }, frame);
        return frame;
    };
    /** Each inside texel but the crease's: its depth and its colour. */
    const readLane = (front: number) => {
        const mask = createLane(() => true);
        pressTellLane(mask, aim, () => true);
        const frame = paint(mask, front);
        return Array.from({ length: frame.length / 4 }, (_, at) => at * 4)
            .filter(
                (texel) =>
                    mask.data[texel + TellMaskChannel.Inside] &&
                    !mask.data[texel + TellMaskChannel.Crease],
            )
            .map((texel) => ({
                depth: mask.data[texel + TellMaskChannel.Depth] / 255,
                brightness: frame[texel + 1],
                colour: frame.slice(texel, texel + 3).join(),
                alpha: frame[texel + 3],
            }));
    };
    const average = (texels: { brightness: number }[]) =>
        texels.reduce((sum, { brightness }) => sum + brightness, 0) /
        texels.length;

    it("keeps the line dark ahead of the front, as the meadow's shade", () => {
        const lane = readLane(0);
        expect(lane.length).toBeGreaterThan(200);
        for (const { brightness, alpha } of lane) {
            expect(brightness).toBeLessThan(60);
            expect(alpha).toBeGreaterThan(100);
        }
    });

    it("lays the line pale behind the front, in more than one stem's colour", () => {
        const lane = readLane(0.5);
        const swept = lane.filter(({ depth }) => depth < 0.3);
        expect(swept.length).toBeGreaterThan(100);
        expect(average(swept)).toBeGreaterThan(150);
        for (const { alpha } of swept) expect(alpha).toBeGreaterThan(150);
        expect(new Set(swept.map(({ colour }) => colour)).size).toBeGreaterThan(
            2,
        );
        for (const { brightness } of lane.filter(({ depth }) => depth > 0.51))
            expect(brightness).toBeLessThan(60);
    });

    it("pales in a step just behind the front, not at one edge", () => {
        const lane = readLane(0.5);
        const settling = lane.filter(
            ({ depth }) => depth > 0.36 && depth < 0.43,
        );
        const swept = lane.filter(({ depth }) => depth < 0.3);
        expect(settling.length).toBeGreaterThan(20);
        expect(average(settling)).toBeGreaterThan(60);
        expect(average(settling)).toBeLessThan(average(swept) - 15);
    });

    it.each([
        { width: 0.5, end: "near" },
        { width: 0.5, end: "far" },
        { width: 0.8, end: "near" },
        { width: 0.8, end: "far" },
    ])(
        "lays the grass at a $width m line's $end end whole, and no bare ground",
        ({ width, end }) => {
            const isGrass = (x: number) => x < 1.5 === (end === "near");
            const at = { x: 0, z: 0 };
            const mask = paintTellMask({ ...swing, width }, aim, at, isGrass);
            const combed = mask.data.slice();
            pressTellLane(mask, aim, isGrass);
            const counts = { laid: 0, bare: 0 };
            for (let row = 0; row < mask.rows; row++)
                for (let column = 0; column < mask.columns; column++) {
                    const texel = (row * mask.columns + column) * 4;
                    const { x } = readTexelMiddle(mask, column, row);
                    const comb = mask.data[texel + TellMaskChannel.Comb];
                    if (mask.data[texel] && isGrass(x)) {
                        counts.laid++;
                        expect(comb).toBeGreaterThanOrEqual(CombTint.LaidLeaf);
                    } else {
                        if (mask.data[texel]) counts.bare++;
                        expect(comb).toBe(combed[texel + TellMaskChannel.Comb]);
                    }
                }
            expect(counts.laid).toBeGreaterThan(100);
            expect(counts.bare).toBeGreaterThan(100);
        },
    );

    it("keeps a line on bare ground dark ahead of the front", () => {
        const mask = createLane(() => false);
        pressTellLane(mask, aim, () => false);
        const frame = paint(mask, 0);
        for (let texel = 0; texel < frame.length; texel += 4)
            if (mask.data[texel + TellMaskChannel.Depth] > 0)
                expect(frame[texel + 1]).toBeLessThan(60);
    });
});

describe("followTellSpan", () => {
    const timing = {
        tellSeconds: 0.75,
        activeSeconds: 0.15,
        recoverySeconds: 0.4,
    };
    const tell = (
        seconds: number,
        { phase = TellPhase.WindUp, isPaused = false, count = 1 } = {},
    ) => ({ count, aim: { x: 0, z: 1 }, reach: 2, phase, seconds, isPaused });
    const { Strike, Spent } = TellPhase;
    const follow = (
        span: TellSpan | null,
        reading: TellReading | null,
        nowSeconds: number,
    ) => followTellSpan(span, reading, { ...timing, nowSeconds });
    /** A tell that hits at 10.5. */
    const windUp = follow(null, tell(0.25), 10);

    it("lays a tell's span on the game clock, ending at the hit", () => {
        expect(windUp).toEqual({
            count: 1,
            phase: TellPhase.WindUp,
            startSeconds: 9.75,
            endSeconds: 10.5,
        });
    });

    it("holds a page that joins during a hit pause where the enemy stands", () => {
        expect(follow(null, tell(0.25, { isPaused: true }), 10)).toEqual({
            ...windUp,
            pausedAtSeconds: 10,
        });
    });

    it("holds the front through a pause and moves the hit by the time lost", () => {
        const paused = follow(windUp, tell(0.4, { isPaused: true }), 10.15);
        expect(paused?.pausedAtSeconds).toBeCloseTo(10.15);
        expect(follow(paused, tell(0.4, { isPaused: true }), 11)).toBe(paused);
        const resumed = follow(paused, tell(0.4), 11.35);
        expect(resumed?.pausedAtSeconds).toBeUndefined();
        expect(resumed?.startSeconds).toBeCloseTo(10.95);
        expect(resumed?.endSeconds).toBeCloseTo(11.7);
    });

    it.each([1, 3])(
        "moves the hit by a pause of %i steps that came and went between two frames",
        (steps) => {
            const laid = follow(null, tell(0.7), 10.7);
            const now = 10.7 + (steps + 1) / 60;
            const after = follow(laid, tell(0.7 + 1 / 60), now);
            expect(after?.endSeconds).toBeCloseTo(10.75 + steps / 60);
            expect(readTellFrame(after!, now, timing).front).toBeLessThan(1);
            //  A frame with no pause in it leaves the span as it lay.
            expect(follow(after, tell(0.7 + 2 / 60), now + 1 / 60)).toBe(after);
        },
    );

    it("shows the area whole until its hit can no longer land, then fades it", () => {
        const strike = follow(windUp, tell(0, { phase: Strike }), 10.5);
        expect(readTellFrame(strike!, 10.5, timing)).toEqual({
            front: 1,
            fade: 1,
        });
        const last = follow(strike, tell(0.14, { phase: Strike }), 10.64);
        expect(readTellFrame(last!, 10.64, timing)).toEqual({
            front: 1,
            fade: 1,
        });
        const spent = follow(last, tell(0, { phase: Spent }), 10.65);
        expect(readTellFrame(spent!, 10.85, timing).fade).toBeCloseTo(0.5);
        expect(follow(spent, tell(0.35, { phase: Spent }), 11)).toBe(spent);
        expect(follow(spent, tell(0.45, { phase: Spent }), 11.1)).toBeNull();
    });

    it("holds the area whole while a blow holds the strike still", () => {
        const strike = follow(windUp, tell(0, { phase: Strike }), 10.5);
        const paused = follow(
            strike,
            tell(0.1, { phase: Strike, isPaused: true }),
            10.6,
        );
        expect(readTellFrame(paused!, 12, timing)).toEqual({
            front: 1,
            fade: 1,
        });
        const resumed = follow(paused, tell(0.1, { phase: Strike }), 12);
        expect(readTellFrame(resumed!, 12.04, timing).fade).toBe(1);
        const spent = follow(resumed, tell(0, { phase: Spent }), 12.05);
        expect(readTellFrame(spent!, 12.25, timing).fade).toBeCloseTo(0.5);
    });

    it("draws the area for a page that joins during the strike", () => {
        const joined = follow(null, tell(0.05, { phase: Strike }), 20);
        expect(readTellFrame(joined!, 20, timing)).toEqual({
            front: 1,
            fade: 1,
        });
    });

    it("draws nothing for a page that joins after the strike", () => {
        expect(follow(null, tell(0.05, { phase: Spent }), 20)).toBeNull();
    });

    it("lets a tell cut short go at once, up to the hit itself", () => {
        expect(follow(windUp, null, 10.1)).toBeNull();
        expect(follow(windUp, null, 10.49)).toBeNull();
    });

    it("keeps fading where the enemy falls after its strike", () => {
        const spent = follow(windUp, tell(0, { phase: Spent }), 10.65);
        expect(follow(spent, null, 10.8)).toBe(spent);
        expect(follow(spent, null, 11.1)).toBeNull();
    });

    it("starts the next tell over a recovering one", () => {
        const spent = follow(windUp, tell(0, { phase: Spent }), 10.65);
        expect(follow(spent, tell(0, { count: 2 }), 10.8)).toEqual({
            count: 2,
            phase: TellPhase.WindUp,
            startSeconds: 10.8,
            endSeconds: 11.55,
        });
    });
});

describe("isSameTellMask", () => {
    const post = { x: 11.4, z: -6.9 };
    const { swing } = shapes.circle;
    const ring = { swing, source: post, isShot: false };

    it("keeps a ring's mask from the same post, which no aim turns", () => {
        expect(isSameTellMask(ring, { ...ring })).toBe(true);
        expect(paintTellMask(swing, { x: -0.6, z: 0.8 }, post).data).toEqual(
            paintTellMask(swing, shapes.circle.aim, post).data,
        );
    });

    it("paints a wedge, a strip and a shot again every blow", () => {
        for (const { swing: other } of [shapes.wedge, shapes.strip]) {
            const request = { swing: other, source: post, isShot: false };
            expect(isSameTellMask(request, { ...request })).toBe(false);
        }
        const shot = { ...ring, isShot: true };
        expect(isSameTellMask(shot, { ...shot })).toBe(false);
        expect(isSameTellMask(ring, shot)).toBe(false);
    });

    it("paints a ring again once its post moves or its reach changes", () => {
        expect(
            isSameTellMask(ring, {
                ...ring,
                source: { x: post.x + 0.01, z: post.z },
            }),
        ).toBe(false);
        expect(
            isSameTellMask(ring, {
                ...ring,
                swing: { ...swing, reach: swing.reach - 0.5 },
            }),
        ).toBe(false);
    });
});
