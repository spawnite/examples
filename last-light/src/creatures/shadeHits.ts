import { cosine, isWeakSpot, measureLength, sine } from "@spawnite/engine/core";
import type { Vector3, Vector3Like } from "three";
import type { DrawnHitZone, HitZone } from "@spawnite/engine/core";
import { readHitZones } from "../weapons/cores";
import { shadeCapsules, ShadeKind } from "../night/shades";

//  What a creature of the night shows of a hit, worked out apart from the
//  views that draw it: where the hit stands on its body, which way and how
//  far it staggers, how hurt it reads, and how long a heavy hit checks its
//  advance. Every number here is an estimate the play check reads.

/** The side of its body a shot struck, as its baked hit clips name it. */
export enum HitSide {
    Left = "left",
    Right = "right",
}

/** How hurt a creature reads: whole, torn past its first third, failing
 *  past its second. Steps rather than a gradient, so each one reads as a
 *  change, as Division's armour breaks off in plates. */
export enum WoundTier {
    Whole = "whole",
    Torn = "torn",
    Failing = "failing",
}

/** Each tier as a share, 0 to 1, for the shader and the drip of embers. */
export const woundShares: Readonly<Record<WoundTier, number>> = {
    [WoundTier.Whole]: 0,
    [WoundTier.Torn]: 0.5,
    [WoundTier.Failing]: 1,
};

/** Where a creature stands for a hit: its kind, its feet, its heading in
 *  radians about the upright from -z, as the engine turns a character. */
export interface HitPlaceOptions {
    kind: ShadeKind;
    feet: Vector3Like;
    heading: number;
    /** The zone the hit names, null for its body. */
    zone: string | null;
    /** Where the shot came from, its shooter's place; null where the page
     *  holds no shooter. */
    from: Vector3Like | null;
    /** Where the shot touched the body, the hit's own point; null for a
     *  blow with no point. */
    contact?: Vector3Like | null;
    /** Its zones as it holds them now, such as a caster's raised arm, in
     *  its own frame; its kind's zones at rest where left out. */
    zones?: readonly HitZone[];
    /** Its zones where the page draws them, in world metres, as the
     *  engine's `readDrawnHitZones` reads a body on its bones: these win
     *  over `zones` and the kind's. */
    drawnZones?: readonly DrawnZone[];
}

/** A zone where the page draws it, in world metres. */
type DrawnZone = Pick<DrawnHitZone, "name" | "center" | "radius">;

/** The share of its height the body's middle stands at, where a body hit
 *  with no zone lands. */
const bodyMiddleShare = 0.5;

/** Where a hit stands on a creature, into `into`: the shot's contact
 *  point where it carries one, and otherwise the middle of the zone it
 *  named, where the page draws it or else where its kind stands it, or of
 *  the body, brought out to its surface on the shooter's side. */
export function findHitPlace(
    {
        kind,
        feet,
        heading,
        zone,
        from,
        contact,
        zones,
        drawnZones,
    }: HitPlaceOptions,
    into: Vector3,
) {
    if (contact) return into.set(contact.x, contact.y, contact.z);
    const drawn =
        zone === null
            ? undefined
            : drawnZones?.find((each) => each.name === zone);
    const body = shadeCapsules[kind];
    let radius = body.radius;
    if (drawn) {
        into.set(drawn.center.x, drawn.center.y, drawn.center.z);
        radius = drawn.radius;
    } else {
        const named =
            zone === null
                ? undefined
                : (zones ?? readHitZones(kind)).find(
                      (each) => each.name === zone,
                  );
        let x = 0;
        let y = body.height * bodyMiddleShare;
        let z = 0;
        if (named) {
            const to = named.to ?? named.at;
            x = (named.at.x + to.x) / 2;
            y = (named.at.y + to.y) / 2;
            z = (named.at.z + to.z) / 2;
            radius = named.radius;
        }
        const c = cosine(heading);
        const s = sine(heading);
        into.set(c * x + s * z + feet.x, y + feet.y, -s * x + c * z + feet.z);
    }
    if (from) {
        const toX = from.x - into.x;
        const toZ = from.z - into.z;
        const length = measureLength(toX, toZ);
        if (length > 1e-6) {
            into.x += (toX / length) * radius;
            into.z += (toZ / length) * radius;
        }
    }
    return into;
}

/** Seconds a creature's death unravels over, the design's "under 1 s":
 *  its body is gone by then, so the ember coal it drops stands then. */
export const shadeDeathSeconds = 0.9;

/** How far a hit lifts an Ashen's crack and the light it spills past
 *  their rest at the flare's start, as a share of the rest, a body hit's
 *  and a weak spot's: the crack's answer to the shot. Estimates for the
 *  play check. */
