import type { GamepadVibration } from "@spawnite/engine";
import { MathUtils } from "three";
import { HitTier } from "../../ball/hitTier";
import { hardStrikeSpeed } from "../../car/hullStrikes";
import type { Tuning } from "../../tuning/defaults";

//  What each tier of hit shows and plays beside its sound: the contact on
//  the ball, the lit flight's glow, the pad's rumble, the dust where the
//  ball lands, and a heavy hit's accent, the striker's camera kick. Pure,
//  so a test reads them as tables.

/** What the contact draws. */
export enum ContactKind {
    /** A small soft puff. */
    Puff = "puff",
    /** A flash of light: a white-hot core in a faint halo of the side's
     *  colour, with sparks and glints that fly and die. */
    Flash = "flash",
}

/** A contact's look. */
export interface ContactLook {
    kind: ContactKind;
    /** The halo's seconds, its width across in the ball's widths, and its
     *  brightness, 1 as the sprite is drawn. */
    seconds: number;
    widths: number;
    brightness: number;
    /** Sparks thrown along the ball's new heading. */
    sparks: number;
    /** Glints, thin streaks of light flying out every way from the
     *  contact. */
    glints: number;
    /** Whether a ring opens in the air where the blow was struck, and its
     *  seconds. */
    hasRing: boolean;
    ringSeconds: number;
    /** The white-hot core over the burst: its width across in the ball's
     *  widths, its seconds and its brightness. */
    coreWidths: number;
    coreSeconds: number;
    coreBrightness: number;
    /** The light the contact throws on the sand and the car in the
     *  hitter's colour, candela at its peak, 0 for none, and its
     *  seconds. */
    light: number;
    lightSeconds: number;
    /** How far its colours lift from the hitter's side's toward white, 0
     *  to 1: a touch's puff pale, a solid hit's burst a lighter tint, and
     *  a smash's alone the side's full colour. */
    pale: number;
}

/** Sparks along the heading and glints every way at the softest and the
 *  hardest hit of each tier: many and tiny, as Rocket League's and
 *  Sideswipe's contacts throw. Low throws half. */
const sparkCounts = {
    [HitTier.Light]: { sparks: [0, 0], glints: [0, 0] },
    [HitTier.Medium]: { sparks: [8, 12], glints: [6, 10] },
    [HitTier.Heavy]: { sparks: [16, 24], glints: [18, 28] },
} as const;
const lowSparkShare = 0.5;
/** A light touch's puff lasts this long at the base life, and grows to
 *  this many of the ball's radii from its softest touch to its
 *  firmest. */
const puffSeconds = 0.04;
const puffWidths = [0.85, 1.1] as const;
/** How pale each tier's contact and glow are, as `ContactLook.pale`
 *  says. */
const tierPale = {
    [HitTier.Light]: 0.8,
    [HitTier.Medium]: 0.45,
    [HitTier.Heavy]: 0,
} as const;
/** Each tier's halo at its softest and hardest hit: a faint tinted edge
 *  round the core, a little wider than it, for 0.1 s, so the colour comes
 *  from the light and no soft haze hides the ball. */
const haloLooks = {
    [HitTier.Medium]: { widths: [1.2, 1.4], brightness: [0.45, 0.55] },
    [HitTier.Heavy]: { widths: [1.9, 2.4], brightness: [0.6, 0.8] },
} as const;
const haloSeconds = 0.1;
/** Each tier's white-hot core at its softest and hardest hit: a hot point
 *  of light white at its middle, falling off to one and a half widths or
 *  so for 70 ms at a heavy hit, the brightest thing on the court for a few
 *  frames, as Rocket League's and Sideswipe's blown-out contacts, and a
 *  medium one's about a ball wide and dimmer. */
const coreLooks = {
    [HitTier.Medium]: { widths: [0.95, 1.15], seconds: 0.06, brightness: 2.5 },
    [HitTier.Heavy]: { widths: [1.4, 1.8], seconds: 0.07, brightness: 3.5 },
} as const;
/** The contact's light at each tier's softest and hardest hit, candela,
 *  and its seconds: a medium one's under half a heavy one's. */
const contactLights = {
    [HitTier.Medium]: [14, 20],
    [HitTier.Heavy]: [45, 60],
} as const;
const lightSeconds = 0.15;

