import { Color } from "three";
import {
    readSecondsSince,
    readSecondsUntil,
    type Entity,
} from "@spawnite/engine/core";
import { holdNightGlow, readNightGlowFactor } from "../effects/heldGlow";
import { createGroundGlow } from "../effects/groundGlow";
import { pineKneel } from "./bossRules";
import { PineBossTrait } from "./eventTrait";

//  The heat the Pine's boss lays on the ground round it, so a player picks
//  it out of the event's dark from the heavies round it, which lay none.
//  It swells through a strike's wind-up on the tree. At a kneel, when the
//  boss takes no hit and strikes nothing, it goes out under the body, with
//  one burst as it kneels and one as it rises, and comes back over the
//  rise. Its body's own embers dull and burst with it, by
//  `measureKneelEmbers`, which the herd reads
//  (`src/creatures/ShadeHerd.tsx`): both on the kneel's time as the boss's
//  trait keeps it, read once here by `readBossKneel`. A cue: it draws the
//  same at every quality level, glows in the picture and lights nothing.

/** How the glow answers the kneel. Estimates, read at night from the
 *  game's camera at 7, 12 and 20 m. */
export const bossLightTimes = {
    /** Seconds the glow takes to fall as the kneel starts. */
    shutSeconds: 0.35,
    /** Seconds it takes to come back as the boss rises. */
    riseSeconds: 1.2,
    /** Seconds each burst takes to swell out and fade. */
    burstSeconds: 0.8,
} as const;

/** What the glow falls to while the boss kneels: its share of the
 *  standing light and of the standing size. Its light goes out: a pale
 *  pool there read to three fresh eyes as a placeholder or a spotlight,
 *  and the body's own light going out marks the kneel. */
export const kneelPool = { light: 0, size: 0.5 };

/** The boss's light at one moment. */
export interface BossLight {
    /** From 0, gone out under the kneel, to 1, standing. */
    heat: number;
    /** The glow's share of the standing light. */
    ground: number;
    /** The glow's share of the standing size, before a burst swells it. */
    size: number;
    /** A burst's share, from 1 as it starts to 0 once it has faded. */
    burst: number;
}

const smooth = (share: number) => {
    const clamped = Math.min(Math.max(share, 0), 1);
    return clamped * clamped * (3 - 2 * clamped);
};

const readBurst = (since: number) =>
    since >= 0 && since < bossLightTimes.burstSeconds
        ? 1 - since / bossLightTimes.burstSeconds
        : 0;

/** The boss's light `sinceKneel` seconds into a kneel, -1 while it
 *  stands, and `sinceRise` seconds after its last kneel ended, Infinity
 *  where it never knelt on this page. */
export function measureBossLight(
    sinceKneel: number,
    sinceRise: number,
): BossLight {
    const { shutSeconds, riseSeconds } = bossLightTimes;
    const heat =
        sinceKneel >= 0
            ? 1 - smooth(sinceKneel / shutSeconds)
            : smooth(sinceRise / riseSeconds);
    return {
        heat,
        ground: kneelPool.light + (1 - kneelPool.light) * heat,
        size: kneelPool.size + (1 - kneelPool.size) * heat,
        burst: sinceKneel >= 0 ? readBurst(sinceKneel) : readBurst(sinceRise),
    };
}

/** How the glow swells through a strike's wind-up on the tree, so a player
 *  across the yard reads the strike coming: to `size` times its standing
 *  size and `light` times its standing light as the blow nears.
 *  Estimates, for the play check. */
export const windUpGlow = { size: 1.6, light: 2.2 } as const;

/** The share of a strike's wind-up gone at `nowSeconds`, from 0 as it
 *  starts to 1 as the blow lands, where the blow lands at
 *  `blowAtSeconds` after a wind-up of `windUpSeconds`; 0 outside one. */
export function readWindUpShare(
    blowAtSeconds: number,
    nowSeconds: number,
    windUpSeconds: number,
) {
    if (blowAtSeconds < 0 || nowSeconds >= blowAtSeconds) return 0;
    return Math.min(
        Math.max(1 - (blowAtSeconds - nowSeconds) / windUpSeconds, 0),
        1,
    );
}

