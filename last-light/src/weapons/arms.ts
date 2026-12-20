import { MathUtils } from "three";
import {
    defineSpeedModifier,
    findItemHold,
    WeaponKind,
} from "@spawnite/engine/core";
import type { AimFramingOptions, WeaponSettings } from "@spawnite/engine";
import { defineItem } from "@spawnite/engine/inventory";
import { replacedItems, retiredItems } from "../gathering/kinds";
import { readItemIcon } from "../items/icons";
import { keeperSpeeds } from "../movement/speeds";
import {
    requireRecoilSettings,
    requireSpreadSettings,
} from "@spawnite/engine/weapons";
import type {
    RecoilSettings,
    SpreadMovementScales,
    SpreadSettings,
} from "@spawnite/engine";
import { interestRadius } from "../room";
import { GunFamily } from "./gunFamily";
import { readGunHold } from "./keeperHolds";

//  The weapons as data: the start kit's single-action revolver, its
//  double-action, blackwood and heartwood refits, and the long gun and its
//  three refits, each a weapon the room judges and the numbers the page's
//  hand reads. They share one
//  trigger, one aim, one core, one roster rule and one hand; only these
//  numbers set them apart. Every value is the design page's starting value
//  for the play check to tune (`## The weapons and the bench` and `## The
//  balance of the guns and the night`); a value the page leaves
//  open is marked an estimate.

/** A weapon, by the name the room registers it under and its bag item
 *  carries. A refit is a weapon of its own, since the room registers a
 *  weapon's damage and rate once, as Arc Raiders' workbench makes each
 *  tier its own item. */
export enum WeaponId {
    /** The start kit's single action, its hammer cocked for each shot. */
    Revolver = "revolver",
    /** The revolver's first refit: the trigger cocks and drops the
     *  hammer. */
    DoubleActionRevolver = "double-action-revolver",
    /** The revolver's second refit: 50 a hit, and a speedloader's 1.2 s
     *  reload. */
    BlackwoodRevolver = "blackwood-revolver",
    /** The revolver's third refit: 125 a hit, and its recoil back in
     *  0.2 s. */
    HeartwoodRevolver = "heartwood-revolver",
    /** The long gun at level 3: one round at a time, by hand. */
    SingleShotRifle = "single-shot-rifle",
    /** Its first refit, the loading kit and the rifled barrel. */
    RifledSingleShot = "rifled-single-shot",
    /** Its second refit, the magazine's blackwood bolt rifle: five rounds
     *  by a stripper clip and a bolt between shots. */
    Rifle = "blackwood-rifle",
    /** Its third refit, the heavy one: six heavier rounds, the scope and
     *  the braced stock. */
    HeartwoodRifle = "heartwood-rifle",
}

/** Every weapon, in the order the keys list them. */
export const weaponIds: readonly WeaponId[] = [
    WeaponId.Revolver,
    WeaponId.DoubleActionRevolver,
    WeaponId.BlackwoodRevolver,
    WeaponId.HeartwoodRevolver,
    WeaponId.SingleShotRifle,
    WeaponId.RifledSingleShot,
    WeaponId.Rifle,
    WeaponId.HeartwoodRifle,
];

export { GunFamily };

/** Every family, in the order the keys list them. */
export const gunFamilies: readonly GunFamily[] = Object.values(GunFamily);

/** How a gun takes its rounds back. */
export enum LoadKind {
    /** A round at a time, a fire press closing it on what is in. */
    ByHand = "by-hand",
    /** A stripper clip of the whole magazine when empty, a round at a time
     *  to top up. */
    Clip = "clip",
    /** A speedloader of the whole cylinder at once, empty or not: the live
     *  rounds are thrown out with the spent cases, as Hunt's Swift
     *  Scottfield loads. */
    Speedloader = "speedloader",
}

/** A kind of round a gun's magazine holds, one kind at a time: the free
 *  round, which never runs out, and the two crafted tiers. */
export enum RoundKind {
    /** The free round: every gun's base round, at the gun's own damage. */
    Plain = "plain",
    /** The second tier, from a charcoal and a sulfur. */
    Charcoal = "charcoal",
    /** The third tier, from a heart-charcoal and a sulfur. */
    HeartCharcoal = "heart-charcoal",
}

/** Every round kind, in the order a held reload steps them. */
export const roundKinds: readonly RoundKind[] = Object.values(RoundKind);

/** What a round kind deals: its name on the HUD, and the times its hit
 *  deals the gun's damage against a creature and against a player. */
export interface RoundTier {
    displayName: string;
    creatureMultiplier: number;
    playerMultiplier: number;
}

