// @vitest-environment node
import { expect } from "vitest";
import {
    findCharacter,
    MapObjectTrait,
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
    type World,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import type { Position } from "@spawnite/engine";
import { StruckTrait } from "../../src/kits/diorama-village/struck";
import { GatherableTrait } from "../../src/kits/diorama-village";
import {
    GrassAnswer,
    HitKind,
    markGround,
    type Mark,
    readGround,
    readMarks,
    strikeProp,
    SurfaceMaterial,
    worldDamageTuning,
} from "../../src/combat/worldDamage";
import { MarkPicture } from "../../src/combat/damage/markCards";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import {
    FarmMap,
    FarmMapTrait,
    mapFiles,
    requireRoad,
} from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { villagePlotPosition } from "../../src/scenes/Village";
import { click } from "../combat/click";
import { findAt, it, loadFarmWorld, mapScenes, readPosition } from "./farmyard";
import { runInAct } from "../runInAct";

/** The maps where the sword cuts grass and nothing fights, each with the
 *  map whose road a player arrives by. */
const grassMaps = [
    [FarmMap.Village, FarmMap.Farm],
    [FarmMap.Harbour, FarmMap.Village],
    [FarmMap.Mine, FarmMap.Harbour],
] as const;

type GrassMap = (typeof grassMaps)[number][0];

/** Whether (x, z) and the ground a swing south of it reaches grow grass,
 *  out to the diagonal's tip 1.4 m aside and 1.5 m on. */
function isGrassAhead(world: World, map: string, x: number, z: number) {
    return [
        [0, 0],
        [0, 0.6],
        [0, 1.2],
        [-0.6, 1],
        [0.6, 1],
        [-1.4, 1.5],
        [1.4, 1.5],
    ].every(([dx, dz]) => {
        const ground = readGround(world, map, x + dx, z + dz);
        return (
            ground?.material === SurfaceMaterial.Grass && !ground.isOvergrown
        );
    });
}

/** The nearest point to `from` whose ground and the ground south of it
 *  are grass, from rings round it. */
function findGrass(
    world: World,
    map: string,
    [x0, , z0]: Position,
    isWanted = isGrassAhead,
) {
    for (let radius = 0; radius < 20; radius += 0.5)
        for (let turn = 0; turn < 24; turn += 1) {
            const x = x0 + radius * Math.cos((turn / 24) * Math.PI * 2);
            const z = z0 + radius * Math.sin((turn / 24) * Math.PI * 2);
            if (isWanted(world, map, x, z)) return { x, z };
        }
    return expect.unreachable(`no grass near the road on ${map}`);
}

/** `map` with the sword made, so the click swings it, and its player's
 *  character. */
async function openArmed(scene: Scene, map: GrassMap, from: FarmMap) {
    const { world } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    const farm = await scene(mapScenes[map], world, { name: map });
    const player = runInAct(() => addPlayer(world, { name: "Ada" }));
    stepSeconds(farm, 0.5);
    const character =
        findCharacter(world, player) ?? expect.unreachable("no character");
    const file = mapFiles[map];
    const start = requireRoad(map, from).end.position;
    /** The marks one swing from (x, z) leaves, south unless `aim` says. */
    const swingAt = (
        { x, z }: { x: number; z: number },
        aim = { x: 0, z: 1 },
    ) => {
        const top = readGround(world, file, x, z)?.top ?? 1;
        teleport(authority, character, {
            position: { x, y: top + 0.2, z },
            keepVelocity: false,
        });
        stepSeconds(farm, 0.2);
        const held = new Set(readMarks(world).map(({ id }) => id));
        click(farm, aim);
        //  Past the combo's window, so each click opens on the diagonal.
        stepSeconds(farm, 2);
        return readMarks(world).filter(({ id }) => !held.has(id));
    };
    return { farm, world, player, character, file, start, swingAt };
}

for (const [map, from] of grassMaps) {
    it(`cuts the ${map}'s grass where a swing passes`, async ({ scene }) => {
        const { world, file, start, swingAt } = await openArmed(
            scene,
            map,
            from,
        );
        const grass = findGrass(world, file, start);

        expect(swingAt(grass)).toContainEqual(
            expect.objectContaining({
                picture: MarkPicture.GrassGash,
                clearRadius: worldDamageTuning.cutRadius,
            }),
        );
    });

    it(`leaves every map object on the ${map} whole under the heaviest blows`, async ({
        scene,
    }) => {
        const { farm } = await openArmed(scene, map, from);
        const authority = requireAuthority(farm.world);
        const objects = [...farm.world.query(MapObjectTrait)];
        expect(objects.length).toBeGreaterThan(0);
        for (const prop of objects)
            for (let blow = 0; blow < 8; blow += 1)
                strikeProp(authority, farm.world, prop, {
                    kind: HitKind.HeavyCut,
                    aimX: 1,
                    aimZ: 0,
                    colliderIndex: 0,
                });

        expect(objects.filter((prop) => readTrait(prop, StruckTrait))).toEqual(
            [],
        );
    });
}

it("marks the village's forest floor as dirt and parts the blades over it", async ({
    scene,
}) => {
    const { farm, file, start } = await openArmed(
        scene,
        FarmMap.Village,
        FarmMap.Farm,
    );
    const { world } = farm;
    const floor = findGrass(world, file, start, (at, name, x, z) => {
        const ground = readGround(at, name, x, z);
        return ground?.material === SurfaceMaterial.Dirt && ground.isOvergrown;
    });
    markGround(requireAuthority(world), world, {
        ...floor,
        kind: HitKind.Thrust,
        alongX: 0,
        alongZ: 1,
    });
    stepSeconds(farm, 0.1);

    const [gouge] = readMarks(world);
    expect(gouge).toMatchObject({
        picture: MarkPicture.Gouge,
        material: SurfaceMaterial.Dirt,
    });
    expect(gouge.clearRadius).toBeGreaterThan(0);
    expect(gouge.grass).not.toBe(GrassAnswer.None);
});

/** The marks within `metres` of (x, z). */
const readMarksNear = (
    marks: readonly Mark[],
    [x, , z]: Position,
    metres: number,
) => marks.filter((mark) => Math.hypot(mark.x - x, mark.z - z) <= metres);

it("leaves a ripe village plot's crop to a swing that reaches it", async ({
    scene,
}) => {
    const yard = await openArmed(scene, FarmMap.Village, FarmMap.Farm);
    const plot =
        findAt(yard.farm, PlotTrait, villagePlotPosition) ??
        expect.unreachable("no village plot");
    setTrait(requireAuthority(yard.world), plot, PlotTrait, {
        state: "ripe",
        waitStartAtSeconds: null,
    });
    stepSeconds(yard.farm, 0.1);
    const [x, , z] = villagePlotPosition;
    const before = readTrait(plot, PlotTrait);

    const marks = yard.swingAt({ x, z: z - 0.8 });
    expect(readMarksNear(marks, villagePlotPosition, 2)).not.toEqual([]);
    expect(readTrait(plot, PlotTrait)).toEqual(before);
});

//  The village grows none: its plot's crop is the test above.
for (const [map, from] of grassMaps.filter(([map]) => map !== FarmMap.Village))
    it(`leaves every gatherable on the ${map} as it was to swings that reach them`, async ({
        scene,
    }) => {
        const yard = await openArmed(scene, map, from);
        const gatherables = [...yard.world.query(GatherableTrait)];
        expect(gatherables.length).toBeGreaterThan(0);
        const before = gatherables.map((entity) =>
            readTrait(entity, GatherableTrait),
        );
        //  ponytail: the first three, each swing two seconds of steps; every
        //  one where a map's gatherables differ in kind.
        for (const gatherable of gatherables.slice(0, 3)) {
            const { x, y, z } = readPosition(gatherable);
            const marks = yard.swingAt({ x, z: z + 0.9 }, { x: 0, z: -1 });
            expect(readMarksNear(marks, [x, y, z], 0.8)).not.toEqual([]);
        }

        expect(
            gatherables.map((entity) => readTrait(entity, GatherableTrait)),
        ).toEqual(before);
    });