/** `light` swelled for a wind-up `share` gone. */
export function measureWindUpLight(light: BossLight, share: number): BossLight {
    if (share <= 0) return light;
    const swell = smooth(share);
    return {
        ...light,
        size: light.size * (1 + (windUpGlow.size - 1) * swell),
        ground: light.ground * (1 + (windUpGlow.light - 1) * swell),
    };
}

/** Where one boss stands in its kneel: `sinceKneel` seconds into it, -1
 *  while it stands, and `sinceRise` seconds after its last kneel ended,
 *  Infinity where this page never saw it kneel. */
export interface BossKneel {
    sinceKneel: number;
    sinceRise: number;
}

const standingKneel: BossKneel = { sinceKneel: -1, sinceRise: Infinity };

/** What a page has seen of one boss's kneels: the end of the last kneel
 *  it saw, in game seconds, -1 before any. */
export interface KneelSeen {
    end: number;
}

export const createKneelSeen = (): KneelSeen => ({ end: -1 });

/** The seconds into the boss's kneel and since its last rise, all on the
 *  boss's trait's own timeline, so a page whose clock runs ahead of the
 *  room's, or a frame that comes late, shows the room's kneel: from its
 *  trait's kneel end, `endsAt`, -1 while it stands, and the seconds until
 *  and since a kneel's end, `readUntil` and `readSince`. It holds the
 *  kneel while the trait still says it kneels, and rises from the end of
 *  the last kneel the page saw once the trait clears it, or from the
 *  first frame that sees it cleared where that came before the end, as
 *  the room ends a kneel with the wave it lasts through. */
export function followKneel(
    seen: KneelSeen,
    endsAt: number,
    readUntil: (end: number) => number,
    readSince: (end: number) => number,
): BossKneel {
    if (endsAt >= 0) {
        seen.end = endsAt;
        return {
            sinceKneel: Math.max(pineKneel.seconds - readUntil(endsAt), 0),
            sinceRise: Infinity,
        };
    }
    if (seen.end < 0) return standingKneel;
    seen.end -= readUntil(seen.end);
    return { sinceKneel: -1, sinceRise: readSince(seen.end) };
}

/** What each reader of a boss's kneel has seen of it, by the reader's own
 *  record of that boss: a draw or a view, so the memory goes with the
 *  boss and its world. */
const kneelsSeen = new WeakMap<object, KneelSeen>();

/** Where `boss` stands in its kneel, the one read its ground glow and its
 *  body's embers both take, remembered on `owner`, the reader's own
 *  record of this boss; standing for any creature but the Pine's boss. */
export function readBossKneel(boss: Entity, owner: object): BossKneel {
    const record = boss.isAlive() ? boss.get(PineBossTrait) : undefined;
    if (!record) return standingKneel;
    let seen = kneelsSeen.get(owner);
    if (!seen) {
        seen = createKneelSeen();
        kneelsSeen.set(owner, seen);
    }
    return followKneel(
        seen,
        record.kneelEndsAtSeconds,
        (end) => readSecondsUntil(boss, PineBossTrait, end),
        (end) => readSecondsSince(boss, PineBossTrait, end),
    );
}

/** How the boss's body's embers answer its kneel: the share of their
 *  light they keep once it has settled, a coal's red against its standing
 *  orange, and the flare they burst to over their rest as it kneels and
 *  as it rises, with the seconds each fades over. An eighth, so the chest
 *  reads as a spent coal while the hit window is open, where a fifth read
 *  as a red wind-up to a fresh eye (est., for the play check). */
export const kneelEmbers = {
    light: 0.12,
    burst: 0.6,
    kneelSeconds: 0.3,
    riseSeconds: 0.5,
} as const;

/** The share of its spark's strength the boss's body keeps at `kneel`,
 *  dulling over `dullSeconds`, its kneel clip's fall: all of it standing,
 *  a flare as it kneels that dulls to a coal's, and a flare as it rises.
 *  Read on the kneel's time, so a flinch over its start or a clip over the
 *  rise plays the same light. */
export function measureKneelEmbers(kneel: BossKneel, dullSeconds: number) {
    const { light, burst, kneelSeconds, riseSeconds } = kneelEmbers;
    const flare = (since: number, over: number) =>
        burst * Math.max(1 - since / over, 0);
    if (kneel.sinceKneel >= 0) {
        const fall =
            dullSeconds > 0 ? Math.min(kneel.sinceKneel / dullSeconds, 1) : 1;
        return 1 - (1 - light) * fall + flare(kneel.sinceKneel, kneelSeconds);
    }
    return 1 + flare(kneel.sinceRise, riseSeconds);
}

