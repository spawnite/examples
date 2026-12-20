import { WeaponId } from "./arms";

//  What each tier of the long gun shows on the one rifle, which the held
//  view and the bench's pictures read.

/** The parts a long gun's tier shows on the one rifle, and how bright its
 *  resin seam burns, as a share of the lit resin's glow. */
export interface RifleFit {
    /** The charger bridge over the action, at every tier, since each loads
     *  its stripper clip through it. */
    chargerBridge: boolean;
    /** The loading kit's cartridge cuff on the stock, from the first
     *  refit. */
    loadingKit: boolean;
    /** The rifled barrel's second brass band on the pipe, from the first
     *  refit. */
    secondBand: boolean;
    /** The magazine's box and floor plate under the action, from the
     *  magazine refit. */
    magazine: boolean;
    /** The scope's short brass tube and resin lens, at the heavy refit. */
    scope: boolean;
    /** The braced stock's steel brace, at the heavy refit. */
    brace: boolean;
    /** The heavy shrouded barrel with its lit inlays in place of the pipe
     *  and its bands, at the heavy refit. */
    heavyBarrel: boolean;
    seam: number;
}

/** The long gun's fits, in upgrade order. Each
 *  tier looks different and nicer, its parts added, and the barrel
 *  swapped at the top. */
export const rifleFits = {
    [WeaponId.SingleShotRifle]: {
        chargerBridge: true,
        loadingKit: false,
        secondBand: false,
        magazine: false,
        scope: false,
        brace: false,
        heavyBarrel: false,
        seam: 0.3,
    },
    [WeaponId.RifledSingleShot]: {
        chargerBridge: true,
        loadingKit: true,
        secondBand: true,
        magazine: false,
        scope: false,
        brace: false,
        heavyBarrel: false,
        seam: 0.3,
    },
    [WeaponId.Rifle]: {
        chargerBridge: true,
        loadingKit: true,
        secondBand: true,
        magazine: true,
        scope: false,
        brace: false,
        heavyBarrel: false,
        seam: 0.65,
    },
    [WeaponId.HeartwoodRifle]: {
        chargerBridge: true,
        loadingKit: true,
        secondBand: false,
        magazine: true,
        scope: true,
        brace: true,
        heavyBarrel: true,
        seam: 1,
    },
} as const satisfies Partial<Record<WeaponId, RifleFit>>;

/** A long gun: a weapon `rifleFits` dresses. */
export type LongGun = keyof typeof rifleFits;

/** Whether `gun` is a long gun, one of the rifle's tiers. */
export function isLongGun(gun: WeaponId | null): gun is LongGun {
    return gun !== null && gun in rifleFits;
}

/** The parts a refit adds, each drawn from its own model file. */
export const rifleParts = [
    "chargerBridge",
    "loadingKit",
    "secondBand",
    "magazine",
    "scope",
    "brace",
    "heavyBarrel",
] as const satisfies readonly (keyof RifleFit)[];

/** The refit parts `gun`'s tier draws, in `rifleParts`' order: what the
 *  held rifle draws and the pass-through measure reads. */
export const readFittedParts = (gun: LongGun) =>
    rifleParts.filter((part) => rifleFits[gun][part]);
