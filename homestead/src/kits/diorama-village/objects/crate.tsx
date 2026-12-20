import {
    box,
    defineMapObject,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useCallback, useMemo } from "react";
import { BreakableParts, shapeSplinters } from "../splinters";
import { createMeshBuilder, createTurn, type Point } from "../meshes";
import { crate as crateTexture } from "../painters/furniture";
import { addBarrel, measureBarrelCollider } from "./barrel";

export const crateFields = z.strictObject({
    size: z
        ._default(z.number().check(z.gte(0.4), z.lte(1.4)), 0.9)
        .check(z.describe("Metres along each side of a crate.")),
    count: z
        ._default(z.int().check(z.gte(1), z.lte(6)), 1)
        .check(
            z.describe(
                "How many crates: above 1, a pile of a bottom row and smaller crates on it.",
            ),
        ),
    barrel: z
        ._default(z.boolean(), false)
        .check(z.describe("A barrel standing at one end of the crates.")),
});

type CrateFields = z.output<typeof crateFields>;

//  The reference's crate is 0.9 m a side and its stack 0.85, the bottom
//  row 0.04 m apart and jittered ±0.05 across and ±0.08 deep, turned
//  ±0.12, the upper crates 0.92 the size and set down askew, leaning up
//  to ±0.05 rad each way; its `count` is the bottom row, so ours, the
//  total, lays out its rows from it.
/** The bottom row's and the upper row's crates for a pile of `count`;
 *  two crates stand side by side or one on the other, as the seed falls. */
const rowsOf = (count: number, random: () => number) =>
    count === 2
        ? random() < 0.5
            ? [2, 0]
            : [1, 1]
        : ([
              [1, 0],
              [1, 0],
              [1, 0],
              [2, 1],
              [3, 1],
              [3, 2],
              [4, 2],
          ][count] as [number, number]);

/** The most an upper crate leans either way. */
export const crateLeanRadians = 0.05;

/** One crate of a pile: the middle of its foot, its side and its turn. */
export interface PlacedCrate {
    foot: Point;
    size: number;
    yawRadians: number;
    /** Its top's lean from its foot, along x and along z: none on the
     *  bottom row, which stands on the ground. */
    leanRadians: [along: number, across: number];
}

/** Where each crate of a pile stands and, with `barrel`, where its barrel
 *  stands: the same from one seed in the build and the view. */
export function layOutCrates(fields: CrateFields, seed: number) {
    const random = createSeededRandom(seed);
    const jitter = (amount: number) => (random() * 2 - 1) * amount;
    //  A stream of its own, so the lean moves no crate's place.
    const leans = createSeededRandom(seed ^ 0x1ea4);
    const lean = () => (leans() * 2 - 1) * crateLeanRadians;
    const { size } = fields;
    const [bottom, upper] = rowsOf(fields.count, random);
    const pitch = size + 0.04;
    const crates: PlacedCrate[] = [];
    for (let index = 0; index < bottom; index += 1)
        crates.push({
            foot: [
                (index - (bottom - 1) / 2) * pitch + jitter(0.05),
                0,
                jitter(0.08),
            ],
            size,
            yawRadians: jitter(0.12),
            leanRadians: [0, 0],
        });
    const upperSize = size * 0.92;
    for (let index = 0; index < upper; index += 1) {
        //  Each upper crate sits over the bottom row's middle, a pair a
        //  crate apart.
        const x =
            upper === 1
                ? bottom > 1
                    ? jitter(0.25)
                    : 0
                : (index - 0.5) * (upperSize + 0.02);
        crates.push({
            foot: [x, size, jitter(0.06)],
            size: upperSize,
            yawRadians: jitter(0.15),
            leanRadians: [lean(), lean()],
        });
    }
    const end = random() < 0.5 ? -1 : 1;
    const barrelFoot: Point | null = fields.barrel
        ? [end * ((bottom * pitch) / 2 + 0.45), 0, 0.1 + random() * 0.3]
        : null;
    return { crates, barrelFoot };
}

