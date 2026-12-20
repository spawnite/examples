import { ladder, readLadderLevel, requireOpenLevel } from "../lantern/ladder";
import { BenchItem } from "../lantern/benchItem";
import { WeaponId } from "./arms";

//  The guns a home's level has opened, each read from the bench row the
//  ladder opens it with, so a level moved in the ladder moves the gun.

/** The revolver's refits in order, after the start kit's revolver. */
const revolverSteps = [
    [BenchItem.DoubleAction, WeaponId.DoubleActionRevolver],
    [BenchItem.BlackwoodRevolver, WeaponId.BlackwoodRevolver],
    [BenchItem.HeartwoodRevolver, WeaponId.HeartwoodRevolver],
] as const;

/** The long gun and its refits in order. */
const rifleSteps = [
    [BenchItem.SingleShotRifle, WeaponId.SingleShotRifle],
    [BenchItem.RifledSingleShot, WeaponId.RifledSingleShot],
    [BenchItem.MagazineRefit, WeaponId.Rifle],
    [BenchItem.HeartwoodRifle, WeaponId.HeartwoodRifle],
] as const;

/** A long gun the ladder opens. */
export type LadderRifle = (typeof rifleSteps)[number][1];

/** The best revolver and long gun the ladder has opened at `level`, the
 *  long gun null before the first. */
export function readLadderGuns(level: number): {
    revolver: WeaponId;
    rifle: LadderRifle | null;
} {
    let revolver: WeaponId = WeaponId.Revolver;
    let rifle: LadderRifle | null = null;
    for (const [item, gun] of revolverSteps)
        if (requireOpenLevel(item) <= level) revolver = gun;
    for (const [item, gun] of rifleSteps)
        if (requireOpenLevel(item) <= level) rifle = gun;
    return { revolver, rifle };
}

/** Each level's reference gun, read once: a helper's every hit reads it. */
const referenceGuns = ladder.map(
    ({ level }) => readLadderGuns(level - 1).rifle ?? WeaponId.Revolver,
);

/** The gun a night of `level` is sized for, the night that raises a
 *  home to `level`: the long gun the ladder opened a level before it, or
 *  the start revolver before the first. A level past either end reads
 *  that end's. */
export function readReferenceGun(
    level: number,
): LadderRifle | WeaponId.Revolver {
    return referenceGuns[readLadderLevel(level).level - 1];
}