/** Each kind's tier: 1.5 and 2 times against creatures, 1.1 and 1.2
 *  against players (N7-02 to N7-04). Estimates the bench and the sitting
 *  read. */
export const roundTiers: Readonly<Record<RoundKind, RoundTier>> = {
    [RoundKind.Plain]: {
        displayName: "Plain",
        creatureMultiplier: 1,
        playerMultiplier: 1,
    },
    [RoundKind.Charcoal]: {
        displayName: "Charcoal",
        creatureMultiplier: 1.5,
        playerMultiplier: 1.1,
    },
    [RoundKind.HeartCharcoal]: {
        displayName: "Heart-charcoal",
        creatureMultiplier: 2,
        playerMultiplier: 1.2,
    },
};

/** The most of a full-health player's health one hit between players
 *  takes, whatever the round, the gun and the zone (N7-05). */
export const playerHitCap = 0.9;

/** What every weapon's rounds share: how many it holds and the seconds a
 *  round takes to load. */
interface RoundsBase {
    magazine: number;
    roundSeconds: number;
}

/** A weapon loaded a round at a time. */
export interface HandRounds extends RoundsBase {
    load: LoadKind.ByHand;
}

/** A gun loaded by a stripper clip when empty: the seconds the whole clip
 *  takes. */
export interface ClipRounds extends RoundsBase {
    load: LoadKind.Clip;
    clipSeconds: number;
}

/** A gun loaded by a speedloader: the seconds the whole cylinder takes,
 *  however many rounds it held. */
export interface SpeedloaderRounds extends RoundsBase {
    load: LoadKind.Speedloader;
    loaderSeconds: number;
}

/** One weapon's rounds, by how it loads. */
export type GunRounds = HandRounds | ClipRounds | SpeedloaderRounds;

/** A single action's hammer, which the thumb draws back after each shot:
 *  seconds after the shot it starts, and seconds the stroke takes. */
export interface HammerCock {
    startSeconds: number;
    strokeSeconds: number;
}

/** One gun: the weapon the room judges, the wait between two shots, its
 *  spread, recoil, rounds and aim. */
export interface Gun {
    displayName: string;
    family: GunFamily;
    weapon: WeaponSettings;
    /** Seconds after a shot before the next fires: the hammer's cock, the
     *  double action's pull, the rifle's bolt. A shot inside it does
     *  nothing. */
    cycleSeconds: number;
    /** A single action's hammer, cocked inside the cycle; none where the
     *  trigger cocks it. */
    cock?: HammerCock;
    spread: SpreadSettings;
    recoil: RecoilSettings;
    rounds: GunRounds;
    /** Seconds the eye takes to come to the shoulder. */
    aimBlendSeconds: number;
    /** The shoulder aim's own lens in degrees across 16:9, a scope's; the
     *  aim lens's where left out. */
    aimLensDegrees?: number;
    /** Whether it takes two hands. */
    isTwoHanded: boolean;
}

/** One shoulder aim's eye: metres back, up and right of the aim point. */
export type ShoulderFraming = Required<
    Pick<AimFramingOptions, "distance" | "pivotRise" | "shoulderOffset">
>;

/** The shoulder aim's eye, close behind and above the shoulder, fitted to
 *  Arc Raiders' aimed Anvil held in both hands: at a level aim his head
 *  stands near 0.21 of the width, his hands near 0.41 and 0.35 across at
 *  0.65 down, and the muzzle 0.03 under the crosshair's line, where the
 *  Anvil's frames put them. Set at the 72 degree lens it
 *  was fitted at, the eye stood back by the aim lens's zoom. */
const closeFraming = { distance: 0.95, pivotRise: 0.2, shoulderOffset: 0.4 };

/** The aim's own lens, in degrees across 16:9: what Arc Raiders' aimed
 *  Anvil shows if its 70 degree lens is vertical, as players report. Its
 *  frames magnify the far scene 2.04x from a lens about 102 across, and
 *  The Division 2's pistol 1.29x, as read from their frames. Kept as an
 *  angle, so a change to the hip lens leaves the aim's alone; the
 *  player's own Field of view still scales it, as Arc Raiders' slider
 *  scales its aim. */
export const aimLensDegrees = 62;

/** The zoom over a hip lens of `hipDegrees` across that shows
 *  `lensDegrees`, or 1 where the hip's is already as narrow: worked out at
 *  each write of the aim, so the aimed frame keeps its angle whatever the
 *  hip lens is. */
export function readLensZoom(lensDegrees: number, hipDegrees: number) {
    return Math.max(
        1,
        Math.tan(MathUtils.degToRad(hipDegrees) / 2) /
            Math.tan(MathUtils.degToRad(lensDegrees) / 2),
    );
}