export const hitLift = { body: 1.4, weakSpot: 2.8 };

/** The lift of a hit's flare with `left` of it to go, 1 as it starts and
 *  0 as it ends: at its most at once, most of it held over the flare's
 *  first fifth, then falling away to none, a smoothstep of the share left. */
export function readHitLift(left: number, isWeakSpot: boolean) {
    const share = Math.min(1, Math.max(0, left));
    return (
        (isWeakSpot ? hitLift.weakSpot : hitLift.body) *
        share *
        share *
        (3 - 2 * share)
    );
}

/** The weak spot's lift at which its fire burns full gold: a third of the
 *  way through its flare, as the gold burned before the lift carried it. */
export const flareGoldFull = readHitLift(2 / 3, true);

/** Seconds a body hit's flare lasts on the warden, whose hit tuning is
 *  its own: the flare it had before the crack's pulse. */
export const wardenFlareSeconds = 0.25;

/** Whether a kill of `kind` by the local player holds its ash, its voice
 *  and its collapse for the kill's sound and plays them on one frame: on
 *  every kind but the warden, whose death starts at once, as its own
 *  tuning has it. */
export function holdsKillForCue(kind: ShadeKind) {
    return kind !== ShadeKind.Warden;
}

/** The hit's lift the herd writes in its wind record with `left` of its
 *  flare to go, 1 to 0: `readHitLift`'s, above zero on a weak spot and
 *  below on the body. The warden keeps its own: no lift, and a weak
 *  spot's gold full through the flare's first third, then fading. */
export function readFlareStruck(
    left: number,
    isWeakSpot: boolean,
    kind: ShadeKind,
) {
    if (kind === ShadeKind.Warden)
        return isWeakSpot ? Math.min(1, left * 1.5) * flareGoldFull : 0;
    const lift = readHitLift(left, isWeakSpot);
    return isWeakSpot ? lift : -lift;
}

/** Seconds a stagger takes, out and home. */
export const staggerSeconds = 0.32;
/** The share of a recorded Ashen's knock it takes to reach its farthest:
 *  out in under 0.04 s, about a tick at 30 a second, so a struck body
 *  jerks away on the hit's first drawn tick and eases home over the rest,
 *  where the engine's default 0.3 took a tenth of a second to get there.
 *  The room writes it in the flinch's record, so every page draws and the
 *  room judges the same offset. An estimate for the play check. */
export const knockPeakShare = 0.12;
/** The share of its seconds a stagger takes to reach its farthest: out
 *  fast, home slower, as a body takes a blow and recovers. */
const staggerPeakShare = 0.3;
/** Metres the lightest hit staggers a creature, the heaviest, and the
 *  share of its health a hit takes to stagger it the most. The design's
 *  0.3 m straight back read as nothing at 15 m in play. */
const staggerLeast = 0.35;
const staggerMost = 0.75;
const staggerHeavyShare = 0.5;
/** Metres a weak spot adds. */
const staggerWeakSpot = 0.12;

/** A stagger: the way it throws the creature, its farthest, and the side
 *  struck. */
export interface Stagger {
    awayX: number;
    awayZ: number;
    metres: number;
    side: HitSide;
    /** The heavy body's knock it is weighed to, where it is one: its own
     *  seconds, and a return that settles at rest. */
    knock?: HeavyKnock;
}

export interface StaggerOptions {
    feet: { x: number; z: number };
    heading: number;
    /** Where the shot came from, null where the page holds no shooter. */
    from: { x: number; z: number } | null;
    /** The health the hit took, and the most the creature has. */
    taken: number;
    maximum: number;
    isWeakSpot: boolean;
}

/** Radians about the upright a turn faces, the herd's heading. */
export function readHeading(turn: {
    x: number;
    y: number;
    z: number;
    w: number;
}) {
    return Math.atan2(
        2 * (turn.w * turn.y + turn.x * turn.z),
        1 - 2 * (turn.x * turn.x + turn.y * turn.y),
    );
}

/** The stagger a hit throws: away from its shooter, or straight back
 *  where no shooter stands on the page, as far as the share of health it
 *  took, struck on the side that faces the shot. */