/** The contact of a hit of `tier`, `hardness` 0 to 1 by its strength
 *  within the tier, at Low where `isLow`, its seconds `life` times their
 *  base: the tuning's `hitEffectLife`. */
export function readContactLook(
    tier: HitTier,
    hardness: number,
    isLow: boolean,
    life = 1,
): ContactLook {
    const count = (pair: readonly [number, number]) =>
        Math.round(
            MathUtils.lerp(pair[0], pair[1], hardness) *
                (isLow ? lowSparkShare : 1),
        );
    const sparks = count(sparkCounts[tier].sparks);
    const glints = count(sparkCounts[tier].glints);
    if (tier === HitTier.Light)
        return {
            kind: ContactKind.Puff,
            seconds: puffSeconds * life,
            widths: MathUtils.lerp(puffWidths[0], puffWidths[1], hardness),
            brightness: 1,
            sparks: 0,
            glints: 0,
            hasRing: false,
            ringSeconds: 0,
            coreWidths: 0,
            coreSeconds: 0,
            coreBrightness: 0,
            light: 0,
            lightSeconds: lightSeconds * life,
            pale: tierPale[tier],
        };
    const { widths, brightness } = haloLooks[tier];
    const core = coreLooks[tier];
    const light = contactLights[tier];
    return {
        kind: ContactKind.Flash,
        seconds: haloSeconds * life,
        widths: MathUtils.lerp(widths[0], widths[1], hardness),
        brightness: MathUtils.lerp(brightness[0], brightness[1], hardness),
        sparks,
        glints,
        hasRing: tier === HitTier.Heavy,
        ringSeconds: tier === HitTier.Heavy ? airRing.seconds * life : 0,
        coreWidths: MathUtils.lerp(core.widths[0], core.widths[1], hardness),
        coreSeconds: core.seconds * life,
        coreBrightness: core.brightness,
        light: MathUtils.lerp(light[0], light[1], hardness),
        lightSeconds: lightSeconds * life,
        pale: tierPale[tier],
    };
}

/** The lit flight's glow after a heavy hit, at no heat and whole: how
 *  long it lasts after the flight's first fast tick, seconds, how many of
 *  the ball's widths its tail reaches back, the rim's size against the
 *  ball's, the brightness, and the sparks the ball sheds a second, which
 *  carry the hit to a camera the tail hides behind the ball. Rocket League
 *  Sideswipe's is gone within a second. */
const heavyGlows = {
    lifeSeconds: [0.6, 1],
    tailWidths: [2, 3],
    rimScale: [1.16, 1.26],
    brightness: [1.3, 2.2],
    sparks: [60, 100],
} as const;
/** A medium hit's glow, at any heat: about half a heavy one's brightness
 *  and shorter, so the step to heavy is a step and a medium hit still
 *  carries its side's colour. Its rim stands far enough off the ball to
 *  read from the chase camera: at 1.1 of the ball's width it is a
 *  hairline there. */
const mediumGlow = {
    lifeSeconds: 0.42,
    tailWidths: 1.6,
    rimScale: 1.14,
    brightness: 1,
    sparks: 24,
} as const;
/** The glow eases out over its last 0.3 s, or its last 40% where that is
 *  shorter, so a short glow is whole for most of its life. */
const glowFadeSeconds = 0.3;
const glowFadeShare = 0.4;

/** What a lit flight draws after a hit of `tier`, at `heat`, 0 at the
 *  medium cut to 1 where the flame is whole, its life `life` times its
 *  base, and how pale it is, as `ContactLook.pale` says. */
export function readFlightGlow(heat: number, tier: HitTier, life = 1) {
    if (tier !== HitTier.Heavy)
        return {
            ...mediumGlow,
            lifeSeconds: mediumGlow.lifeSeconds * life,
            pale: tierPale[HitTier.Medium],
        };
    const at = (pair: readonly [number, number]) =>
        MathUtils.lerp(pair[0], pair[1], heat);
    return {
        pale: tierPale[HitTier.Heavy],
        lifeSeconds: at(heavyGlows.lifeSeconds) * life,
        tailWidths: at(heavyGlows.tailWidths),
        rimScale: at(heavyGlows.rimScale),
        brightness: at(heavyGlows.brightness),
        sparks: at(heavyGlows.sparks),
    };
}

