// @vitest-environment node
import { NodeIO } from "@gltf-transform/core";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { layFortLanterns, readFortGlints } from "../../src/pine/FortLanterns";
import {
    pineFortDimensions,
    pineFortSides,
    pineFortTowerFrom,
    readFortPoint,
} from "../../src/pine/fortLayout";

const flat = () => 0;
const { gatewayWidth, gatehouse, lanterns: hangs } = pineFortDimensions;
const gatePost = gatewayWidth / 2 + gatehouse.post;

/** A lantern's place in its side's frame, across the wall and inward. */
function readFramePlace(
    side: (typeof pineFortSides)[number],
    at: { x: number; z: number },
) {
    const origin = readFortPoint(side, { across: 0, inward: 0 });
    const across = readFortPoint(side, { across: 1, inward: 0 });
    const inward = readFortPoint(side, { across: 0, inward: 1 });
    const dx = at.x - origin.x;
    const dz = at.z - origin.z;
    return {
        across: dx * (across.x - origin.x) + dz * (across.z - origin.z),
        inward: dx * (inward.x - origin.x) + dz * (inward.z - origin.z),
    };
}

/** Each side's lanterns of `kind`, in its frame. */
function readSideLanterns(kind: string) {
    const all = layFortLanterns(flat);
    const perSide = all.length / pineFortSides.length;
    return pineFortSides.map((side, index) =>
        all
            .slice(index * perSide, (index + 1) * perSide)
            .filter((lantern) => lantern.kind === kind)
            .map((lantern) => readFramePlace(side, lantern)),
    );
}

describe("the fort's lanterns", () => {
    it("hangs one walk lantern at the middle of each inner bay of each run's gallery", () => {
        //  A bay runs between two rafters over posts, from the gatehouse's
        //  gable to the tower's eave, as models/pine_fort_kit.py builds it.
        //  The two end bays hang none: the gatehouse's and the tower's own
        //  lanterns light them.
        const edges = [
            gatePost + 0.6,
            ...hangs.walk.across,
            pineFortTowerFrom - 0.7,
        ];
        for (const walk of readSideLanterns("walk")) {
            for (const sign of [-1, 1]) {
                const run = walk
                    .filter(({ across }) => Math.sign(across) === sign)
                    .map(({ across }) => Math.abs(across));
                const bays = edges.slice(1).map((end, index) => ({
                    middle: (edges[index] + end) / 2,
                    held: run.filter(
                        (across) => across > edges[index] && across < end,
                    ),
                }));
                expect(bays.map(({ held }) => held.length)).toEqual(
                    bays.map((_, index) =>
                        index === 0 || index === bays.length - 1 ? 0 : 1,
                    ),
                );
                for (const { middle, held } of bays)
                    for (const across of held)
                        expect(across).toBeCloseTo(middle, 3);
            }
        }
    });

    it("hangs one lantern off each run's road face at every other post line of the gallery, from the first", () => {
        const posts = hangs.walk.across.filter((_, index) => index % 2 === 0);
        for (const wall of readSideLanterns("wall")) {
            for (const sign of [-1, 1]) {
                const run = wall
                    .filter(({ across }) => Math.sign(across) === sign)
                    .map(({ across }) => Math.abs(across))
                    .sort((a, b) => a - b);
                expect(run).toHaveLength(posts.length);
                run.forEach((across, index) =>
                    expect(across).toBeCloseTo(posts[index], 6),
                );
            }
            for (const { across, inward } of wall) {
                expect(Math.abs(across)).toBeGreaterThan(gatePost);
                expect(Math.abs(across)).toBeLessThan(pineFortTowerFrom);
                expect(inward).toBeLessThan(0);
            }
        }
    });

    it("keeps a far glint at the middle lantern of each run's road face alone", () => {
        const { across: posts } = hangs.walk;
        const middle = posts[(posts.length - 1) / 2];
        pineFortSides.forEach((side, index) => {
            const all = layFortLanterns(flat);
            const perSide = all.length / pineFortSides.length;
            const glinting = readFortGlints(
                all.slice(index * perSide, (index + 1) * perSide),
            )
                .filter(({ kind }) => kind === "wall")
                .map((lantern) => readFramePlace(side, lantern).across)
                .sort((a, b) => a - b);
            expect(glinting).toHaveLength(2);
            expect(glinting[0]).toBeCloseTo(-middle, 6);
            expect(glinting[1]).toBeCloseTo(middle, 6);
        });
    });

    it("glints no more lanterns than the 16 a side it had, since each glint is a value written every frame", () => {
        const lanterns = layFortLanterns(flat);
        expect(readFortGlints(lanterns).length).toBeLessThanOrEqual(
            16 * pineFortSides.length,
        );
        expect(
            readFortGlints(lanterns).some(({ kind }) => kind === "wall"),
        ).toBe(true);
    });
});

describe("the fort's timber grain", () => {
    it.each(["pine-fort-palisade", "pine-fort-palisade-far"])(
        "lays every face of %s's timber in one cell of the grain, bark or hewn",
        async (name) => {
            const file = await readFile(
                new URL(
                    `../../public/assets/pine-fort/${name}.glb`,
                    import.meta.url,
                ),
            );
            const document = await new NodeIO().readBinary(
                new Uint8Array(file),
            );
            let faces = 0;
            const across: number[] = [];
            for (const mesh of document.getRoot().listMeshes()) {
                for (const primitive of mesh.listPrimitives()) {
                    if (
                        primitive.getMaterial()?.getName() !==
                        "pine-fort-timber"
                    )
                        continue;
                    const uv = primitive.getAttribute("TEXCOORD_0")!;
                    const indices = primitive.getIndices()!.getArray()!;
                    for (let index = 0; index < indices.length; index += 3) {
                        const us = [0, 1, 2].map(
                            (corner) =>
                                uv.getElement(indices[index + corner], [])[0],
                        );
                        faces += 1;
                        const cells = new Set(us.map((u) => (u < 0.5 ? 0 : 1)));
                        if (cells.size > 1 || us.some((u) => u < 0 || u > 1))
                            across.push(index / 3);
                    }
                }
            }
            expect(faces).toBeGreaterThan(1000);
            expect(across).toEqual([]);
        },
    );
});