/** The hip lens the close framing was fitted at, 72 across: the eye
 *  stands back by the aim lens's zoom over it. */
const fittedHipDegrees = 72;

/** Seconds the eye takes in to the aim's lens and back out, eased out:
 *  Arc Raiders' Anvil settles in about 0.33 s, fast at first with a soft
 *  stop, and The Division 2's pistol leaves its aim in 0.3 s. */
export const aimLensSeconds = 0.3;

/** The shoulder aim every gun takes: the close framing with the eye stood
 *  back by the aim lens's zoom, so his head and the gun keep the close
 *  framing's places and only the far scene magnifies. */
export const shoulderFraming: ShoulderFraming = {
    ...closeFraming,
    distance:
        closeFraming.distance * readLensZoom(aimLensDegrees, fittedHipDegrees),
};

/** Seconds the eye takes back from the shoulder to the hip. */
export const aimReleaseSeconds = aimLensSeconds;

/** The scope's own lens on the long gun's aim, in degrees across 16:9:
 *  the design's resin sight, 72 narrowed 1.5x, a step past the aim's. */
export const scopeLensDegrees = 52;

/** The share of the jog left while aiming, as a speed modifier's `more`:
 *  the aimed walk of `movement/speeds.ts` over the jog, 0.47 of it. */
export const aimSlowMore = keeperSpeeds.aimedWalk / keeperSpeeds.jog - 1;

/** The key the aim's slow runs under. */
export const aimSlow = defineSpeedModifier("gunAim");

/** The spread's multipliers for how the shooter moves, multiplied
 *  together, every gun's alike. */
const spreadMovement: SpreadMovementScales = {
    walkingScale: 1.5,
    inAirScale: 2.5,
    crouchedScale: 0.7,
};

/** The revolvers' own: a walk opens the cone 1.1 times, as the Anvil's
 *  ring goes from 70 px at rest to 70 to 78 walking (12:23:30, 01:56:40
 *  of its gameplay video). Provisional
 *  for the play check; every other gun keeps 1.5. */
const revolverMovement: SpreadMovementScales = {
    ...spreadMovement,
    walkingScale: 1.1,
};

/** The most shake a run of shots stacks to. */
const shakeCap = 0.35;

/** Radians in `degrees`: the design's table gives its angles in degrees. */
const degrees = MathUtils.degToRad;

/** How a gun's bloom recovers: the hold after a shot, then the rate. */
type BloomRecovery = Pick<
    NonNullable<SpreadSettings["bloom"]>,
    "recoveryDelaySeconds" | "recoveryRadiansPerSecond"
>;

/** The top-break family's bloom recovery: one shot's 0.85 degrees gone
 *  by 0.31 s, inside 85% of the refits' 0.4 s cycle, so a run of fast
 *  shots never stacks the spread (test/weapons/gunSettle.test.tsx). */
const revolverBloomRecovery: BloomRecovery = {
    recoveryRadiansPerSecond: degrees(4),
    recoveryDelaySeconds: 0.1,
};

/** A revolver of the top-break family: what sets one refit apart, its
 *  name, damage and cycle, the hammer a single action cocks, a
 *  speedloader's seconds where it loads by one, and its recoil's return
 *  and its bloom's recovery where they differ from the family's. */
type RevolverOptions = Pick<Gun, "displayName" | "cycleSeconds" | "cock"> &
    Pick<WeaponSettings, "damage"> & {
        loaderSeconds?: number;
        returnSeconds?: number;
        bloomRecovery?: BloomRecovery;
    };

/** The six rounds every top-break holds, and the 0.4 s a round the hand
 *  loads, which times the reload clip. */
const revolverRounds = { magazine: 6, roundSeconds: 0.4 };

/** A top-break revolver: everything but its options is the family's, its
 *  spread, its recoil, its six rounds and its aim. */
