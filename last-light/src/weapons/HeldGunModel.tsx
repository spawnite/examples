import { readFamily, type WeaponId } from "./arms";
import { GunFamily } from "./gunFamily";
import { GunFinish } from "./gunFinish";
import type { GunParts } from "./heldParts";
import { HeldRevolver } from "./HeldRevolver";
import { HeldRifle } from "./HeldRifle";
import { isLongGun } from "./rifleFits";

/** The gun model in a keeper's hand. Every part leaves `instanced` out,
 *  so the engine's held default draws another player's copy in the page's
 *  instanced draws, as the lantern, the rucksack and the axe do: one draw a
 *  mesh for every other player's copy together, at every distance, its
 *  moving parts placed where their groups stand as each render walks them.
 *  The player's own copy draws as that default says for the local player.
 *  `finish` is the look its keeper's guns wear. */
export function HeldGunModel({
    gun,
    parts,
    finish = GunFinish.Plain,
}: {
    gun: WeaponId;
    parts: GunParts;
    finish?: GunFinish;
}) {
    return (
        <>
            {readFamily(gun) === GunFamily.Revolver && (
                <HeldRevolver gun={gun} parts={parts} finish={finish} />
            )}
            {isLongGun(gun) && (
                <HeldRifle parts={parts} gun={gun} finish={finish} />
            )}
        </>
    );
}
