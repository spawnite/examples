// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    definePrefab,
    readPlayerId,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    pressInteract,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Material } from "../../src/gathering/resources";
import {
    campChestPrefab,
    CampChestTrait,
    LandmarkChestTrait,
    readCampChestShare,
} from "../../src/landmarks/chest";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import {
    burntCamps,
    placeInYard,
    type BurntCampSite,
} from "../../src/landmarks/sites";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";

//  A real press on a camp's chest that stands in the PvP zone, on a floor
//  there, since the knockout's meadow ends short of the line.

const inZone: BurntCampSite = {
    ...burntCamps[0],
    middle: pastLine(wedgeMiddleDegrees, 60),
};

const floor = definePrefab("chestZoneFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

it("puts the zone's larger count in the opener's bag at a press", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins: game.plugins.map((plugin) =>
            plugin.name === "landmarks"
                ? landmarks({ sites: [inZone] })
                : plugin,
        ),
    });
    const at = placeInYard(inZone, inZone.chest);
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [at.x, -0.5, at.z] });
    const character = spawnBareCharacter(made.world, {
        position: { x: at.x + 1, y: 0, z: at.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    const id = readPlayerId(player);
    const seed = 4_242;
    const chest = spawn(authority, campChestPrefab, {
        position: [at.x, 0, at.z],
        traits: [
            CampChestTrait({
                site: inZone.id,
                credited: [id],
                opened: [],
                seed,
            }),
            LandmarkChestTrait({ site: inZone.id }),
        ],
    });
    //  The offers' pass, once a second.
    for (let tick = 0; tick < 70; tick++) made.step();
    const share = readCampChestShare(made.world, inZone, seed, id);
    expect(share.stacks[0]).toEqual({ item: Material.Ember, count: 20 });
    pressInteract(made.world, character, chest, { clicked: true });
    made.step();
    for (const { item, count } of share.stacks)
        expect(countItem(character, item), item).toBe(count);
});