function createRevolver({
    displayName,
    damage,
    cycleSeconds,
    cock,
    loaderSeconds,
    returnSeconds = 0.3,
    bloomRecovery = revolverBloomRecovery,
}: RevolverOptions): Gun {
    return {
        displayName,
        family: GunFamily.Revolver,
        weapon: {
            kind: WeaponKind.Instant,
            damage,
            range: 50,
            shotsPerSecond: 1 / cycleSeconds,
            automatic: false,
            autoFire: false,
        },
        cycleSeconds,
        cock,
        //  The cones are Arc Raiders' Burletta pistol's on ARC Tracker,
        //  1.5 at the hip and 0.45 aimed (read 2026-11-11), so the
        //  aimed ring, the true cone, reads 21 px across on the 72-degree
        //  lens. The Anvil's aimed 0.2 drew a pin. Provisional for the
        //  play check.
        spread: {
            hipRadians: degrees(1.5),
            aimedRadians: degrees(0.45),
            maxRadians: degrees(3.5),
            bloom: {
                perShotRadians: degrees(0.85),
                maxRadians: degrees(3.5 - 1.5),
                ...bloomRecovery,
            },
            movement: revolverMovement,
        },
        //  The Anvil's view, read by registering its background frame by
        //  frame over three aimed shots: it snaps up on the flash's
        //  own frame and crests at about 11% of the screen's height by
        //  90 ms on its 62-degree aim lens, about 4.5 degrees, stands at
        //  half by 200 ms and is home by 0.6 s. So the climb keeps 4.5
        //  degrees and rises in 30 ms. It returns over 0.3 s by default,
        //  home by 0.33 s inside 85% of the refits' 0.4 s cycle; the shake
        //  as before.
        recoil: {
            upRadians: degrees(4.5),
            sideRadians: degrees(0.5),
            returnShare: 1,
            riseSeconds: 0.03,
            returnSeconds,
            shake: 0.35,
            shakeCap: 0.5,
        },
        rounds:
            loaderSeconds === undefined
                ? { ...revolverRounds, load: LoadKind.ByHand }
                : {
                      ...revolverRounds,
                      load: LoadKind.Speedloader,
                      loaderSeconds,
                  },
        aimBlendSeconds: 0.2,
        isTwoHanded: false,
    };
}

/** The design's bolt rifle with no attachment: 300 a hit, five rounds by a
 *  stripper clip in 3 s or a round each 0.5 s, and a 1.3 s bolt. Its
 *  family's clips are keyed to these seconds, and every tier plays them at
 *  its own. */
export const boltRifle: Gun = {
    displayName: "Bolt rifle",
    family: GunFamily.Rifle,
    weapon: {
        kind: WeaponKind.Instant,
        damage: 300,
        //  At the interest radius, as the long gun's range sits at or under
        //  it (M28): past it no page holds a target to aim at. The
        //  balance table's 120 m is the estimate this departs from.
        range: interestRadius,
        shotsPerSecond: 1 / 1.3,
        automatic: false,
        autoFire: false,
    },
    cycleSeconds: 1.3,
    //  Arc Raiders' Ferro on ARC Tracker, 2.5 at the hip and 0.25 aimed
    //  (read 2026-11-11), where the design gave 4 and 0.15. The
    //  bloom and the most are the design's. Provisional, as the climb.
    spread: {
        hipRadians: degrees(2.5),
        aimedRadians: degrees(0.25),
        maxRadians: degrees(6),
        bloom: {
            perShotRadians: degrees(2),
            maxRadians: degrees(6 - 3),
            recoveryRadiansPerSecond: degrees(8),
            recoveryDelaySeconds: 0.2,
        },
        movement: spreadMovement,
    },
    //  The climb from the design's 4.5 to 3, its 70% return kept so the
    //  braced stock's 90% still reads: 0.9 degrees left a shot, where 4.5
    //  left 1.35.
    recoil: {
        upRadians: degrees(3),
        sideRadians: degrees(0.8),
        returnShare: 0.7,
        returnSeconds: 0.35,
        shake: 0.25,
        shakeCap,
    },
    rounds: {
        magazine: 5,
        load: LoadKind.Clip,
        roundSeconds: 0.5,
        clipSeconds: 3,
    },
    aimBlendSeconds: 0.25,
    isTwoHanded: true,
};

/** A tier's rounds: `magazine` rounds by a stripper clip from empty in
 *  `clipSeconds`, or a round each `roundSeconds` on a top-up. */
const createMagazineRounds = (
    magazine: number,
    clipSeconds: number,
    roundSeconds: number,
): ClipRounds => ({
    magazine,
    load: LoadKind.Clip,
    clipSeconds,
    roundSeconds,
});

/** The magazine refit's and the heavy refit's clip and top-up: the bolt
 *  rifle's 3 s and 0.5 s a quarter faster, by the loading kit they carry. */
const refitClipSeconds = 3 * 0.75;
const refitRoundSeconds = 0.5 * 0.75;

/** The bolt rifle's aimed spread wider by half, 0.375, beside Arc Raiders'
 *  Renegade's 0.38 on ARC Tracker (read 2026-11-11): the rifled
 *  barrel narrows it by a third, to the bolt rifle's. */
const smoothboreSpread: SpreadSettings = {
    ...boltRifle.spread,
    aimedRadians: degrees(0.25 * 1.5),
};

