// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { findGroundMaterial } from "../../src/combat/views/groundMaterial";
import { SurfaceMaterial } from "../../src/combat/worldDamage";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld } from "../farm/farmyard";

it("reads the glade's ground, which keeps no marks of its own", async ({
    scene,
}) => {
    const { world } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    await scene(Glade, world, { name: FarmMap.Glade });

    expect(findGroundMaterial(world, { x: -4.5, z: -3.5 }), "grass").toBe(
        SurfaceMaterial.Grass,
    );
    expect(findGroundMaterial(world, { x: -1, z: 9 }), "path").toBe(
        SurfaceMaterial.Dirt,
    );
    expect(
        findGroundMaterial(world, { x: 500, z: 500 }),
        "off the map",
    ).toBeNull();
});
