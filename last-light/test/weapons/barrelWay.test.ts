// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MathUtils, Quaternion, Vector3 } from "three";
import { WeaponsTrait } from "@spawnite/engine";
import { weaponIds } from "../../src/weapons/arms";
import { revolverModel } from "../../src/weapons/gunModels";
import {
    keepBarrel,
    keepBarrelWay,
    placeBarrel,
} from "../../src/weapons/pageGuns";
import { openNight } from "../night/scene";

//  The muzzle flash turns with the kicked barrel: each drawn gun keeps the
//  way its barrel points beside its tip, and every gun with a flash gives
//  it to the engine as the weapon's `muzzleDirection`.

describe("placeBarrel", () => {
    it("points the barrel down the gun's -z, turned with the kick, and puts the tip at the muzzle", () => {
        const kick = MathUtils.degToRad(30);
        const pose = {
            position: new Vector3(1, 2, 3),
            quaternion: new Quaternion().setFromAxisAngle(
                new Vector3(1, 0, 0),
                kick,
            ),
        };
        const tip = new Vector3();
        const way = new Vector3();
        placeBarrel({ tip, way }, pose, revolverModel.muzzle);
        expect(way.x).toBeCloseTo(0);
        expect(way.y).toBeCloseTo(Math.sin(kick));
        expect(way.z).toBeCloseTo(-Math.cos(kick));
        const expected = new Vector3(...revolverModel.muzzle)
            .applyQuaternion(pose.quaternion)
            .add(pose.position);
        expect(tip.distanceTo(expected)).toBeCloseTo(0);
    });
});

describe("the guns' muzzle direction", () => {
    it("gives every gun its drawn barrel's way, kick included", async () => {
        const night = await openNight({ second: 300, lanterns: [[80, 80]] });
        const registry = night.world.get(WeaponsTrait);
        for (const gun of weaponIds) {
            const weapon = registry?.get(gun);
            expect(weapon?.muzzleFlash).toBeDefined();
            const shooter = night.world.spawn();
            const way = new Vector3(0, 0.5, -0.866);
            keepBarrel(shooter, new Vector3());
            keepBarrelWay(shooter, way);
            expect(weapon?.muzzleDirection?.(shooter, new Vector3())).toEqual(
                way,
            );
            keepBarrelWay(shooter, null);
            expect(
                weapon?.muzzleDirection?.(shooter, new Vector3()),
            ).toBeNull();
            keepBarrel(shooter, null);
        }
    });
});