export function readStagger({
    feet,
    heading,
    from,
    taken,
    maximum,
    isWeakSpot: isWeak,
}: StaggerOptions): Stagger {
    //  Its back, +z turned to its heading.
    let awayX = sine(heading);
    let awayZ = cosine(heading);
    if (from) {
        const dx = feet.x - from.x;
        const dz = feet.z - from.z;
        const length = measureLength(dx, dz);
        if (length > 1e-6) {
            awayX = dx / length;
            awayZ = dz / length;
        }
    }
    const share = maximum > 0 ? Math.min(1, taken / maximum) : 0;
    const metres = Math.min(
        staggerMost,
        staggerLeast +
            (staggerMost - staggerLeast) *
                Math.min(1, share / staggerHeavyShare) +
            (isWeak ? staggerWeakSpot : 0),
    );
    //  Its right, +x turned to its heading; the shot comes from against the
    //  way it throws.
    const right = -(awayX * cosine(heading) - awayZ * sine(heading));
    return {
        awayX,
        awayZ,
        metres,
        side: right >= 0 ? HitSide.Right : HitSide.Left,
    };
}

/** Metres out a stagger of `metres` over `seconds` stands `elapsed`
 *  seconds in. One that settles comes home easing to rest, as a heavy
 *  body does; the others snap back as a light one recovers. */
export function measureStagger(
    elapsed: number,
    metres: number,
    seconds = staggerSeconds,
    isSettled = false,
) {
    if (elapsed < 0 || elapsed >= seconds) return 0;
    const share = elapsed / seconds;
    const peak = isSettled ? settledPeakShare : staggerPeakShare;
    if (share < peak) return metres * sine(((Math.PI / 2) * share) / peak);
    const home = (share - peak) / (1 - peak);
    return isSettled
        ? metres * (1 - home * home * (3 - 2 * home))
        : metres * cosine((Math.PI / 2) * home);
}

/** Metres out `stagger` stands `elapsed` seconds in, on its own knock's
 *  seconds where it is weighed to one. */
export function measureKnock(elapsed: number, stagger: Stagger) {
    const knock =
        stagger.knock === undefined ? null : heavyKnocks[stagger.knock];
    return knock
        ? measureStagger(elapsed, stagger.metres, knock.seconds, true)
        : measureStagger(elapsed, stagger.metres);
}

/** The share of its pace the room keeps a heavy or a guardian at, from
 *  the seconds left of its stumble's slow and of its glance's: a stumble's
 *  outranks a glance's, and both ended leave its whole pace. */
export function readHitchShare(stumbleLeft: number, glanceLeft: number) {
    if (stumbleLeft > 0) return heavyKnocks[HeavyKnock.Stumble].paceShare;
    if (glanceLeft > 0) return heavyKnocks[HeavyKnock.Glance].paceShare;
    return 1;
}

/** The share of its own pace a heavy's knock may still come home at once
 *  the room's slow ends, so a knock the slow left drawn settles at last:
 *  the most the page draws it closing above its pace. An estimate for the
 *  play check. */
export const knockReturnFloor = 0.05;

/** Metres a second a heavy's or a guardian's drawn knock comes home at
 *  most, where the room moves it at `speed` under a slow of `share`: the
 *  pace the slow takes off it and `knockReturnFloor` of its pace, so the
 *  room's pace and the knock's return together never pass its pace and
 *  the floor. Where the room stands it still, as through a guardian's
 *  slam, its whole `pace` and the floor, so the knock still settles. */
export function readKnockReturnSpeed(
    speed: number,
    share: number,
    pace: number,
) {
    const own = speed > 0 && share > 0 ? speed / share : pace;
    return own * (1 + knockReturnFloor) - speed;
}

/** Moves the knock `drawn` stands off its feet toward `target`, the
 *  knocks its hits throw now, written in place: out and across at once,
 *  as a hit throws it, and back toward its feet by at most `homeMetres`,
 *  whatever way the new knock turns it, so knocks one over another never
 *  snap it home. */
export function followKnock(
    drawn: { x: number; z: number },
    target: { x: number; z: number },
    homeMetres: number,
) {
    const length = measureLength(drawn.x, drawn.z);
    if (length > 1e-9) {
        //  The step's share toward its feet past `homeMetres` stays out.
        const homeX = -drawn.x / length;
        const homeZ = -drawn.z / length;
        const over =
            (target.x - drawn.x) * homeX +
            (target.z - drawn.z) * homeZ -
            homeMetres;
        if (over > 0) {
            drawn.x = target.x - over * homeX;
            drawn.z = target.z - over * homeZ;
            return;
        }
    }
    drawn.x = target.x;
    drawn.z = target.z;
}

/** The share of its seconds a settled knock takes to reach its farthest:
 *  out on the hit's first drawn tick, so the rest is a slow return. */
const settledPeakShare = 0.15;

/** How a hit shows on the heavy and a guardian, which flinch and keep
 *  coming: the stumble the room notes once a window, and the glance of a
 *  hit inside it. */
