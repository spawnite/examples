// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { MeshStandardMaterial, Texture } from "three";
import { propMaterials, revolverTiers } from "../../src/forest/propMaterials";
import { readGlow } from "./readGunGlow";

//  Each revolver refit reads as the same top-break made better: its steel
//  and grip as the first tier's, its seam brighter, and resin set in the
//  recesses the first tier leaves dark.

const finish = () => new MeshStandardMaterial({ name: "revolver-finish" });
const refit = () => new MeshStandardMaterial({ name: "revolver-refit-finish" });

describe("the revolver's tiers", () => {
    it("glow brighter at the grip's seam each tier", () => {
        const original = finish();
        const first = readGlow(propMaterials.revolver(original), "seam").r;
        const blackwood = readGlow(
            revolverTiers.blackwood.frame(original),
            "seam",
        ).r;
        const heartwood = readGlow(
            revolverTiers.heartwood.frame(original),
            "seam",
        ).r;
        expect(first).toBeGreaterThan(0);
        expect(blackwood).toBeGreaterThan(first);
        expect(heartwood).toBeGreaterThan(blackwood);
    });

    it("set resin in the break's recesses from the blackwood refit, and the frame's at the heartwood", () => {
        const original = finish();
        const recess = refit();
        expect(
            readGlow(propMaterials["revolver-break"](original), "inlay").r,
        ).toBe(0);
        expect(
            readGlow(revolverTiers.blackwood.break(recess), "inlay").r,
        ).toBeGreaterThan(0);
        expect(readGlow(revolverTiers.blackwood.frame(recess), "inlay").r).toBe(
            0,
        );
        expect(
            readGlow(revolverTiers.heartwood.frame(recess), "inlay").r,
        ).toBeGreaterThan(
            readGlow(revolverTiers.blackwood.break(recess), "inlay").r,
        );
    });

    it("keep the first tier's black grip and steel", () => {
        const original = finish();
        original.map = new Texture();
        const first = propMaterials.revolver(original) as MeshStandardMaterial;
        for (const tier of [revolverTiers.blackwood, revolverTiers.heartwood]) {
            const worn = tier.frame(original) as MeshStandardMaterial;
            expect(worn.map).toBe(original.map);
            expect(worn.color.getHex()).toBe(first.color.getHex());
        }
    });
});
