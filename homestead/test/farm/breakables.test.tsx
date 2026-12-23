// @vitest-environment node
import { expect } from "vitest";
import {
    ColliderTrait,
    MapObjectTrait,
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import farmMap from "../../src/maps/homestead.json";
import { StruckTrait } from "../../src/kits/diorama-village/struck";
import { HitKind, readMarks, strikeProp } from "../../src/combat/worldDamage";
import { MarkPicture } from "../../src/combat/damage/markCards";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { Farm } from "../../src/scenes/Farm";
import { click } from "../combat/click";
import { it, loadFarmWorld, openFarm, readPosition } from "./farmyard";

type PlacedName = keyof typeof farmMap.props;

/** The map object the farm's map file places under `name`. */
function findPlaced(
    world: Parameters<typeof requireAuthority>[0],
    name: PlacedName,
) {
    const [x, z] = farmMap.props[name].position;
    return (
        [...world.query(MapObjectTrait)].find((entity) => {
            const at = readPosition(entity);
            return Math.abs(at.x - x) < 0.01 && Math.abs(at.z - z) < 0.01;
        }) ?? expect.unreachable(`no map object ${name}`)
    );
}

const readColliders = (entity: Entity) =>
    readTrait(entity, ColliderTrait)?.colliders ?? [];

/** The farm with the sword made, so the click swings it. */
async function openArmedFarm(scene: Parameters<typeof openFarm>[0]) {
    const { world } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, SwordCraftedTrait, { crafts: 1 });
    return openFarm(scene, Farm, { world });
}

it("breaks the lane's crates and barrel at the sword's swing and lets the player through where they stood", async ({
    scene,
}) => {
    const { farm, character } = await openArmedFarm(scene);
    for (const name of [
        "lane-crates",
        "lane-barrel",
        "meadow-crates",
    ] as const) {
        const prop = findPlaced(farm.world, name);
        const at = readPosition(prop);
        teleport(requireAuthority(farm.world), character, {
            position: { x: at.x - 1.3, y: at.y + 0.1, z: at.z },
            keepVelocity: false,
        });
        stepSeconds(farm, 0.2);
        for (let swing = 0; swing < 4; swing += 1) {
            if (readTrait(prop, StruckTrait)?.isBroken) break;
            click(farm, { x: 1, z: 0 });
            stepSeconds(farm, 0.6);
        }

        expect(readTrait(prop, StruckTrait)?.isBroken, name).toBe(true);
        expect(
            readColliders(prop).every((collider) => collider.trigger),
            name,
        ).toBe(true);
    }
}, 120_000);

it("cuts the grass and the path the sword sweeps, with no prop in its reach", async ({
    scene,
}) => {
    const { farm } = await openArmedFarm(scene);
    const readCut = (aim: { x: number; z: number }) => {
        const held = new Set(readMarks(farm.world).map(({ id }) => id));
        click(farm, aim);
        //  Past the combo's window, so each click opens on the diagonal.
        stepSeconds(farm, 2);
        return readMarks(farm.world)
            .filter(({ id }) => !held.has(id))
            .map(({ picture, normalY }) => ({ picture, normalY }));
    };
    stepSeconds(farm, 0.5);

    //  Where the player starts, the yard's path to the west and grass to
    //  the east.
    expect(readCut({ x: 1, z: 0 })).toEqual([
        { picture: MarkPicture.GrassGash, normalY: 1 },
    ]);
    expect(readCut({ x: -1, z: 0 })).toEqual([
        { picture: MarkPicture.Streak, normalY: 1 },
    ]);
});

it("leaves the farm's trees, rocks, stall and haystacks whole under the heaviest blows", async ({
    scene,
}) => {
    const { farm } = await openArmedFarm(scene);
    const authority = requireAuthority(farm.world);
    for (const name of [
        "oak-woods",
        "rock-stony",
        "stall",
        "meadow-hay",
        "farmhouse",
    ] as const) {
        const prop = findPlaced(farm.world, name);
        for (let blow = 0; blow < 8; blow += 1)
            strikeProp(authority, farm.world, prop, {
                kind: HitKind.HeavyCut,
                aimX: 1,
                aimZ: 0,
                colliderIndex: 0,
            });

        expect(readTrait(prop, StruckTrait)?.isBroken ?? false, name).toBe(
            false,
        );
        expect(
            readColliders(prop).some((collider) => !collider.trigger),
            name,
        ).toBe(true);
    }
});