export enum HeavyKnock {
    Stumble = "stumble",
    Glance = "glance",
}

/** Each heavy knock: the share of a light body's stagger it throws, its
 *  seconds out and home, and the share of its pace the room keeps the
 *  creature at for `hitchSeconds` from the hit. The slowed pace plus the
 *  knock's fastest return stays under its pace, so a hit never draws it
 *  closing faster (`test/creatures/shadeHits.test.ts`). Estimates for the
 *  play check. */
export const heavyKnocks: Readonly<
    Record<
        HeavyKnock,
        {
            share: number;
            seconds: number;
            paceShare: number;
            hitchSeconds: number;
        }
    >
> = {
    [HeavyKnock.Stumble]: {
        share: 0.35,
        seconds: 0.5,
        paceShare: 0.4,
        hitchSeconds: 0.55,
    },
    [HeavyKnock.Glance]: {
        share: 0.08,
        seconds: 0.3,
        paceShare: 0.8,
        hitchSeconds: 0.35,
    },
};

/** `stagger`, a light body's, weighed to the heavy `knock`. */
export function weighKnock(stagger: Stagger, knock: HeavyKnock): Stagger {
    const from =
        stagger.knock === undefined ? 1 : heavyKnocks[stagger.knock].share;
    return {
        ...stagger,
        metres: (stagger.metres / from) * heavyKnocks[knock].share,
        knock,
    };
}

/** Seconds the heavy's and a guardian's stumble shows its hit clip: the
 *  recoil's first half, before the page blends it into the stride, so
 *  the creature flinches and keeps coming. The room ends its note then,
 *  and its zones and every page walk it on. An estimate for the play
 *  check. */
export const heavyFlinchSeconds = 0.4;

/** How hurt a creature with `current` of `maximum` health reads. */
export function readWoundTier(current: number, maximum: number): WoundTier {
    if (maximum <= 0 || current * 3 > maximum * 2) return WoundTier.Whole;
    if (current * 3 > maximum) return WoundTier.Torn;
    return WoundTier.Failing;
}

/** The share of its health a hit takes to check a creature's advance,
 *  and to check it longer; a weak spot counts from a lower share and
 *  counts one step heavier. */
const flinchShare = 0.25;
export const flinchHeavyShare = 0.5;
const flinchWeakSpotShare = 0.15;
/** Seconds a flinch holds a creature, light and heavy. */
export const flinchSeconds = 0.3;
const flinchHeavySeconds = 0.6;

/** Seconds a hit that took `taken` of `maximum` health holds a creature
 *  where it stands, 0 for none. A breaker shrugs off a revolver. */
export function readFlinchSeconds(
    taken: number,
    maximum: number,
    isWeak: boolean,
) {
    const share = maximum > 0 ? taken / maximum : 0;
    const step =
        share >= flinchHeavyShare
            ? 2
            : share >= flinchShare
              ? 1
              : isWeak && share >= flinchWeakSpotShare
                ? 0
                : -1;
    const weighed = Math.min(2, step + (isWeak ? 1 : 0));
    return weighed >= 2 ? flinchHeavySeconds : weighed >= 1 ? flinchSeconds : 0;
}

/** Seconds after a flinch starts before another can: a revolver's six in
 *  a row never pins a shade in place. */
export const flinchRestSeconds = 1.2;

/** How a creature's wind-up takes a hit, by its kind: a common's tell
 *  breaks on any hit, a thrower's on a heavy one once a throw, and every
 *  other blow by the flinch's shares. */
enum BlowBreakRule {
    AnyHit = "any-hit",
    HeavyOnce = "heavy-once",
    Flinch = "flinch",
}

/** Each kind's rule; a kind left out breaks by the flinch. */
const blowBreakRules: Partial<Record<ShadeKind, BlowBreakRule>> = {
    [ShadeKind.Shade]: BlowBreakRule.AnyHit,
    [ShadeKind.Caster]: BlowBreakRule.HeavyOnce,
};

/** The share of its health a body hit takes to break a thrower's throw:
 *  the flinch's own, so a heavy hit means one thing on every kind. */
const throwBreakShare = flinchShare;

/** What `readHitReaction` reads of a hit and the creature it struck. */
export interface HitReactionOptions {
    kind: ShadeKind;
    /** The health the hit took, and the most the creature has. */
    taken: number;
    maximum: number;
    isWeakSpot: boolean;
    /** Whether its blow winds up as the hit lands. */
    isWindingUp: boolean;
    /** Whether the rest after its last flinch still runs. */
    isResting: boolean;
    /** Whether a hit broke its last throw and the next has not ended. */
    isBraced: boolean;
}

