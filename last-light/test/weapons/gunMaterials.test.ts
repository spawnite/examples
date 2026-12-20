// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { Color, MeshStandardMaterial, Texture } from "three";
import { readExposureWeight } from "@spawnite/engine";
import {
    propMaterials,
    readLongGunProp,
    revolverTiers,
} from "../../src/forest/propMaterials";
import { gunGlowUvs } from "../../src/weapons/gunGlow";
import { readGlow, readTexels } from "./readGunGlow";
import { readPieces } from "./readGunPart";
import { revolverModel, rifleModel } from "../../src/weapons/gunModels";
import { nightScreenExposure } from "../../src/scenes/forestLooks";

//  Every part a gun's view draws wears the game's painted material: a part
//  split into a model of its own, such as the revolver's hammer, kept the
//  file's raw material while the rest of the gun took the paint.

describe("the guns' parts", () => {
    it("each wear a material the game registers", () => {
        for (const gun of [revolverModel, rifleModel])
            for (const part of Object.values(gun))
                if (typeof part === "object" && part && "model" in part)
                    expect(propMaterials[part.model], part.model).toBeDefined();
    });

    it("preserves the baked maps on every material the guns export", async () => {
        //  The file's own maps, which the game draws whole: no painted grain
        //  that flattens a map's detail in the sun.
        const baked = (model: string, name: string) => {
            const map = new Texture();
            const roughness = new Texture();
            const original = new MeshStandardMaterial({
                name,
                map,
                roughnessMap: roughness,
                metalnessMap: roughness,
            });
            const material = propMaterials[model](
                original,
            ) as MeshStandardMaterial;
            const options = material.userData.spawnitePaintedOptions as
                { grain?: unknown } | undefined;
            return {
                map: material.map === map,
                roughness: material.roughnessMap === roughness,
                metalness: material.metalnessMap === roughness,
                //  The painted surface's options, as the engine keeps them:
                //  a material that skipped the surface has none.
                painted: options !== undefined,
                grain: options?.grain,
            };
        };
        const drawn = {
            map: true,
            roughness: true,
            metalness: true,
            painted: true,
            grain: undefined,
        };
        const parts = [
            "revolver",
            "revolver-break",
            "revolver-hammer",
            "revolver-double-action",
            "revolver-double-action-break",
            "revolver-blackwood-break",
            "revolver-heartwood-break",
            "blackwood-rifle",
            "blackwood-rifle-bolt",
            "rifle-loading-kit",
            "rifle-band",
            "rifle-magazine",
            "rifle-resin-sight",
            "rifle-brace",
            "rifle-heavy-barrel",
        ];
        const io = new NodeIO();
        for (const model of parts) {
            const file = await io.read(
                join(import.meta.dirname, `../../public/assets/${model}.glb`),
            );
            for (const material of file.getRoot().listMaterials()) {
                const name = material.getName();
                const label = `${model} ${name}`;
                if (name === "blackwood-rifle-lens") {
                    const worn = propMaterials[model](
                        new MeshStandardMaterial({ name }),
                    );
                    expect(worn.transparent, label).toBe(true);
                    expect(worn.opacity, label).toBeLessThan(0.7);
                    continue;
                }
                expect(material.getBaseColorTexture(), label).not.toBeNull();
                expect(
                    material.getMetallicRoughnessTexture(),
                    label,
                ).not.toBeNull();
                expect(baked(model, name), label).toEqual(drawn);
            }
        }
    });

    it("shares each non-glowing rifle part's material across tiers", () => {
        for (const { model } of [
            rifleModel.bolt,
            rifleModel.loadingKit,
            rifleModel.secondBand,
            rifleModel.brace,
        ]) {
            const original = new MeshStandardMaterial({ name: "rifle-baked" });
            const registered = propMaterials[model](original);
            for (const share of [0.3, 0.65, 1])
                expect(readLongGunProp(share)(original), model).toBe(
                    registered,
                );
        }
    });
});

type Region = keyof typeof gunGlowUvs;

