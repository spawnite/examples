// @vitest-environment node
import { Box3, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { revolverModel } from "../../src/weapons/gunModels";
import { readRevolverRefits } from "../../src/weapons/HeldRevolver";
import { boundsOf, readPart, regionOf, sliceOf } from "./readGunPart";

//  Each revolver refit adds parts to the one below and takes none away, so
//  the one gun a player keeps grows heavier tier by tier. These read the
//  parts' files as the view stands them; `HeldRevolver.test.tsx` reads
//  which of them swing with the break.

describe("the revolver's refits", () => {
    it("draw every part of the tiers below and add their own", () => {
        const counts = [
            WeaponId.Revolver,
            WeaponId.DoubleActionRevolver,
            WeaponId.BlackwoodRevolver,
            WeaponId.HeartwoodRevolver,
        ].map((gun) => readRevolverRefits(gun));
        const names = counts.map((tier) => tier.map(({ model }) => model));
        expect(names[0]).toEqual([]);
        for (let tier = 1; tier < names.length; tier++) {
            expect(names[tier].length).toBeGreaterThan(names[tier - 1].length);
            expect(names[tier]).toEqual(
                expect.arrayContaining(names[tier - 1]),
            );
        }
    });

    describe("their models", () => {
        const parts = new Map<string, Awaited<ReturnType<typeof readPart>>>();
        let barrel: Awaited<ReturnType<typeof readPart>>;
        beforeAll(async () => {
            barrel = await readPart(revolverModel.barrelAssembly);
            for (const part of readRevolverRefits(WeaponId.HeartwoodRevolver))
                parts.set(part.model, await readPart(part));
        });
        /** The points of the refit file named `model`. */
        const partOf = (model: string) => parts.get(model)!;

        it("draw in the revolver's own materials, with no wood and no brass", () => {
            for (const points of parts.values())
                for (const { material } of points) {
                    expect(material).toMatch(/^revolver-/);
                    expect(material).not.toMatch(/wood|brass/);
                }
        });

        it("raise the double action's top line over the first tier's, behind the front post", () => {
            const muzzle = new Vector3(...revolverModel.muzzle);
            const behindPost = (points: typeof barrel) =>
                new Box3().setFromPoints(
                    points
                        .filter(({ at }) => at.z > muzzle.z + 0.04)
                        .map(({ at }) => at),
                ).max.y;
            expect(
                behindPost(partOf("revolver-double-action-break")),
            ).toBeGreaterThan(behindPost(barrel) + 0.003);
        });

        it("widen the double action's outline down the shroud's flanks with bright steel, as the player sees it from behind the right shoulder", () => {
            //  Where the steel and the shroud cross a plane along the
            //  shroud's middle, ahead of the plates by the cylinder.
            const muzzle = new Vector3(...revolverModel.muzzle);
            const plane = muzzle.z + 0.095;
            const rail = sliceOf(
                partOf("revolver-double-action-break"),
                "revolver-steel",
                "z",
                plane,
            );
            const shroud = sliceOf(barrel, "revolver-shroud-iron", "z", plane);
            expect(rail.isEmpty()).toBe(false);
            expect(shroud.isEmpty()).toBe(false);
            expect(rail.max.x).toBeGreaterThan(shroud.max.x + 0.0015);
            expect(rail.min.x).toBeLessThan(shroud.min.x - 0.0015);
        });

        it("house the double action's lockwork in a stepped steel block on the frame's right flank, larger than a plate", async () => {
            //  The steel standing off the right flank behind the cylinder,
            //  and its crossing 2 cm behind the cylinder about its axis.
            const frame = await readPart(revolverModel.frame);
            const back = new Vector3(...revolverModel.cylinderBack);
            const right = regionOf({
                x: [0, Infinity],
                y: [back.y - 0.008, back.y + 0.008],
            });
            const plane = back.z + 0.02;
            const flank = sliceOf(frame, "revolver-iron", "z", plane, right);
            expect(flank.isEmpty()).toBe(false);
            const part = partOf("revolver-double-action");
            const housing = boundsOf(
                part,
                "revolver-steel",
                (at) => at.x > flank.max.x - 0.001 && at.z > back.z + 0.002,
            );
            expect(housing.max.z - housing.min.z).toBeGreaterThan(0.028);
            expect(housing.max.y - housing.min.y).toBeGreaterThan(0.03);
            const step = sliceOf(part, "revolver-steel", "z", plane, right);
            expect(step.max.x).toBeGreaterThan(flank.max.x + 0.003);
        });

        it("seat the double action's side rails in stepped end blocks, rather than laying them on as strips", () => {
            //  The rail is the steel on the shroud's right flank ahead of
            //  the cylinder, in its height band; near each end it stands
            //  further out than along its middle.
            const muzzle = new Vector3(...revolverModel.muzzle);
            const front = boundsOf(barrel, "revolver-steel").min.z;
            const shroud = sliceOf(
                barrel,
                "revolver-shroud-iron",
                "z",
                muzzle.z + 0.095,
            );
            const part = partOf("revolver-double-action-break");
            const middle = sliceOf(
                part,
                "revolver-steel",
                "z",
                muzzle.z + 0.095,
                regionOf({ x: [0, Infinity] }),
            );
            const flank = regionOf({
                x: [shroud.max.x, Infinity],
                y: [middle.min.y - 0.001, middle.max.y + 0.001],
                z: [muzzle.z, front],
            });
            const rail = boundsOf(part, "revolver-steel", (at) =>
                flank.containsPoint(at),
            );
            expect(rail.isEmpty()).toBe(false);
            for (const z of [rail.min.z + 0.003, rail.max.z - 0.003]) {
                const end = sliceOf(part, "revolver-steel", "z", z, flank);
                expect(end.max.x).toBeGreaterThan(middle.max.x + 0.0008);
            }
        });

        it("raise the double action's rear sight into steel wings over the latch", async () => {
            const frame = await readPart(revolverModel.frame);
            const latch = boundsOf(frame, "revolver-steel").max.y;
            const wings = boundsOf(
                partOf("revolver-double-action"),
                "revolver-steel",
            ).max.y;
            expect(wings).toBeGreaterThan(latch + 0.002);
        });

        it("hang the blackwood's loader under the lug, well ahead of the hinge and the hands", () => {
            const loader = boundsOf(
                partOf("revolver-blackwood-break"),
                "revolver-grip",
            );
            expect(loader.isEmpty()).toBe(false);
            const hinge = new Vector3(...revolverModel.barrelAssembly.at);
            expect(loader.max.z).toBeLessThan(hinge.z - 0.03);
            const bore = boundsOf(barrel, "revolver-bore");
            expect(loader.max.y).toBeLessThan(bore.min.y - 0.025);
            expect(Math.abs(loader.getCenter(new Vector3()).x)).toBeLessThan(
                0.001,
            );
        });

        it("end the heartwood's muzzle block flush with the muzzle, so every tier fires from one point", () => {
            const block = boundsOf(
                partOf("revolver-heartwood-break"),
                "revolver-shroud-iron",
            );
            const muzzle = new Vector3(...revolverModel.muzzle);
            expect(block.min.z).toBeGreaterThan(muzzle.z - 0.001);
            expect(block.min.z).toBeLessThan(muzzle.z + 0.002);
            //  Wider than the shroud it sits over.
            const shroud = boundsOf(barrel, "revolver-shroud-iron");
            expect(block.max.x).toBeGreaterThan(shroud.max.x + 0.001);
        });
    });
});