/** What the room does with a hit: whether it ends the creature's wind-up
 *  or checks its advance, the seconds it holds it, whether it pushes a
 *  common back out of its tell, whether the creature is braced after it,
 *  and whether the flinch's rest starts. */
export interface HitReaction {
    isBroken: boolean;
    holdSeconds: number;
    isPushedBack: boolean;
    isBraced: boolean;
    startsRest: boolean;
}

/** The room's one rule for a hit on a creature of the night. A common's
 *  tell breaks on any hit, which pushes it back. A thrower's throw breaks
 *  on a head hit or a quarter of its health, at any moment of its
 *  wind-up, and braces it, so its next throw goes through every hit; a
 *  kill stops any throw, since the engine ends a dead caster's cast. Every
 *  other hit flinches by `readFlinchSeconds`, once a rest. */
export function readHitReaction({
    kind,
    taken,
    maximum,
    isWeakSpot: isWeak,
    isWindingUp,
    isResting,
    isBraced,
}: HitReactionOptions): HitReaction {
    const rule = blowBreakRules[kind] ?? BlowBreakRule.Flinch;
    const none = {
        isBroken: false,
        holdSeconds: 0,
        isPushedBack: false,
        isBraced,
        startsRest: false,
    };
    if (isWindingUp && rule === BlowBreakRule.AnyHit)
        return taken > 0
            ? {
                  isBroken: true,
                  holdSeconds: pushBackHoldSeconds,
                  isPushedBack: true,
                  isBraced,
                  startsRest: false,
              }
            : none;
    const seconds = readFlinchSeconds(taken, maximum, isWeak);
    if (isWindingUp && rule === BlowBreakRule.HeavyOnce) {
        const isHeavy =
            taken > 0 && (isWeak || taken >= maximum * throwBreakShare);
        if (!isHeavy || isBraced) return none;
        return {
            isBroken: true,
            holdSeconds: Math.max(seconds, flinchSeconds),
            isPushedBack: false,
            isBraced: true,
            startsRest: true,
        };
    }
    if (seconds <= 0 || isResting) return none;
    return {
        isBroken: true,
        holdSeconds: seconds,
        isPushedBack: false,
        isBraced,
        startsRest: true,
    };
}

/** Seconds a common stands after a hit pushed it out of its tell, so its
 *  turn passes on and it does not run straight back in. */
export const pushBackHoldSeconds = 0.3;

/** Whether the zone a hit names on a creature of `kind` is a weak spot. */
export function isWeakSpotZone(kind: ShadeKind, zone: string | null) {
    if (zone === null) return false;
    const named = readHitZones(kind).find((each) => each.name === zone);
    return named !== undefined && isWeakSpot(named);
}

/** Seconds from a heavy-bodied creature's stumble before a hit can stumble
 *  it again: a hit inside them glances, slowing it less, so steady fire
 *  never pins it. One player's steady start revolver keeps a heavy at
 *  about four fifths of its pace. An estimate for the play check. */
export const heavyStumbleSeconds = 2.4;

/** Seconds the common's, the runner's and the thrower's hit clips last,
 *  each side's, as their files hold them (`test/creatures/ashenKinds.test.ts`
 *  reads them). A full-body play holds it still for that long. */
export const recordedHitClipSeconds = 0.5;

/** Seconds before a hit can recoil a creature again or slow a common
 *  again. A faster hit still knocks it and lights its embers. */
export const recoilRestSeconds = 0.8;

/** A common Ashen's answer to an ordinary hit, and how far its sounds carry. */
export const commonReaction = {
    paceShare: 0.4,
    holdSeconds: 0.2,
    easeSeconds: 0.2,
    hurtRestSeconds: 1.8,
    breathReach: 20,
    arrivalVolume: 0.15,
    arrivalFull: 3,
    arrivalReach: 40,
    arrivalRestSeconds: 0.8,
} as const;

/** Mean pace over one room step starting `age` seconds into the slow.
 *  Count the flat part and the area under the ease separately, so even
 *  a step across either end loses exactly its share of the distance. */
export function readCommonPace(age: number, seconds: number) {
    const { holdSeconds, easeSeconds, paceShare } = commonReaction;
    if (age >= holdSeconds + easeSeconds || seconds <= 0) return 1;
    const held = Math.max(0, Math.min(seconds, holdSeconds - age));
    const from = Math.max(0, age - holdSeconds);
    const to = Math.min(easeSeconds, Math.max(0, age + seconds - holdSeconds));
    const eased = (to - from) * (1 - (from + to) / (2 * easeSeconds));
    return 1 - ((1 - paceShare) * (held + eased)) / seconds;
}
