// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color, MeshBasicMaterial, MeshStandardMaterial } from "three";
import {
    holdNightEffect,
    holdNightGlow,
    readNightGlowFactor,
} from "../../src/effects/heldGlow";
import { nightScreenExposure } from "../../src/scenes/forestLooks";

//  A glow tuned under the night's exposure, held through the frame's, draws
//  at night as it was tuned, whatever its weight.

/** What a colour of 1 draws as at `exposure` under `weight`, as the
 *  engine blends the held and the exposed glow in linear light. */
const drawn = (factor: number, weight: number, exposure: number) =>
    factor * (1 + weight * (exposure - 1));

describe("a held night glow", () => {
    it("draws at night as when it was tuned exposed, at every weight", () => {
        for (const weight of [0, 0.25, 0.5, 1])
            expect(
                drawn(readNightGlowFactor(weight), weight, nightScreenExposure),
            ).toBeCloseTo(nightScreenExposure, 9);
    });

    it("draws the same at noon as at night with no weight", () => {
        const factor = readNightGlowFactor(0);
        expect(drawn(factor, 0, 2.4)).toBe(
            drawn(factor, 0, nightScreenExposure),
        );
    });

    it("scales an unlit glow's colour and a lit one's emission alone", () => {
        const unlit = holdNightGlow(
            new MeshBasicMaterial({ color: new Color(1, 0.5, 0.2) }),
        );
        expect(unlit.color.r).toBeCloseTo(nightScreenExposure, 9);
        const lit = holdNightGlow(
            new MeshStandardMaterial({
                color: new Color(0.4, 0.4, 0.4),
                emissive: new Color(1, 0.5, 0.2),
            }),
            0.5,
        );
        expect(lit.emissive.r).toBeCloseTo(readNightGlowFactor(0.5), 9);
        expect(lit.color.r).toBeCloseTo(0.4, 9);
    });

    it("holds an effect file's every material by its weight and scales each start colour by its material's, the file left as it is", () => {
        const color = { r: 2, g: 1, b: 0.5, a: 1 };
        const file = {
            materials: [
                { uuid: "flame", userData: {} },
                { uuid: "core", userData: {} },
            ],
            object: {
                type: "Group",
                children: [
                    {
                        type: "ParticleEmitter",
                        ps: {
                            material: "flame",
                            startColor: { type: "ConstantColor", color },
                        },
                    },
                    {
                        type: "ParticleEmitter",
                        ps: {
                            material: "flame",
                            startColor: {
                                type: "ColorRange",
                                a: color,
                                b: color,
                            },
                        },
                    },
                    {
                        type: "ParticleEmitter",
                        ps: {
                            material: "core",
                            startColor: { type: "ConstantColor", color },
                        },
                    },
                ],
            },
        };

        const held = holdNightEffect(file, { weights: { core: 0.5 } });

        expect(held.materials.map((material) => material.userData)).toEqual([
            { exposureWeight: 0 },
            { exposureWeight: 0.5 },
        ]);
        const [constant, range, core] = held.object.children;
        expect(constant.ps.startColor.color?.r).toBeCloseTo(
            2 * nightScreenExposure,
            9,
        );
        expect(range.ps.startColor.b?.g).toBeCloseTo(nightScreenExposure, 9);
        expect(range.ps.startColor.a?.a).toBe(1);
        expect(core.ps.startColor.color?.r).toBeCloseTo(
            2 * readNightGlowFactor(0.5),
            9,
        );
        expect(file.materials[0].userData).toEqual({});
        expect(color.r).toBe(2);
    });

    it("refuses a start colour it cannot scale, naming its type", () => {
        expect(() =>
            holdNightEffect({
                materials: [],
                object: {
                    type: "ParticleEmitter",
                    ps: { material: "flame", startColor: { type: "Gradient" } },
                },
            }),
        ).toThrow(/Gradient/);
    });
});