/** The braced stock's recoil: 90% of the climb returns where 70% did, as
 *  Hunt's Precision stock cuts its recoil. */
const bracedRecoil: RecoilSettings = { ...boltRifle.recoil, returnShare: 0.9 };

/** The first two tiers' weapon: 120 a hit, the musket's in the shot
 *  budgets, one band-2 shade a shot and its caster in two. */
const lightRifleWeapon: WeaponSettings = {
    ...boltRifle.weapon,
    damage: 120,
};

/** The weapon of a tier whose bolt takes `cycleSeconds`, which sets the
 *  room's rate. */
const atBolt = (weapon: WeaponSettings, cycleSeconds: number) => ({
    weapon: { ...weapon, shotsPerSecond: 1 / cycleSeconds },
    cycleSeconds,
});

/** The long gun and its three refits, one rifle the player keeps, each
 *  carrying the attachments below it.
 *  Every tier holds rounds and works its bolt between shots, so the bolt
 *  is what a miss costs and the clip is the reload. The bolt of tiers 1
 *  and 2 stays at or under 1.75 s and 1.35 s, the floor set for the wait
 *  after a shot. Each step to the magazine refit quickens the bolt, the
 *  clip and the top-up. The heavy refit keeps them and climbs by its sixth
 *  round, its damage, its scope and its brace. Provisional for the play
 *  check, and the game's weapons page holds the table. */
const rifleTiers = {
    //  Three rounds, a 1.5 s bolt and a 2.4 s clip: band 2's caster in two
    //  shots in 1.5 s and its breaker in three in 3 s.
    [WeaponId.SingleShotRifle]: {
        ...boltRifle,
        displayName: "Rifle",
        ...atBolt(lightRifleWeapon, 1.5),
        spread: smoothboreSpread,
        rounds: createMagazineRounds(3, 2.4, 0.55),
    },
    //  The first refit: four rounds, a 1.35 s bolt, a 2.3 s clip and the
    //  rifled barrel's aimed spread.
    [WeaponId.RifledSingleShot]: {
        ...boltRifle,
        displayName: "Straight-pull rifle",
        ...atBolt(lightRifleWeapon, 1.35),
        rounds: createMagazineRounds(4, 2.3, 0.45),
    },
    //  The second refit: five rounds, the built blackwood rifle, its caster
    //  in 1.3 s and its breaker in 2.6 s against band 3.
    [WeaponId.Rifle]: {
        ...boltRifle,
        displayName: "Blackwood rifle",
        rounds: createMagazineRounds(5, refitClipSeconds, refitRoundSeconds),
    },
    //  The third refit: 450 a hit, six rounds and the bolt rifle's 1.3 s
    //  bolt, the design's heavy rifle, so one shot still kills band 4's
    //  shade, three its caster in 2.6 s and five its breaker in 5.2 s. It
    //  carries the scope's 1.5x shoulder aim and the braced stock.
    [WeaponId.HeartwoodRifle]: {
        ...boltRifle,
        displayName: "Heartwood rifle",
        weapon: { ...boltRifle.weapon, damage: 450 },
        recoil: bracedRecoil,
        rounds: createMagazineRounds(6, refitClipSeconds, refitRoundSeconds),
        aimLensDegrees: scopeLensDegrees,
    },
} satisfies Partial<Record<WeaponId, Gun>>;

/** Every weapon. Damage is the shot budgets' PvE damage a hit at the
 *  balance's scale, a band-1 shade 30, a band-2 shade 60, a band-3 shade
 *  150 and a band-4 shade 375. */
