// @vitest-environment node
import { expect } from "vitest";
import {
    ColliderTrait,
    findCharacter,
    MapObjectTrait,
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import gladeMap from "../../src/maps/glade.json";
import { gladeDecor } from "../../src/maps/gladeDecor";
import { StruckTrait } from "../../src/kits/diorama-village/struck";
import {
    GrassAnswer,
    HitKind,
    isCleared,
    isParting,
    markGround,
    readCutClearings,
    readMarks,
    strikeProp,
    worldDamageTuning,
} from "../../src/combat/worldDamage";
import { MarkPicture } from "../../src/combat/damage/markCards";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { Glade } from "../../src/scenes/Glade";
import { click } from "../combat/click";
import { it, loadFarmWorld, readPosition } from "./farmyard";
import { runInAct } from "../runInAct";

/** The glade with the sword made, so the click swings it. */
async function openArmedGlade(scene: Scene) {
    const { world } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    const player = runInAct(() => addPlayer(world, { name: "Ada" }));
    stepSeconds(glade, 0.5);
    const character =
        findCharacter(world, player) ?? expect.unreachable("no character");
    /** The marks one swing south from (x, z) leaves. */
    const cutAt = (x: number, z: number) => {
        teleport(authority, character, {
            position: { x, y: 1.2, z },
            keepVelocity: false,
        });
        stepSeconds(glade, 0.2);
        const held = new Set(readMarks(world).map(({ id }) => id));
        click(glade, { x: 0, z: 1 });
        //  Past the combo's window, so each click opens on the diagonal.
        stepSeconds(glade, 2);
        return readMarks(world)
            .filter(({ id }) => !held.has(id))
            .map(({ picture, clearRadius }) => ({ picture, clearRadius }));
    };
    return { glade, cutAt };
}

it("cuts the glade's grass out to its dark edge, and marks its path", async ({
    scene,
}) => {
    const { cutAt } = await openArmedGlade(scene);
    const { cutRadius } = worldDamageTuning;

    expect(cutAt(-4.5, -3.5), "grass").toEqual([
        { picture: MarkPicture.GrassGash, clearRadius: cutRadius },
    ]);
    expect(cutAt(-9.5, 0.5), "dark edge").toEqual([
        { picture: MarkPicture.GrassGash, clearRadius: cutRadius },
    ]);
    //  The path grows no blades to part.
    expect(cutAt(-1, 1.5), "path").toEqual([
        { picture: MarkPicture.Streak, clearRadius: 0 },
    ]);
});

it("parts the blades over the forest floor a thrust reaches past the west edge, marks the dirt under them, and keeps them parted once a crowd of cuts is one worn patch", async ({
    scene,
}) => {
    const { glade } = await openArmedGlade(scene);
    const { world } = glade;
    const strike = (kind: HitKind) => {
        const held = new Set(readMarks(world).map(({ id }) => id));
        markGround(requireAuthority(world), world, {
            x: -16.5,
            z: -8.5,
            kind,
            alongX: -1,
            alongZ: 0,
        });
        stepSeconds(glade, 0.1);
        return readMarks(world).filter(({ id }) => !held.has(id));
    };

    const [gouge] = strike(HitKind.Thrust);
    expect(gouge.picture).toBe(MarkPicture.Gouge);
    expect(gouge.clearRadius).toBeGreaterThan(0);
    expect(gouge.grass).not.toBe(GrassAnswer.None);
    const crowd = Array.from({ length: worldDamageTuning.crowdWorn }, () =>
        strike(HitKind.Chop),
    ).flat();
    expect(crowd).toContainEqual(
        expect.objectContaining({
            picture: MarkPicture.Churned,
            grass: GrassAnswer.Cut,
            clearRadius: worldDamageTuning.wornSize / 2,
        }),
    );
});

it("takes the hand-planted flowers a swing passes through, and leaves the rest", async ({
    scene,
}) => {
    const { glade, cutAt } = await openArmedGlade(scene);
    const flowers = [...gladeDecor.bluebells, ...gladeDecor.daisies];
    const countCut = () => {
        const clearings = readMarks(glade.world)
            .filter(isParting)
            .flatMap(readCutClearings);
        return flowers.filter(([x, z]) =>
            isCleared(clearings, { x, z, footprint: 0 }),
        ).length;
    };
    expect(countCut()).toBe(0);
    //  Into the daisies, from the north.
    cutAt(2, 0.3);
    expect(countCut()).toBeGreaterThan(0);
    expect(countCut()).toBeLessThan(flowers.length);
});

it("clears a thing whose footprint a cut's rim reaches, and none past it", () => {
    const clearings = [{ key: "cut", x: 0, z: 0, radius: 0.3 }];
    const isClearedAt = (x: number) =>
        isCleared(clearings, { x, z: 0, footprint: 0.25 });
    expect(isClearedAt(0.54)).toBe(true);
    expect(isClearedAt(0.56)).toBe(false);
});

it("leaves the glade's trees, rocks, bench and sign whole under the heaviest blows, and breaks its crates", async ({
    scene,
}) => {
    const { glade } = await openArmedGlade(scene);
    const authority = requireAuthority(glade.world);
    for (const name of [
        "wood-1",
        "rock-path",
        "rock-clearing",
        "workbench",
        "road-sign",
        "workbench-crates",
    ] as const) {
        const [x, z] = gladeMap.props[name].position;
        const prop =
            [...glade.world.query(MapObjectTrait)].find((entity) => {
                const at = readPosition(entity);
                return Math.abs(at.x - x) < 0.01 && Math.abs(at.z - z) < 0.01;
            }) ?? expect.unreachable(`no map object ${name}`);
        for (let blow = 0; blow < 8; blow += 1)
            strikeProp(authority, glade.world, prop, {
                kind: HitKind.HeavyCut,
                aimX: 1,
                aimZ: 0,
                colliderIndex: 0,
            });
        const isCrate = name === "workbench-crates";

        expect(readTrait(prop, StruckTrait)?.isBroken ?? false, name).toBe(
            isCrate,
        );
        expect(
            (readTrait(prop, ColliderTrait)?.colliders ?? []).some(
                (collider) => !collider.trigger,
            ),
            name,
        ).toBe(!isCrate);
    }
});
