// @vitest-environment node
import {
    createGroundSurface,
    GroundTrait,
    isRaised,
    ItemInHandTrait,
    readTickRate,
    requireAuthority,
    sendPlayerInput,
    spawnCharacter,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { addPlayer, it } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { game } from "../../src/game";
import { dressGunPictures } from "../../src/items/gunPictures";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { GunFinish } from "../../src/weapons/gunFinish";
import { selectGun } from "./inHand";

it("raises and lowers both guns on the aim input regardless of their picture's finish", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    world.spawn(GroundTrait({ surface: createGroundSurface() }));
    const player = addPlayer(world, { name: "Ada" });
    const authority = requireAuthority(world);
    const character = spawnCharacter(authority, player);
    step();
    const guns = [WeaponId.HeartwoodRifle, WeaponId.Revolver];
    for (const gun of guns)
        if (!countItem(character, gun))
            addItem(authority, character, { item: gun, count: 1 });
    step();
    const aimTicks = Math.ceil(0.8 * readTickRate(world));
    const aimBoth = (finish: GunFinish) => {
        for (const gun of guns) {
            selectGun(world, { player, character }, gun);
            step(aimTicks);
            expect(character.get(ItemInHandTrait)?.right).toBe(gun);
            expect(isRaised(character)).toBe(false);
            sendPlayerInput(character, arms.inputs.aiming, true);
            step(aimTicks);
            expect.soft(isRaised(character), `${gun} in ${finish}`).toBe(true);
            sendPlayerInput(character, arms.inputs.aiming, false);
            step(aimTicks);
            expect(isRaised(character)).toBe(false);
        }
    };

    aimBoth(GunFinish.Plain);
    for (const finish of [GunFinish.EmberLine, GunFinish.Bone]) {
        const undress = dressGunPictures(finish);
        try {
            aimBoth(finish);
        } finally {
            undress();
        }
        aimBoth(GunFinish.Plain);
    }
});