export const weaponData: Record<WeaponId, Gun> = {
    //  The start kit's single action: 10 a hit, a shot every 0.8 s as the
    //  thumb cocks the hammer, so a band-1 shade's 30 takes three hits,
    //  1.6 s from the first and about 2.6 s at the budgets' 30% miss rate,
    //  the first nights' 2 to 3 s.
    [WeaponId.Revolver]: createRevolver({
        displayName: "Revolver",
        damage: 10,
        cycleSeconds: 0.8,
        //  The hammer drawn back from 0.35 s over 0.3 s as the gun comes
        //  down, cocked 0.15 s before the cycle ends. An estimate.
        cock: { startSeconds: 0.35, strokeSeconds: 0.3 },
        //  Every gun settles by 85% of the wait for its next shot, so the
        //  crosshair settles before it can fire; a gun of one round waits
        //  on its reload (test/weapons/gunSettle.test.tsx). This one by
        //  0.68 s: the view
        //  home by 0.63 s, as the Anvil's by 0.6 s, and the bloom
        //  gone by 0.4 s, so the ring closes by about 0.65 s, where the
        //  family's held it wide to 1.4 s.
        returnSeconds: 0.6,
        bloomRecovery: {
            recoveryRadiansPerSecond: degrees(3.4),
            recoveryDelaySeconds: 0.15,
        },
    }),
    //  The first refit, the balance's tier-1 revolver: 20 a hit every
    //  0.4 s, three hits a band-2 shade in 0.8 s.
    [WeaponId.DoubleActionRevolver]: createRevolver({
        displayName: "Double-action revolver",
        damage: 20,
        cycleSeconds: 0.4,
    }),
    //  The second refit, the balance's tier 2: 50 a hit at the double
    //  action's 0.4 s, three hits a band-3 shade's 150, and the reload
    //  halved from 2.4 s to a speedloader's 1.2 s, as Hunt's Swift
    //  Scottfield loads in 4.3 s where its base takes 9.
    [WeaponId.BlackwoodRevolver]: createRevolver({
        displayName: "Blackwood revolver",
        damage: 50,
        cycleSeconds: 0.4,
        loaderSeconds: 1.2,
    }),
    //  The third refit, tier 3: 125 a hit, three a band-4 shade's 375.
    [WeaponId.HeartwoodRevolver]: createRevolver({
        displayName: "Heartwood revolver",
        damage: 125,
        cycleSeconds: 0.4,
        loaderSeconds: 1.2,
    }),
    ...rifleTiers,
};

/** The draw command's word for holstering every gun. */
export const noGun = "none";

/** Why the room refuses a gun's command. */
export enum GunRefusal {
    /** The bag holds no such gun. */
    NotHeld = "not-held",
    /** The reload outran the weapon's loading. */
    StillLoading = "still-loading",
    /** The reload held more rounds than the weapon has room for. */
    MagazineFull = "magazine-full",
    /** The bag holds fewer rounds than the reload took. */
    NoRounds = "no-rounds",
    /** A load of another kind would empty crafted rounds into a bag with
     *  no room for them. */
    BagFull = "bag-full",
    /** The player has no character to hold it. */
    NoCharacter = "no-character",
}

/** A step of the play check the command stands. */
export enum GunCheckStage {
    /** Dusk at the claim's rim, the first evenings' band for the start
     *  revolver: three shades at 10, 15 and 20 m and a caster at 18 m, at
     *  band 1's health. */
    StartRim = "start-rim",
    /** Noon at the shore approach, the rifle's range: three shades at 15,
     *  30 and 55 m and a caster at 25 m, each at band 3's health. */
    RifleRange = "rifle-range",
    /** Dusk at the claim's rim, the double action's, which it arms in the
     *  start revolver's place: three shades at 8 to 12 m at band 2's
     *  health. */
    RevolverRim = "revolver-rim",
    /** Night at the claim's rim, the long gun's elites: a band-3 caster
     *  standing at 20 m, and a breaker and three shades coming on from 30
     *  to 40 m. */
    NightRim = "night-rim",
    /** Dusk at the shore approach, a common's strike: a band-3 common of
     *  the Deep 7 m ahead and 2.5 m to the right, inside the dark's 8 m
     *  notice, which turns to the player, comes on, winds up and strikes,
     *  as the Deep's do. */
    ShadeStrike = "shade-strike",
    /** Every stand-in gone, and the hour running again. */
    Clear = "clear",
}

/** Whether `name` names one of the guns. */
export function isGunId(name: string): name is WeaponId {
    return (weaponIds as readonly string[]).includes(name);
}

/** The family `gun` is drawn and handled as. */
export function readFamily(gun: WeaponId): GunFamily {
    return weaponData[gun].family;
}

/** The weapon whose seconds each family's clips are keyed to: the start
 *  revolver's, and the bolt rifle's with no attachment, which every long
 *  gun plays at its own rate. */
export const clipTimings: Readonly<Record<GunFamily, Gun>> = {
    [GunFamily.Revolver]: weaponData[WeaponId.Revolver],
    [GunFamily.Rifle]: boltRifle,
};

/** The weapon each family's clips are named for and keyed to. */
export const familyClipGun: Readonly<Record<GunFamily, WeaponId>> = {
    [GunFamily.Revolver]: WeaponId.Revolver,
    [GunFamily.Rifle]: WeaponId.Rifle,
};

/** The crafted rounds of each gun family that takes them, by kind: the
 *  bag item and its name. A charcoal and a sulfur make 6 revolver rounds
 *  or 3 rifle rounds (N7-06). */