/** The glow's colour standing: a coal's ember orange at half, a little
 *  hotter, so the warden's chest stays the brightest point over it. */
export const bossGroundColour = new Color("#ff7a12").multiplyScalar(0.5);

/** The colour the glow cools through as it goes out under the kneel: a
 *  pale warm ash, as the body's embers cool to. Never red, which the
 *  slam's rings use: a red pool read to a fresh eye as where a blow would
 *  land. */
export const bossPoolColour = new Color("#b4a596").multiplyScalar(0.5);

/** Metres across the glow at the warden's size, how much wider a burst
 *  swells it, and how much brighter its peak burns: estimates, read at 7,
 *  12 and 20 m. */
export const bossGlowSizes = { ground: 9, burstSpread: 1.8, burstLight: 1.5 };

/** Metres over the ground the glow lies at: clear of the plaza's packed
 *  earth and under the roots' ends, which a glow at the grass's tops cut
 *  through, so the boss read as floating over it. */
export const groundLift = 0.04;

/** The glow's exposure weight: held at an exposure of 1, so it takes the
 *  frame's exposure once, as the coal's glow does. */
const bossGlowWeight = 0;

/** The glow's material, added over the ground and held through the frame's
 *  exposure. Made once a view. */
export const createBossGlowMaterial = () =>
    holdNightGlow(
        createGroundGlow("boss-ground-glow", bossGroundColour),
        bossGlowWeight,
    );

/** How much wider than its size a burst at `burst` swells the glow, 0 to
 *  1 and back over it. */
export const readBurstSwell = (burst: number) => 4 * burst * (1 - burst);

/** Metres across the glow for `light`. */
export const readBossGlowMetres = (light: BossLight) =>
    bossGlowSizes.ground *
    light.size *
    (1 + (bossGlowSizes.burstSpread - 1) * readBurstSwell(light.burst));

const burstScratch = new Color();

/** Writes the glow's colour for `light` into `into`, under `night`, the
 *  night's share where the boss stands, from 0 by day to 1: tuned under
 *  the night's exposure and scaled as `holdNightGlow` scales a held glow. */
export function paintBossGlow(into: Color, light: BossLight, night: number) {
    //  By day the sun drowns a glow on the ground, as the coal's.
    const byDay = 0.35 + 0.65 * night;
    //  Each burst flares in the standing orange, so the kneel's ash comes
    //  after its flare and the rise's orange with it.
    const swell = readBurstSwell(light.burst) * bossGlowSizes.burstLight;
    const factor = readNightGlowFactor(bossGlowWeight);
    return into
        .lerpColors(bossPoolColour, bossGroundColour, light.heat)
        .multiplyScalar(factor * light.ground * byDay)
        .add(
            burstScratch.copy(bossGroundColour).multiplyScalar(factor * swell),
        );
}

/** Where one stream of the boss's rising embers starts, as
 *  `risingEmbers` gives each. */
export interface RisingEmbers {
    at: [number, number, number];
    spread: [number, number, number];
    rate: number;
}

/** The embers that rise off the boss's coal chest and its antlers while
 *  it stands, so its fire reads as burning from across the yard: where
 *  each rises from, in metres in its body's own space at its drawn size,
 *  `x` across, `y` up and `-z` ahead, how far round that point they start
 *  on each axis, and each one's share of the effect's rate. The chest's
 *  rise out of the hollow's mouth over the ember bed, the crown's off the
 *  antlers' roots. Estimates, read at night from the game's camera at 7,
 *  12 and 20 m. */
export const risingEmbers: Readonly<Record<"chest" | "crown", RisingEmbers>> = {
    chest: { at: [0, 3.75, -0.6], spread: [0.3, 0.4, 0.15], rate: 1 },
    crown: { at: [0, 5.75, -0.2], spread: [0.55, 0.15, 0.25], rate: 0.6 },
};

/** The share of their rate the embers rising off the boss emit at
 *  `light`, all or none: none once its kneel has shut half its light, so
 *  nothing new rises off a spent boss, and none as it dies. The embers
 *  already in the air finish their short life. */
export const measureRisingEmbers = (light: BossLight, dying: boolean) =>
    !dying && light.heat >= 0.5 ? 1 : 0;
