// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { revolverModel, rifleModel } from "../../src/weapons/gunModels";
import { readFittedParts } from "../../src/weapons/rifleFits";
import { Carry, carriedParts, readGunDepth } from "./passThrough";

//  The pass-through measure reads each carried gun as the tier the keeper
//  carries draws it, so a part a refit adds, such as the loading kit's
//  shell holder on the fore-end, is read against his body too.

describe("the pass-through measure's carried guns", () => {
    it("read the rifle with every part its tier draws", () => {
        const drawn = readFittedParts(WeaponId.Rifle);
        expect(drawn.length).toBeGreaterThan(0);
        expect(carriedParts(Carry.Rifle)).toEqual([
            rifleModel.body,
            rifleModel.bolt,
            ...drawn.map((part) => rifleModel[part]),
        ]);
    });

    it("read the revolver's frame, break and hammer", () => {
        expect(carriedParts(Carry.Revolver)).toEqual([
            revolverModel.frame,
            revolverModel.barrelAssembly,
            revolverModel.hammer,
        ]);
    });

    //  The rifle's body holds this probe 1.97 cm deep, by a face of
    //  another part that one soup of every part read as the nearest.
    it("reads a point inside one part past another part's nearer face", async () => {
        const depth = await readGunDepth(Carry.Rifle);
        expect(depth(0, -0.02, -0.088)).toBeGreaterThan(0.015);
    });

    //  A zero-area face in one part read NaN, which hid each probe's
    //  depth in the other part: the rifle's second band and the
    //  revolver's frame.
    it("reads a point inside one part past another part's zero-area face", async () => {
        const rifle = await readGunDepth(Carry.Rifle);
        expect(rifle(-0.007, 0.022, -0.125)).toBeGreaterThan(0.008);
        const revolver = await readGunDepth(Carry.Revolver);
        expect(revolver(-0.007, 0.001, -0.075)).toBeGreaterThan(0.0035);
    });
});