export const craftedRoundItems = {
    [GunFamily.Revolver]: {
        [RoundKind.Charcoal]: {
            item: "revolver-charcoal-rounds",
            itemName: "Charcoal revolver rounds",
        },
        [RoundKind.HeartCharcoal]: {
            item: "revolver-heart-charcoal-rounds",
            itemName: "Heart-charcoal revolver rounds",
        },
    },
    [GunFamily.Rifle]: {
        [RoundKind.Charcoal]: {
            item: "rifle-charcoal-rounds",
            itemName: "Charcoal rifle rounds",
        },
        [RoundKind.HeartCharcoal]: {
            item: "rifle-heart-charcoal-rounds",
            itemName: "Heart-charcoal rifle rounds",
        },
    },
} as const satisfies Record<
    GunFamily,
    Record<
        Exclude<RoundKind, RoundKind.Plain>,
        { item: string; itemName: string }
    >
>;

/** The family and the kind of the crafted round `item` is, or null for
 *  any other item: what a craft of it chooses. */
export function findTierRound(item: string) {
    for (const [family, kinds] of Object.entries(craftedRoundItems))
        for (const [kind, round] of Object.entries(kinds))
            if (round.item === item)
                return { family: family as GunFamily, kind: kind as RoundKind };
    return null;
}

/** The bag item one round of `kind` for `gun` is, or null for a round
 *  that never runs out: a gun's plain round. */
export function readRoundItem(gun: WeaponId, kind: RoundKind): string | null {
    return kind === RoundKind.Plain
        ? null
        : craftedRoundItems[readFamily(gun)][kind].item;
}

/** The key the page's ledger counts a load of `kind` for `gun` under: its
 *  bag item, or the family's plain round, which has none. */
export function readRoundKey(gun: WeaponId, kind: RoundKind) {
    return readRoundItem(gun, kind) ?? `${readFamily(gun)}-${kind}`;
}

/** Every bag item a round is: the crafted tiers. */
export const roundItems: readonly string[] = Object.values(
    craftedRoundItems,
).flatMap((kinds) => Object.values(kinds).map(({ item }) => item));

/** The rounds the free round replaced, by bag item and name: the start revolver's counted
 *  rounds and the long gun's ember shot and stone shot. Still registered,
 *  so an old bag loads, and taken out of every bag as the room meets them
 *  (`holdGuns`), as the free round's nothing. */
const retiredRounds = {
    "revolver-round": "Revolver rounds",
    "ember-shot": "Ember shot",
    "stone-shot": "Stone shot",
};

/** The retired rounds' bag items. */
export const retiredRoundItems: readonly string[] = Object.keys(retiredRounds);

/** `stacks` with each retired round's stack emptied in its place, as a
 *  home chest's record loads. */
export function dropRetiredRounds<Stack extends { item: string }>(
    stacks: readonly (Stack | null)[],
): (Stack | null)[] {
    return stacks.map((stack) =>
        stack && retiredRoundItems.includes(stack.item) ? null : stack,
    );
}

/** Whether `gun`'s reload fills an empty magazine in one motion: a
 *  speedloader, a stripper clip, or a magazine of one round. Only such a
 *  reload of an empty magazine starts on the press. Every other reload
 *  starts as the gun's cycle ends, so no pattern of presses fires faster
 *  than emptying the magazine and reloading at once. */
export function isLoadedInOneMotion(gun: WeaponId) {
    const { rounds } = weaponData[gun];
    return (
        rounds.load === LoadKind.Speedloader ||
        rounds.load === LoadKind.Clip ||
        rounds.magazine === 1
    );
}

/** Seconds after a shot at `shotAt` that a reload of `gun` asked for then
 *  starts, with `loaded` rounds left: on the shot where it fills an empty
 *  magazine in one motion, as the cycle ends otherwise. */
export function readReloadStart(gun: WeaponId, shotAt: number, loaded: number) {
    return loaded === 0 && isLoadedInOneMotion(gun)
        ? shotAt
        : shotAt + weaponData[gun].cycleSeconds;
}

/** Whether `gun` works a bolt between its shots: a long gun with a
 *  magazine, where the single shot opens its bolt only to reload. */
export function isBoltCycled(gun: WeaponId) {
    return (
        readFamily(gun) === GunFamily.Rifle &&
        weaponData[gun].rounds.magazine > 1
    );
}

/** Every weapon of `family`, in the keys' order: a gun and its refits. */
export function listFamily(family: GunFamily): WeaponId[] {
    return weaponIds.filter((gun) => readFamily(gun) === family);
}

/** The weapon of `family` that `isHeld` holds, its latest refit first, or
 *  null: what the family's key draws. */
export function findFamilyGun(
    family: GunFamily,
    isHeld: (gun: WeaponId) => boolean,
): WeaponId | null {
    const held = listFamily(family).filter(isHeld);
    return held[held.length - 1] ?? null;
}

