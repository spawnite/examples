import { expect } from "vitest";
import {
    dealDamage,
    DownedTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { DodgeShowingTrait, ShowingAct } from "../../src/farm/dodgeShowing";
import { GuideMoment, MomentsTrait } from "../../src/farm/momentState";
import { isPlayerBusy } from "../../src/farm/lostPlayer";
import { it } from "./farmyard";
import { openGladeAtDummy, swingAtDummy, type Yard } from "./dummyYard";

/** Metres left that stand clear of any goal's reach. */
const afar = 12;

const isBusy = ({ farm, character }: Yard, metresLeft = afar) =>
    isPlayerBusy(farm.world, character, metresLeft);

it("finds the player free on the way, and busy at the goal, a swing, a thought and the dog's showing", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { farm, character } = yard;
    const authority = requireAuthority(farm.world);
    teleport(authority, character, {
        position: { x: -1, y: 1.5, z: 8 },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.5);
    expect(isBusy(yard)).toBe(false);
    expect(isBusy(yard, 6)).toBe(true);

    swingAtDummy(yard, 0.05);
    expect(isBusy(yard)).toBe(true);
    stepSeconds(farm, 2);
    expect(isBusy(yard)).toBe(false);

    setTrait(authority, farm.world, DodgeShowingTrait, {
        act: ShowingAct.Watch,
    });
    expect(isBusy(yard)).toBe(true);
    setTrait(authority, farm.world, DodgeShowingTrait, {
        act: ShowingAct.None,
    });

    setTrait(authority, farm.world, MomentsTrait, {
        due: [GuideMoment.ThoughtDodgeDummy],
        done: [],
    });
    expect(isBusy(yard)).toBe(true);
});

it("finds a fallen player busy, so no wind blows while they lie in their grave, and free again once they stand", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { farm, character } = yard;
    const authority = requireAuthority(farm.world);
    teleport(authority, character, {
        position: { x: -1, y: 1.5, z: 8 },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.5);
    expect(isBusy(yard)).toBe(false);

    dealDamage(authority, character, { amount: 999 });
    stepSeconds(farm, 0.1);
    expect(character.has(DownedTrait)).toBe(true);
    expect(isBusy(yard)).toBe(true);

    stepSeconds(farm, 6);
    expect(character.has(DownedTrait)).toBe(false);
    teleport(authority, character, {
        position: { x: -1, y: 1.5, z: 8 },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.5);
    expect(isBusy(yard)).toBe(false);
});