/** What the crate's build and view take. */
export type CrateShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof crateFields>,
    "fields" | "seed"
>;

/** The pile's faces by texture. */
export function shapeCrates({ fields, seed }: CrateShapeOptions) {
    const { crates, barrelFoot } = layOutCrates(fields, seed);
    const builder = createMeshBuilder();
    for (const { foot, size, yawRadians, leanRadians } of crates) {
        const turn = createTurn(yawRadians, foot);
        const tip = leanRadians.map(Math.tan);
        builder.addBox(
            crateTexture,
            [foot[0] - size / 2, foot[1], foot[2] - size / 2],
            [foot[0] + size / 2, foot[1] + size, foot[2] + size / 2],
            ["bottom"],
            (corner) => {
                const [x, y, z] = turn(corner);
                const rise = y - foot[1];
                return [x + rise * tip[0], y, z + rise * tip[1]];
            },
        );
    }
    if (barrelFoot)
        addBarrel(builder, { foot: barrelFoot, height: 1, lying: false });
    return builder.build();
}

function CrateView({
    entity,
    fields,
    seed,
}: MapObjectViewProps<typeof crateFields>) {
    const parts = useMemo(() => shapeCrates({ fields, seed }), [fields, seed]);
    const broken = useCallback(
        () =>
            shapeSplinters(crateTexture, {
                seed,
                reach: fields.size * (fields.count > 1 ? 1.2 : 0.7),
                count: 5 + fields.count * 2,
            }),
        [fields, seed],
    );
    return <BreakableParts entity={entity} parts={parts} broken={broken} />;
}

export const crate = defineMapObject("crate", {
    category: "props",
    icon: { glyph: "▣", color: "#91683f" },
    scales: false,
    help: "A wooden crate, or a pile of them with a barrel at one end.",
    fields: crateFields,
    build: ({ fields, seed }) => {
        const { crates, barrelFoot } = layOutCrates(fields, seed);
        //  A box for each crate, turned with it, so a character stands on
        //  the crate it sees and no wall stands where none is piled. A
        //  small crate stands within the controller's default step of
        //  0.6 m, so a walk would climb a pile as a stair, onto whatever
        //  stands beside it: each refuses a step up from the ground round
        //  it, and only a jump lands on it.
        const collider: ColliderOptions[] = crates.map(
            ({ foot, size, yawRadians }) => ({
                shape: box({ size: [size, size, size] }),
                offset: [foot[0], foot[1] + size / 2, foot[2]],
                rotation: [0, yawRadians, 0],
                characterStepUp: false,
            }),
        );
        if (barrelFoot)
            collider.push(
                measureBarrelCollider({
                    foot: barrelFoot,
                    height: 1,
                    lying: false,
                }),
            );
        //  Each crate's turned corners reach its half diagonal.
        let [minX, maxX, minZ, maxZ, top] = [0, 0, 0, 0, 0];
        for (const { foot, size } of crates) {
            const reach = (size / 2) * Math.SQRT2;
            minX = Math.min(minX, foot[0] - reach);
            maxX = Math.max(maxX, foot[0] + reach);
            minZ = Math.min(minZ, foot[2] - reach);
            maxZ = Math.max(maxZ, foot[2] + reach);
            top = Math.max(top, foot[1] + size);
        }
        if (barrelFoot) {
            minX = Math.min(minX, barrelFoot[0] - 0.44);
            maxX = Math.max(maxX, barrelFoot[0] + 0.44);
            maxZ = Math.max(maxZ, barrelFoot[2] + 0.44);
            top = Math.max(top, 1);
        }
        return {
            collider,
            bounds: {
                size: [maxX - minX, top, maxZ - minZ],
                offset: [(minX + maxX) / 2, top / 2, (minZ + maxZ) / 2],
            },
        };
    },
    view: CrateView,
});