/** `byFamily`'s value for each weapon, by its family: what a view, a
 *  sound or a hold keeps once for a gun and its refits. */
export function keyByWeapon<Value>(
    byFamily: Readonly<Record<GunFamily, Value>>,
): Record<WeaponId, Value> {
    //  `Object.fromEntries` types its keys as strings; every weapon is one.
    return Object.fromEntries(
        weaponIds.map((gun) => [gun, byFamily[readFamily(gun)]]),
    ) as Record<WeaponId, Value>;
}

/** The tag every gun's item carries, which the hotbar's weapons
 *  group takes. */
export const weaponTag = "weapon";

/** The model each family's item holds as. */
const itemModels = {
    [GunFamily.Revolver]: "revolver",
    [GunFamily.Rifle]: "blackwood-rifle",
} as const;

/** The picture each family's hotbar card, row and bag cell draw, as Arc
 *  Raiders draws a gun's: each gun drawn from its parts by `spawnite model
 *  icon`, whose command its catalog row keeps, so a rebuilt model is drawn
 *  again the same way. A refit draws as its gun. */
const itemIcons = {
    [GunFamily.Revolver]: "/assets/ui/revolver.webp",
    [GunFamily.Rifle]: "/assets/ui/rifle.webp",
} as const;

/** Each long gun's own picture, drawn from its tier's parts by the same
 *  command, so the bag and the hotbar tell the refits apart. */
const longGunIcons: Partial<Record<WeaponId, string>> = {
    [WeaponId.SingleShotRifle]: "/assets/ui/rifle-single-shot.webp",
    [WeaponId.RifledSingleShot]: "/assets/ui/rifle-rifled.webp",
    [WeaponId.Rifle]: "/assets/ui/rifle.webp",
    [WeaponId.HeartwoodRifle]: "/assets/ui/rifle-heartwood.webp",
};

//  Each gun and its counted rounds as bag items, so a bag, a chest and a
//  save name them: the start kit, the bench's rows and the play check's
//  preset give them. Each gun's item names its weapon, so the gun in hand
//  arms the character with it alone.
/** Each gun's bag item as `registerGunItem` last registered it, so the
 *  next registration takes its place. */
const gunItems = new Map<WeaponId, () => void>();

/** The picture gun `id`'s item draws plain: its lit picture, or its flat
 *  one where the set is flat. */
export const readPlainGunIcon = (id: WeaponId) =>
    readItemIcon(id, longGunIcons[id] ?? itemIcons[weaponData[id].family]);

/** Registers gun `id`'s bag item drawing `icon`, its plain picture where
 *  none is named, in place of the one before. */
export function registerGunItem(id: WeaponId, icon = readPlainGunIcon(id)) {
    const gun = weaponData[id];
    const forgetItem = gunItems.get(id);
    //  The arms plugin adds the raise input after the initial registration.
    //  The hold registry has its own lifetime, so check its live value
    //  when replacing the picture, not only when the world starts.
    const hold = forgetItem
        ? findItemHold(id)
        : readGunHold(gun.family, gun.cycleSeconds);
    if (!hold)
        throw new Error(
            `Cannot change the picture of "${id}": restore its item hold registration first.`,
        );
    forgetItem?.();
    gunItems.set(
        id,
        defineItem(id, {
            displayName: gun.displayName,
            tags: ["gun", weaponTag],
            weapon: id,
            model: itemModels[gun.family],
            icon,
            hold,
        }),
    );
}

for (const id of weaponIds) {
    const gun = weaponData[id];
    requireSpreadSettings(gun.spread, id);
    requireRecoilSettings(gun.recoil, id);
    registerGunItem(id);
}
//  A retired gun that comes back as another stays registered as a weapon,
//  so a bag a record kept with it in a weapon slot the bag no longer has
//  lands it in a free one. The retired sweep then puts the gun that
//  replaces it in its place.
for (const item of Object.keys(replacedItems))
    defineItem(item, {
        displayName: retiredItems[item] ?? item,
        tags: ["gun", weaponTag],
        icon: "stone",
    });
const roundStack = { maxStack: 100, tags: ["rounds"] };
for (const family of Object.values(craftedRoundItems))
    for (const { item, itemName } of Object.values(family))
        defineItem(item, {
            displayName: itemName,
            icon: readItemIcon(item, "bullet"),
            ...roundStack,
        });
for (const [item, displayName] of Object.entries(retiredRounds))
    defineItem(item, {
        displayName,
        icon: readItemIcon(item, "bullet"),
        ...roundStack,
    });