/** How whole a glow of `lifeSeconds` is `age` seconds after it starts:
 *  whole, then eased out over its last 0.3 s, or its last 40% where that
 *  is shorter, and none from its life on. */
export function readGlowShare(age: number, lifeSeconds: number) {
    const left = lifeSeconds - age;
    if (left <= 0) return 0;
    const fade = Math.min(glowFadeSeconds, lifeSeconds * glowFadeShare);
    if (left >= fade) return 1;
    const share = left / fade;
    return share * share;
}

/** What rumbles the pad, the player's own car's alone. */
export enum RumbleEvent {
    BoostStart = "boost-start",
    HardLanding = "hard-landing",
    /** The car's hull, not its wheels, strikes a wall, the floor or the
     *  net's barrier. */
    HullStrike = "hull-strike",
    MediumHit = "medium-hit",
    HeavyHit = "heavy-hit",
}

/** Each event's rumble: long enough for a rumble motor to spin up, about
 *  40 to 50 ms on an Xbox pad, the heavy hit the strongest, the hard
 *  landing and a hull's strike under the hits, and the boost's start the
 *  lightest, as Rocket League's Default rumble has it, with the boost held
 *  still.
 *  Listed weakest first, so a later row outranks an earlier one. */
const rumbles: Record<RumbleEvent, GamepadVibration> = {
    [RumbleEvent.BoostStart]: {
        durationSeconds: 0.06,
        strong: 0.15,
        weak: 0.3,
    },
    [RumbleEvent.HardLanding]: {
        durationSeconds: 0.07,
        strong: 0.25,
        weak: 0.45,
    },
    [RumbleEvent.HullStrike]: {
        durationSeconds: 0.07,
        strong: 0.3,
        weak: 0.5,
    },
    [RumbleEvent.MediumHit]: { durationSeconds: 0.08, strong: 0.4, weak: 0.65 },
    [RumbleEvent.HeavyHit]: { durationSeconds: 0.15, strong: 1, weak: 0.75 },
};
const rumbleRanks = Object.keys(rumbles) as RumbleEvent[];

/** The pad's rumble for `event`. */
export function readRumble(event: RumbleEvent) {
    return rumbles[event];
}

/** What the player's own hit of `tier` rumbles: nothing for a light
 *  touch. */
export function readHitRumble(tier: HitTier) {
    if (tier === HitTier.Light) return null;
    return tier === HitTier.Heavy
        ? RumbleEvent.HeavyHit
        : RumbleEvent.MediumHit;
}

/** The player's own car's landing rumbles from this closing speed, m/s: a
 *  plain jump lands at about 5.2, which stays still. A hull's strike
 *  rumbles from the same 7, which the car's record keeps alone. */
const hardLandingSpeed = 7;

/** What the player's own car landing at `speed`, its wheels' closing
 *  speed, rumbles, or null. */
export function readLandingRumble(speed: number) {
    return speed >= hardLandingSpeed ? RumbleEvent.HardLanding : null;
}

/** What the player's own car's hull striking the court or the net's
 *  barrier at `speed`, the closing speed the strike took, rumbles, or
 *  null. */
export function readStrikeRumble(speed: number) {
    return speed >= hardStrikeSpeed ? RumbleEvent.HullStrike : null;
}

/** What the player's own car did this frame that may rumble. */
export interface CarRumbleCues {
    /** The wheels' closing speed at a landing, m/s, else 0. */
    touchdown: number;
    /** The closing speed of a hull's strike, m/s, else 0. */
    hullStrikeSpeed: number;
    /** Whether the boost lit. */
    wasBoostLit: boolean;
}

/** The strongest rumble the player's own car's frame gives, or null. */
export function readCarRumble({
    touchdown,
    hullStrikeSpeed,
    wasBoostLit,
}: CarRumbleCues) {
    return (
        readStrikeRumble(hullStrikeSpeed) ??
        readLandingRumble(touchdown) ??
        (wasBoostLit ? RumbleEvent.BoostStart : null)
    );
}