/** Expects `glow` within 2% of `expected`'s brightest channel. */
function expectGlow(glow: Color, expected: Color, label: string) {
    const scale = Math.max(expected.r, expected.g, expected.b, 1e-6);
    for (const channel of ["r", "g", "b"] as const)
        expect(
            Math.abs(glow[channel] - expected[channel]) / scale,
            `${label} ${channel}`,
        ).toBeLessThan(0.02);
}

const black = new Color(0, 0, 0);
const finish = () => new MeshStandardMaterial({ name: "revolver-finish" });

describe("the rifle's baked resin", () => {
    it.each([0.3, 0.65, 1])("lights the seam at share %s", (share) => {
        const original = new MeshStandardMaterial({ name: "rifle-finish" });
        const material = readLongGunProp(share)(original);
        const expected = new Color("#ffa040").multiplyScalar(
            1.3 * share * nightScreenExposure,
        );

        expectGlow(readGlow(material, "seam"), expected, "rifle seam");
        expectGlow(readGlow(material, "inlay"), black, "rifle inlay");
        expect(readExposureWeight(material)).toBe(0);
    });
});

describe("the held revolver's one material", () => {
    it("dresses each look's finish in one material every copy shares, three looks to a part, so all four tiers draw each part in three batches", () => {
        //  An instanced copy's batch is its geometry and material, and every
        //  tier's frame and break are the same two files: the first tier
        //  and the double action wear the registered look, the refits
        //  their own.
        for (const [part, registered] of [
            ["frame", propMaterials.revolver],
            ["break", propMaterials["revolver-break"]],
        ] as const) {
            const original = finish();
            const looks = [
                registered,
                revolverTiers.blackwood[part],
                revolverTiers.heartwood[part],
            ];
            const dressed = looks.map((dress) => dress(original));
            looks.forEach((dress, index) =>
                expect(dress(original), `${part} ${index}`).toBe(
                    dressed[index],
                ),
            );
            expect(new Set(dressed).size, part).toBe(3);
        }
    });

    it("lights the bead and the grip's inlay as the first tier's resin glowed, and leaves its recesses dark", () => {
        const resin = new Color("#ffa040").multiplyScalar(
            1.3 * nightScreenExposure,
        );
        for (const model of ["revolver", "revolver-break"]) {
            const material = propMaterials[model](finish());
            expectGlow(readGlow(material, "seam"), resin, model);
            expectGlow(readGlow(material, "inlay"), black, model);
            //  Held through the frame's exposure, as the resin was.
            expect(readExposureWeight(material), model).toBe(0);
        }
    });

    it("lights each refit's seam and only its inlaid recesses in the chosen amber", () => {
        const tiers = [
            [
                "blackwood",
                revolverTiers.blackwood,
                1.9,
                { frame: 0, break: 1.2 },
            ],
            ["heartwood", revolverTiers.heartwood, 2.6, { frame: 2, break: 2 }],
        ] as const;
        const amber = (strength: number) =>
            new Color("#ff8424").multiplyScalar(strength * nightScreenExposure);
        for (const [name, tier, seam, inlay] of tiers)
            for (const [part, dress] of [
                ["frame", tier.frame],
                ["break", tier.break],
            ] as const) {
                const material = dress(finish());
                const label = `${name} ${part}`;
                expectGlow(readGlow(material, "seam"), amber(seam), label);
                expectGlow(
                    readGlow(material, "inlay"),
                    amber(inlay[part]),
                    label,
                );
            }
    });

    it("glows nowhere off the strip's two regions", () => {
        const material = revolverTiers.heartwood.break(finish());
        const { data, width, height } = readTexels(
            (material as MeshStandardMaterial).emissiveMap,
        );
        const lit: [number, number][] = [];
        for (let row = 0; row < height; row++)
            for (let column = 0; column < width; column++) {
                const at = (row * width + column) * 4;
                if (data[at] + data[at + 1] + data[at + 2] > 0)
                    lit.push([column, row]);
            }
        expect(lit).toEqual([
            [width - 1, 0],
            [width - 1, 1],
        ]);
    });

    it.each([
        "revolver-double-action",
        "revolver-double-action-break",
        "revolver-blackwood-break",
        "revolver-heartwood-break",
    ])("%s keeps its finish UVs separate from its glow", async (model) => {
        const document = await new NodeIO().read(
            join(import.meta.dirname, `../../public/assets/${model}.glb`),
        );
        const [primitive] = document.getRoot().listMeshes()[0].listPrimitives();
        const surface = primitive.getAttribute("TEXCOORD_0")!.getArray()!;
        const glow = primitive.getAttribute("TEXCOORD_1")!.getArray()!;
        const indices = primitive.getIndices()!.getArray()!;
        const regions: Record<string, Region> = {
            "revolver-resin": "seam",
            "revolver-vent-bore": "inlay",
        };
        let corner = 0;
        for (const piece of readPieces(model)!) {
            const region = regions[piece.material];
            const label = `${model} ${piece.material}`;
            const finishPoints = new Set<string>();
            const expected = region ? gunGlowUvs[region] : [0, 1];
            for (let left = piece.triangles * 3; left > 0; left--, corner++) {
                const at = indices[corner] * 2;
                expect(glow[at], label).toBeCloseTo(expected[0], 5);
                expect(glow[at + 1], label).toBeCloseTo(expected[1], 5);
                finishPoints.add(`${surface[at]},${surface[at + 1]}`);
            }
            if (region === "inlay")
                expect(finishPoints.size, label).toBeGreaterThan(3);
        }
        expect(corner).toBe(indices.length);

        const name = primitive.getMaterial()!.getName();
        const finish = new MeshStandardMaterial({ name });
        for (const dress of [
            propMaterials[model],
            revolverTiers.blackwood.frame,
            revolverTiers.blackwood.break,
            revolverTiers.heartwood.frame,
            revolverTiers.heartwood.break,
        ]) {
            const worn = dress(finish) as MeshStandardMaterial;
            expect(worn.emissiveMap!.channel).toBe(1);
        }
    });

    it.each([
        "revolver",
        "revolver-break",
        "blackwood-rifle",
        "rifle-magazine",
        "rifle-resin-sight",
        "rifle-heavy-barrel",
    ])(
        "%s places only the lit faces on the baked glow strip",
        async (model) => {
            const regions: Record<string, Region> = {
                "revolver-resin": "seam",
                "revolver-vent-bore": "inlay",
                "blackwood-rifle-resin": "seam",
            };
            const document = await new NodeIO().read(
                join(import.meta.dirname, `../../public/assets/${model}.glb`),
            );
            const primitives = document
                .getRoot()
                .listMeshes()
                .flatMap((mesh) => mesh.listPrimitives());
            const baked = primitives.filter(
                (primitive) =>
                    primitive.getMaterial()!.getName() !==
                    "blackwood-rifle-lens",
            );
            expect(baked).toHaveLength(1);
            expect(primitives).toHaveLength(
                model === "rifle-resin-sight" ? 2 : 1,
            );
            const uvs = baked[0].getAttribute("TEXCOORD_0")!.getArray()!;
            const indices = baked[0].getIndices()!.getArray()!;
            const pieces = readPieces(model)!;
            expect(pieces.some((piece) => regions[piece.material])).toBe(true);
            let triangle = 0;
            for (const piece of pieces) {
                const region = regions[piece.material];
                const label = `${model} ${piece.material}`;
                for (let k = 0; k < piece.triangles * 3; k++) {
                    const vertex = indices[triangle * 3 + k];
                    const [u, v] = [uvs[vertex * 2], uvs[vertex * 2 + 1]];
                    if (region) {
                        expect(u, label).toBeCloseTo(gunGlowUvs[region][0], 5);
                        expect(v, label).toBeCloseTo(gunGlowUvs[region][1], 5);
                    } else expect(u, label).toBeLessThan(31 / 32);
                }
                triangle += piece.triangles;
            }
            expect(triangle * 3).toBe(indices.length);
        },
    );
});
