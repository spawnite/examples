import { roundTiers, WeaponId, type RoundKind } from "./arms";
import { readReferenceGun } from "./ladderGuns";

//  Each weapon's sustained damage a second with its reloads, before misses,
//  every hit on the body at 1x with the plain round (K-1). The guns' are
//  measured: `pnpm --dir games/last-light bench --case fire` on
//  2026-11-12, `scripts/bench/fire.ts`. Two hands: the slow reloads on the
//  empty gun's trigger after the last cycle, a new player's, and the quick
//  on the press as it empties, the most a gun gives. A fight that must be
//  winnable, such as the Pine's, reads the slow; a cap that must hold, the
//  helper's, reads the quick on both sides.

/** One weapon's sustained fire, damage a second, on each hand. */
export interface SustainedFire {
    slow: number;
    quick: number;
}

/** Each weapon's sustained fire. */
export const sustainedFire: Readonly<Record<WeaponId, SustainedFire>> = {
    [WeaponId.Revolver]: { slow: 8.3, quick: 9.3 },
    [WeaponId.DoubleActionRevolver]: { slow: 24.9, quick: 27.0 },
    [WeaponId.BlackwoodRevolver]: { slow: 82.7, quick: 92.5 },
    [WeaponId.HeartwoodRevolver]: { slow: 206.7, quick: 231.2 },
    //  Measured again on 2026-12-04 by the same command, at three and four
    //  rounds on a bolt.
    [WeaponId.SingleShotRifle]: { slow: 52.0, quick: 66.3 },
    [WeaponId.RifledSingleShot]: { slow: 62.2, quick: 75.2 },
    [WeaponId.Rifle]: { slow: 171.0, quick: 200.3 },
    //  Measured again on 2026-11-27 by the same command, at its 1.3 s bolt.
    [WeaponId.HeartwoodRifle]: { slow: 268.2, quick: 307.4 },
};

/** The strongest fire in the table, which a weapon missing from it is
 *  held as, so a missing row deals less, never full damage. */
const strongestFire = Math.max(
    ...Object.values(sustainedFire).map(({ quick }) => quick),
);

/** What a helper's hit with `weapon` and a round of `kind` deals at a
 *  night of `level`, as a share of what it would deal a defender of the
 *  host's group: the night's reference gun's quick fire over the weapon's
 *  quick fire times the round's multiplier, never above 1 (N2-25). */
export function readHelperScale(
    weapon: string | undefined,
    level: number,
    kind: RoundKind,
): number {
    const reference = sustainedFire[readReferenceGun(level)].quick;
    const fire =
        weapon !== undefined && weapon in sustainedFire
            ? sustainedFire[weapon as WeaponId].quick
            : strongestFire;
    return Math.min(
        1,
        reference / (fire * roundTiers[kind].creatureMultiplier),
    );
}