/** A rumble playing, and the moment it ends. */
export interface PlayingRumble {
    event: RumbleEvent;
    endsAt: number;
}

/** Whether `next` may play at `now` over `playing`: a new rumble replaces
 *  the one playing, so a weaker one waits out a stronger one. */
export function isRumbleFree(
    playing: Readonly<PlayingRumble> | null,
    next: RumbleEvent,
    now: number,
) {
    if (!playing || now >= playing.endsAt) return true;
    return rumbleRanks.indexOf(next) >= rumbleRanks.indexOf(playing.event);
}

/** What `next` does at `now` over `playing`, where `isTaken` says whether
 *  the engine would hand a rumble to the pad now: the gamepad preferred
 *  and Vibration on, not whether the pad's motors played it. One it would
 *  hand over and that no stronger one outranks starts and is booked until
 *  it ends. Where it would hand over none, nothing is booked, since the
 *  engine then plays nothing and stops the motors. */
export function bookRumble(
    playing: Readonly<PlayingRumble> | null,
    next: RumbleEvent,
    now: number,
    isTaken: boolean,
): { playing: Readonly<PlayingRumble> | null; isStarted: boolean } {
    if (!isTaken) return { playing: null, isStarted: false };
    if (!isRumbleFree(playing, next, now)) return { playing, isStarted: false };
    return {
        playing: {
            event: next,
            endsAt: now + rumbles[next].durationSeconds,
        },
        isStarted: true,
    };
}

/** The tier of a landing at `speed`, the ball's speed into the sand,
 *  metres a second, by the tuning's landing cut points. */
export function readLandingTier(
    speed: number,
    tuning: Pick<Tuning, "landingMediumSpeed" | "landingHeavySpeed">,
): HitTier {
    if (speed < tuning.landingMediumSpeed) return HitTier.Light;
    if (speed < tuning.landingHeavySpeed) return HitTier.Medium;
    return HitTier.Heavy;
}

/** The landing marker's ring, its width against the ball's. */
export const landingMarkerScale = 1.35;

/** A heavy landing's light on the sand: a white touchdown under the ball,
 *  its seconds, its width in the ball's widths and its brightness, over
 *  the marker's own ring; then a hot flash and a low ring running out
 *  across the sand, each with its seconds, its width against the ball's
 *  radius from start to end, from the landing marker's ring outward so the
 *  marker never hides it, and its brightness, a hot sand's. */
export const landingLight = {
    touchdown: {
        seconds: 0.08,
        widths: 1.5,
        brightness: 5,
    },
    flash: {
        seconds: 0.18,
        swell: { from: 2.8, to: 6 },
        brightness: 3,
    },
    ring: {
        seconds: 0.45,
        swell: { from: 2.8, to: 11 },
        brightness: 3.2,
    },
} as const;

/** A heavy hit's ring in the air where the blow was struck, as the ball
 *  leaves through it: its seconds, its size against the ball's radius as
 *  it opens, its band at 90% of it so it opens from just over the
 *  ball's width, and its brightness and lift toward white. Thin, bright and
 *  quick, so it never lingers over the net or the ball's ground ring. */
export const airRing = {
    seconds: 0.24,
    swell: { from: 2.6, to: 5 },
    brightness: 2.6,
    heat: 0.25,
} as const;

/** A heavy hit's camera kick: its peak, the time it rises over and the
 *  time it is gone by. */
const cameraKick = { peakDegrees: 0.4, riseSeconds: 0.025, wholeSeconds: 0.1 };

/** The striker's camera kick `ageSeconds` after a heavy hit, degrees: up
 *  to its peak in 25 ms, then eased back to nothing by 0.1 s. None where
 *  the player turned camera shake off, `isShaking` false. */
export function readCameraKick(ageSeconds: number, isShaking: boolean) {
    const { peakDegrees, riseSeconds, wholeSeconds } = cameraKick;
    if (!isShaking || ageSeconds <= 0 || ageSeconds >= wholeSeconds) return 0;
    if (ageSeconds < riseSeconds)
        return peakDegrees * (ageSeconds / riseSeconds);
    const left = 1 - (ageSeconds - riseSeconds) / (wholeSeconds - riseSeconds);
    return peakDegrees * left * left;
}
