import {
    AbilitiesTrait,
    AbilityKind,
    cancelCast,
    CastingTrait,
    defineAbility,
    measureAbilityReach,
    nameAbilityCooldown,
    ProjectileAim,
    readCastProgress,
    startCast,
    type CastRefusalReason,
} from "@spawnite/engine/abilities";
import {
    findCooldown,
    readCooldownRemainingSeconds,
} from "@spawnite/engine/cooldowns";
import {
    createQuery,
    defineTrait,
    findEntityWorld,
    isLocallyControlled,
    readEach,
    readField,
    readRoomSeconds,
    readSecondsUntil,
    readTickRate,
    Refusal,
    setTrait,
    addLinearVelocity,
    CharacterControllerTrait,
    TransformTrait,
    StatsTrait,
    type AuthoritativeStep,
    type Entity,
    type ReadonlyQuaternion,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { keeperCapsule } from "../movement/keeperBody";
import {
    blowDamage,
    blowLever,
    blowSeconds,
    brandFlight,
    guardianSlam,
    heartSlam,
    commonPlant,
    readBlowLever,
    readCommonBeat,
    type BlowSeconds,
} from "./table";
import { pineBossBlow } from "../pine/bossRules";

//  A creature's blow, the Deep's and a siege's alike: the engine's cast, a
//  melee blow for the common and the heavy and the thrower's brand, a
//  projectile, so every page reads its wind-up from the cast the room
//  streams, a page that joins mid-tell included, and the player it is
//  aimed at counts it on the page's own clock, to the last tick a step out
//  still dodges it. Each kind's numbers are the night's table's.

/** Metres a creature's chase stops inside its blow's reach, so a player
 *  who steps a little through the tell is still struck. */
export const strikeSlack = 0.3;
/** Seconds of the wind-up every kind's blow clip was cut to: a longer
 *  tell stretches the clip's (`readBlowClipSeconds`). */
export const tellSeconds = 0.5;
/** Seconds a common waits after a blow before its next wind-up. */
export const strikeRestSeconds = blowSeconds.common.rest;
/** Seconds of the strike at the end of a blow clip's wind-up, the drive
 *  of the snout or the hand, which a common plays after its release as its
 *  lunge carries it in, so its body meets the player as the strike does. */
export const commonStrikeSeconds = 1 / 6;
/** Health a common's blow takes, from a character or a home's piece. */
export const shadeDamage = blowDamage.common;
/** The stat a creature's blow's damage scales by, as a percentage over
 *  its own: the lever on the blows of tiers 3 and 4 (N9-04). */
export const blowLeverStat = "ashenBlowLever";
/** Metres a cloak's or a breaker's blow reaches between its body and its
 *  target's, so every such kind strikes from as far off its own side, on a
 *  slope and in a jump alike. */
export const clawRange = 0.8;
/** Metres ahead of the Ashen's middle its throwing hand stands as its blow
 *  lands at the wind-up's end, the overhand throw's, as
 *  `test/creatures/ashen.test.ts` reads it from the clip. */
export const ashenStrikeReach = 0.9;
/** Metres from the strike's landing to a player's middle: a player's body
 *  and 4 cm, so the strike meets the player's thigh rather than passing
 *  it. */
const strikeClearance = keeperCapsule.radius + 0.04;
/** Metres between a player's middle and a common's where its lunge
 *  stops, so its strike lands at a player's body at any scale it is drawn
 *  at. Hunt: Showdown's hellhounds lunge from a gap the same way (the
 *  reference library's creatures folder). */
export const biteStandOff = ashenStrikeReach + strikeClearance;
/** Metres a common's bite reaches between its body and its target's,
 *  judged at its release from where its tell walked it to: the lunge to
 *  2.8 m between the two middles, less a common's 0.35 m body and a
 *  player's. */
export const biteRange = commonPlant.lungeTo - 0.35 - keeperCapsule.radius;

/** A blow's timing and its flat damage, scaled by the lever's stat. */
const readBlowSettings = (seconds: BlowSeconds, damage: number) =>
    ({
        castSeconds: seconds.windUp,
        cooldownSeconds: seconds.rest,
        rooted: false,
        damage: { min: damage, max: damage, stat: blowLeverStat },
    }) as const;

/** The heavy's blow, the breaker's: the tell a player steps out of, then
 *  the strike. It keeps the creature moving through the tell, so it
 *  chases on as it winds up, as the night's design has it. Its name is
 *  the built claw's, which every kind struck with before the kinds had
 *  their own blows, so a replay's casts still name a blow. */
export const heavyClaw = defineAbility("shade-claw", {
    kind: AbilityKind.Melee,
    ...readBlowSettings(blowSeconds.heavy, blowDamage.heavy),
    label: "Claw",
    range: clawRange,
});

/** The common's bite in `ring`, its tell and rest from `commonBeats`. */
const readBiteSettings = (ring: number) => {
    const { tellSeconds: windUp, restSeconds: rest } = readCommonBeat(ring);
    return {
        kind: AbilityKind.Melee,
        ...readBlowSettings({ windUp, rest }, blowDamage.common),
        label: "Bite",
        range: biteRange,
        arcRadians: (commonPlant.arcDegrees * Math.PI) / 180,
    } as const;
};

/** The common's bite in rings 1 and 2: a 1.0 s tell from where it planted,
 *  judged at the release, then the lunge that carries it in. */
export const commonBite = defineAbility("hound-bite", readBiteSettings(1));
/** The common's bite in rings 3 and 4, its tell 0.9 s. An ability's cast
 *  seconds are its own, so each tell is a bite of its own. */
export const commonBiteDeep = defineAbility(
    "hound-bite-deep",
    readBiteSettings(3),
);

/** The bite a common of `ring` strikes with: the one whose tell is its
 *  ring's. */
export const readCommonBite = (ring: number) =>
    readCommonBeat(ring).tellSeconds === commonBiteDeep.settings.castSeconds
        ? commonBiteDeep
        : commonBite;

/** The thrower's brand: a wind-up whose aim is fixed at its start, then a
 *  burning missile flown straight at where its target stood, so a player
 *  who moves after the wind-up starts dodges it, as Left 4 Dead 2's
 *  Spitter's spit is dodged (from memory). */
export const throwerBrand = defineAbility("thrower-brand", {
    kind: AbilityKind.Projectile,
    ...readBlowSettings(blowSeconds.thrower, blowDamage.thrower),
    label: "Brand",
    range: brandFlight.range,
    projectile: { speed: brandFlight.speed, aim: ProjectileAim.CastStart },
});

/** ponytail: a projectile loses its caster's origin when the caster
 *  goes away. Keep the Pine's and the home night's rules on their
 *  brands by name until projectiles retain their caster's origin. */
export const pineThrowerBrand = defineAbility(
    "pine-thrower-brand",
    throwerBrand.settings,
);
/** A home night's thrower's brand, the same throw under a name of its own. */
export const homeThrowerBrand = defineAbility(
    "home-thrower-brand",
    throwerBrand.settings,
);

/** Whether a cast or a hit came from a thrower's brand. */
export const isThrowerBrand = (name: string | null | undefined) =>
    name === throwerBrand.name ||
    name === pineThrowerBrand.name ||
    name === homeThrowerBrand.name;

/** A guardian's slam: the heavy's wind-up, through which it stands
 *  still so its ring stays where it rose, then a strike of every player
 *  within its radius in its sight, as the engine's area ability strikes.
 *  A player reads the tell and steps out of the ring. The heavy's claw
 *  keeps moving; this row alone roots. Its damage takes no lever, so it
 *  is 35 in every band. */
export const guardianSlamBlow = defineAbility("guardian-slam", {
    kind: AbilityKind.Area,
    castSeconds: guardianSlam.windUpSeconds,
    cooldownSeconds: guardianSlam.restSeconds,
    //  The Deep's hunt holds it still through the wind-up
    //  (`readDeepShadeSpeed`): the engine's root cancels a cast whose
    //  caster asks to move, as a chase does each step.
    rooted: false,
    damage: { min: guardianSlam.damage, max: guardianSlam.damage },
    label: "Slam",
    radius: guardianSlam.radius,
});

/** The heart's guardian's slam: a guardian's, at the heart's 50. */
export const heartSlamBlow = defineAbility("heart-slam", {
    ...guardianSlamBlow.settings,
    damage: { min: heartSlam.damage, max: heartSlam.damage },
});

/** The Pine's boss's blow (R3-2): a guardian's slam at the boss's damage
 *  and reach, so the tell a player reads on a fort's guardian is the one
 *  they read here, and a player inside the ward takes nothing. */
export const pineBossSlam = defineAbility("pine-boss-slam", {
    kind: AbilityKind.Area,
    castSeconds: pineBossBlow.windUpSeconds,
    cooldownSeconds: guardianSlam.restSeconds,
    rooted: false,
    damage: { min: pineBossBlow.damage, max: pineBossBlow.damage },
    label: "Slam",
    radius: pineBossBlow.reach,
});

/** Whether `ability` names a guardian's slam, a fort's or the heart's,
 *  through whose wind-up its guardian stands still. */
export const isGuardianSlam = (ability: string | undefined) =>
    ability === guardianSlamBlow.name || ability === heartSlamBlow.name;

/** Every creature's blow and the reach it strikes within, by its name. A
 *  melee blow's reach runs between the two bodies, the brand's and the
 *  slam's between the two middles. */
const blows = new Map(
    [
        { blow: heavyClaw, range: clawRange },
        { blow: commonBite, range: biteRange },
        { blow: commonBiteDeep, range: biteRange },
        { blow: throwerBrand, range: brandFlight.range },
        { blow: pineThrowerBrand, range: brandFlight.range },
        { blow: homeThrowerBrand, range: brandFlight.range },
        { blow: guardianSlamBlow, range: guardianSlam.radius },
        { blow: heartSlamBlow, range: heartSlam.radius },
        { blow: pineBossSlam, range: pineBossBlow.reach },
    ].map((entry) => [entry.blow.name, entry]),
);

/** A creature's blow, as `createClawTraits` grants it: the handle
 *  `defineAbility` gives the bite, the claw, the brand and the slam. */
export type ShadeBlow = typeof heavyClaw;

/** Whether `ability` names a creature's blow: a bite, a claw or a brand. */
export const isShadeBlow = (ability: string) => blows.has(ability);

/** The blow `shade` strikes with, the one its claw traits grant, and its
 *  reach, or undefined for one that strikes nothing. */
function findBlow(shade: Entity) {
    const grant = shade.get(AbilitiesTrait)?.grants[0]?.ability;
    return grant === undefined ? undefined : blows.get(grant);
}

/** The seconds of `shade`'s blow's wind-up and rest, from the blow it
 *  holds, which only the room holds; a common's for one that holds none.
 *  A page reads them by the creature's kind (`readKindBlowSeconds`). */
export function readShadeBlowSeconds(shade: Entity): BlowSeconds {
    const settings = findBlow(shade)?.blow.settings;
    return settings
        ? {
              windUp: settings.castSeconds ?? 0,
              rest: settings.cooldownSeconds,
          }
        : blowSeconds.common;
}

/** Seconds a blow's coil may read early by: the rounding of two stored
 *  game times subtracted, such as 2.2 - 1.8, so the coil starts on its own
 *  tick. */
export const coilBoundarySeconds = 1e-6;

/** Seconds into a blow clip cut to the `tellSeconds` wind-up, at
 *  `seconds` into a blow whose wind-up runs `windUpSeconds`: the wind-up
 *  stretched over the clip's, then the release and the recovery at the
 *  clip's own rate, so a longer tell lands its strike on the release. A
 *  blow that strikes `strikeSeconds` after its release, as a common's
 *  lunge does, plays the clip's coil alone over the wind-up's last
 *  `coilSeconds`, -1 before it while its legs walk on, and its strike from
 *  the release. */
export function readBlowClipSeconds(
    seconds: number,
    windUpSeconds: number,
    strikeSeconds = 0,
    coilSeconds = windUpSeconds,
) {
    if (seconds < 0) return seconds;
    const coil = tellSeconds - strikeSeconds;
    if (seconds >= windUpSeconds) return seconds - windUpSeconds + coil;
    const into = seconds - (windUpSeconds - coilSeconds);
    if (into < -coilBoundarySeconds) return -1;
    return (Math.max(0, into) * coil) / coilSeconds;
}

const blowCooldowns = [...blows.values()].map(({ blow }) =>
    nameAbilityCooldown(blow),
);

/** The cooldown of `shade`'s blow, the one it holds: a creature strikes
 *  with one blow only. Read each step, so it allocates nothing. */
function findBlowCooldown(shade: Entity) {
    for (const key of blowCooldowns) {
        const cooldown = findCooldown(shade, key);
        if (cooldown) return cooldown;
    }
    return undefined;
}

/** Seconds left of `shade`'s rest after its blow, 0 where none runs. */
function readRestLeft(shade: Entity) {
    let left = 0;
    for (const key of blowCooldowns)
        left = Math.max(left, readCooldownRemainingSeconds(shade, key));
    return left;
}

/** Game seconds a creature's rest after its last blow ends at, -1 before its
 *  first: the claw's cooldown, which the engine keeps for the room alone,
 *  written where every page reads it, so a page that first sees the
 *  creature mid-strike plays the strike at the room's moment. */
export const ShadeStrikeTrait = defineTrait("nightShadeStrike", {
    restEndAtSeconds: -1,
});

/** What every creature that strikes carries for its blow: `blow`, the
 *  bite, the claw or the brand, its rest's record, `lever` on its damage
 *  at `tier`, the table's at launch, and no crit, which the engine rolls at 5% for a
 *  caster with no `critChance`, since a blow is the design's flat one. */
export function createClawTraits(
    blow: ShadeBlow,
    tier = 1,
    lever: number = blowLever,
) {
    return [
        AbilitiesTrait({
            grants: [{ ability: blow.name, source: "shade" }],
        }),
        ShadeStrikeTrait,
        StatsTrait({
            critChance: { base: 0, modifiers: [] },
            [blowLeverStat]: {
                base: (readBlowLever(tier, lever) - 1) * 100,
                modifiers: [],
            },
        }),
    ];
}

const strikers = createQuery(ShadeStrikeTrait);

/** Writes each creature's rest after a blow its claw released, once a
 *  blow, the tick after the release: run in the room's step. */
export function noteClawRests(step: AuthoritativeStep) {
    readEach(step.world, strikers, ([strike], entity) => {
        const end = findBlowCooldown(entity)?.endAtSeconds;
        if (end !== undefined && end !== strike.restEndAtSeconds)
            setTrait(step, entity, ShadeStrikeTrait, { restEndAtSeconds: end });
    });
}

/** What `stepClaw` reads of a tick. */
export interface ClawOptions {
    /** What it strikes now, or null. */
    target: Entity | null;
    /** Whether it may wind up on `target` now: its turn among the
     *  creatures round it, and no flinch holding it. */
    mayStrike: boolean;
}

/** Steps `shade`'s claw a tick, from a system before the engine's cast:
 *  cancels a wind-up whose target changed or which may no longer strike,
 *  and asks for one at `target` otherwise, which the engine starts once
 *  the target stands within reach and in sight and the rest ran out.
 *  Answers whether a wind-up started this tick. */
export function stepClaw(
    step: AuthoritativeStep,
    shade: Entity,
    options: ClawOptions,
) {
    return tryClaw(step, shade, options) === ClawAttempt.Started;
}

export enum ClawAttempt {
    Started = "started",
    Skipped = "skipped",
}

/** Keeps the cast's refusal for hunts that need to know what blocked the blow. */
export function tryClaw(
    step: AuthoritativeStep,
    shade: Entity,
    { target, mayStrike }: ClawOptions,
): ClawAttempt | CastRefusalReason {
    if (shade.has(CastingTrait)) {
        //  The Pine's boss's slam, once begun, lands round its centre
        //  whoever its target is by then, and the ward's hit rule spares
        //  each player inside the ward as it lands.
        const isTargetKept =
            readField(shade, CastingTrait, "target") === target ||
            readField(shade, CastingTrait, "ability") === pineBossSlam.name;
        if (!isTargetKept || !mayStrike) cancelCast(step, shade);
        return ClawAttempt.Skipped;
    }
    const found = findBlow(shade);
    if (!target || !mayStrike || !found) return ClawAttempt.Skipped;
    //  The engine starts an area ability at any distance, as it needs no
    //  target, so a slam waits until its target stands in its ring.
    if (
        found.blow.settings.kind === AbilityKind.Area &&
        !isInClawReach(shade, target)
    )
        return Refusal.OutOfRange;
    return (
        startCast(step, shade, found.blow, { target }) ?? ClawAttempt.Started
    );
}

/** Metres a common's lunge carries it at the most: from its plant to
 *  where its strike meets a player at its bite's full reach. */
const lungeMetres = commonPlant.lungeTo - biteStandOff;

/** Carries `shade` on along the way it faces from its bite's release, a real
 *  move on the room, to `biteStandOff` short of `target` and no farther than
 *  `lungeMetres`, so a bite that lands draws its strike at the player's body
 *  and one that misses lunges short or past a side step. Call it on the
 *  release's tick, before the engine's cast judges it from the plant. */
export function lungeAt(
    step: AuthoritativeStep,
    shade: Entity,
    target: Entity,
) {
    const transform = shade.get(TransformTrait);
    const to = target.get(TransformTrait)?.position;
    if (!transform || !to) return false;
    const from = transform.position;
    const way = readWay(transform.rotation, lungeWay);
    const along = (to.x - from.x) * way.x + (to.z - from.z) * way.z;
    const metres = Math.min(lungeMetres, along - biteStandOff);
    if (metres <= 0) return false;
    shoveCreature(step, shade, way.x, way.z, metres);
    return true;
}
const lungeWay = new Vector3();

/** Writes the way a body turned `rotation` faces along the ground into
 *  `out`: down -z at rest, as the engine's bodies face. */
export function readWay(rotation: ReadonlyQuaternion, out: Vector3) {
    out.set(0, 0, -1).applyQuaternion(rotation);
    out.y = 0;
    return out.normalize();
}

//  ponytail: `pushCharacter` refuses a character no player controls, so a
//  creature's shove reads its controller's friction by hand; a push for an
//  NPC would replace this workaround.
/** Shoves `creature` `metres` along `x`, `z` on the room: the engine's
 *  added velocity, which its controller's ground friction decays each
 *  tick, so a shove of `metres` times the friction travels `metres` at any
 *  tick rate. A creature's own velocity, as a player's `pushCharacter`
 *  refuses one. */
export function shoveCreature(
    step: AuthoritativeStep,
    creature: Entity,
    x: number,
    z: number,
    metres: number,
) {
    const length = Math.hypot(x, z);
    if (length === 0 || metres <= 0) return;
    const friction =
        creature.get(CharacterControllerTrait)?.groundFriction ||
        defaultGroundFriction;
    const speed = metres * friction;
    addLinearVelocity(
        step,
        creature,
        shove.set((x / length) * speed, 0, (z / length) * speed),
    );
}
const shove = new Vector3();
/** The engine controller's ground friction, a second's decay. */
const defaultGroundFriction = 8;

/** Whether `target` stands within `shade`'s blow, as the engine measures
 *  it between the two bodies. */
export function isInClawReach(shade: Entity, target: Entity) {
    const found = findBlow(shade);
    return (
        !!found &&
        measureAbilityReach(shade, target, found.blow.settings) <= found.range
    );
}

/** Whether `shade` winds up or rests after its blow: what a turn lasts. */
export function isClawing(shade: Entity) {
    return shade.has(CastingTrait) || readRestLeft(shade) > 0;
}

/** What `measureClawSeconds` reads of a creature's blow on a page. */
export interface ClawClockOptions {
    /** Its wind-up, while the page holds one: the cast's seconds and
     *  release's game seconds, whether it is aimed at the page's own character, and
     *  the seconds to its release as `readCastProgress` counts them. */
    cast: {
        castSeconds: number;
        releaseAtSeconds: number;
        isAimedHere: boolean;
        secondsLeft: number;
    } | null;
    /** Game seconds its rest after its last blow ends at, -1 before its
     *  first. */
    restEndAtSeconds: number;
    /** Seconds of that rest left at the room's newest streamed step. */
    streamedRestLeft: number;
    /** The release's game seconds of the last wind-up the page saw aimed
     *  at its own character, if any. */
    aimedReleaseAtSeconds: number | undefined;
    /** The page's clock when it first read that blow past its release,
     *  where its strike starts: the release itself, or later after a hitch
     *  carried the page past it, so a hitch never skips the bite. */
    aimedStrikeSeconds: number | undefined;
    /** The page's own clock, in game seconds, and its ticks a second. */
    pageSeconds: number;
    tickRate: number;
    /** The blow's wind-up and rest; a common's where left out. */
    blowSeconds?: BlowSeconds;
}

/** Seconds into a creature's blow on a page, from `options`; -1 outside
 *  its wind-up and its rest, and after a cancel, which starts no rest.
 *  On the page of the player it is aimed at, the wind-up and the rest run
 *  on that page's own clock from the release, so the tell ends as the
 *  dodge does and the strike runs straight on, from where the page first
 *  played it after a hitch: the cast held at its
 *  deadline until the room's release landed parked the bite for the page's
 *  lead and the stream's delay. Every other page counts at the room's
 *  newest streamed step. */
export function measureClawSeconds({
    cast,
    restEndAtSeconds,
    streamedRestLeft,
    aimedReleaseAtSeconds,
    aimedStrikeSeconds,
    pageSeconds,
    tickRate,
    blowSeconds: { windUp, rest } = blowSeconds.common,
}: ClawClockOptions) {
    if (cast)
        return cast.isAimedHere
            ? cast.castSeconds +
                  measureSincePageStrike(
                      pageSeconds,
                      cast.releaseAtSeconds,
                      aimedStrikeSeconds,
                  )
            : cast.castSeconds - cast.secondsLeft;
    if (restEndAtSeconds < 0) return -1;
    if (
        aimedReleaseAtSeconds !== undefined &&
        isAimedRest(restEndAtSeconds, aimedReleaseAtSeconds, tickRate, rest)
    ) {
        const seconds =
            windUp +
            measureSincePageStrike(
                pageSeconds,
                aimedReleaseAtSeconds,
                aimedStrikeSeconds,
            );
        return seconds < windUp + rest ? seconds : -1;
    }
    return streamedRestLeft > 0 ? windUp + rest - streamedRestLeft : -1;
}

/** Seconds on the page's clock since a blow's release at
 *  `releaseSeconds`, negative through its wind-up: past the release, from
 *  `strikeSeconds`, where the page first played the strike. */
function measureSincePageStrike(
    pageSeconds: number,
    releaseSeconds: number,
    strikeSeconds: number | undefined,
) {
    const since = pageSeconds - releaseSeconds;
    if (since < 0 || strikeSeconds === undefined) return since;
    return pageSeconds - Math.max(releaseSeconds, strikeSeconds);
}

/** Whether the rest ending at `restEndAtSeconds` follows the blow
 *  released at `aimedReleaseAtSeconds`: a cancelled wind-up leaves the
 *  blow before's, which ends before it, and a later blow's ends at least a
 *  tell past it. Two steps of slack, as a cooldown's end rounds to a step. */
function isAimedRest(
    restEndAtSeconds: number,
    aimedReleaseAtSeconds: number | undefined,
    tickRate: number,
    restSeconds: number,
) {
    if (aimedReleaseAtSeconds === undefined) return false;
    const after = restEndAtSeconds - aimedReleaseAtSeconds;
    return after > 0 && after <= restSeconds + 2 / tickRate;
}

/** Whether a page may forget the blow it remembered as aimed at its own
 *  character, from the same `options` as `measureClawSeconds`: once the
 *  room's rest after it ran out too, so a page that leads the stream
 *  never falls back to the streamed clock mid-strike and plays it again,
 *  or once a later blow's rest replaced it. */
export function isAimedReleaseOver({
    restEndAtSeconds,
    streamedRestLeft,
    aimedReleaseAtSeconds,
    tickRate,
    blowSeconds: { rest } = blowSeconds.common,
}: ClawClockOptions) {
    if (
        aimedReleaseAtSeconds === undefined ||
        restEndAtSeconds <= aimedReleaseAtSeconds
    )
        return false;
    return (
        !isAimedRest(restEndAtSeconds, aimedReleaseAtSeconds, tickRate, rest) ||
        streamedRestLeft <= 0
    );
}

/** A blow a creature aimed at this page's own character: its release's
 *  game seconds, and the page's clock where the page first played its
 *  strike. */
interface AimedBlow {
    releaseAtSeconds: number;
    strikeSeconds: number | undefined;
}
/** The blow each creature last aimed at this page's own character, by
 *  world, so its rest counts on the clock its tell did. An entity is a
 *  number another world reuses, so a map per world: each creature's entry
 *  goes once `isAimedReleaseOver`, and the sweep below drops those of
 *  creatures gone before that. */
const aimedBlowsByWorld = new WeakMap<object, Map<Entity, AimedBlow>>();
/** Seconds after a release its entry outlives any page's lead on the
 *  room, for a creature no page reads again. */
const aimedReleaseKeepSeconds = 60;

/** Keeps `releaseAtSeconds` as `shade`'s last blow aimed at this page in
 *  `aimed`, and drops each kept blow a minute older than `pageSeconds`. */
function keepAimedRelease(
    aimed: Map<Entity, AimedBlow>,
    shade: Entity,
    releaseAtSeconds: number,
    pageSeconds: number,
) {
    const stale = pageSeconds - aimedReleaseKeepSeconds;
    for (const [kept, blow] of aimed)
        if (blow.releaseAtSeconds < stale) aimed.delete(kept);
    if (aimed.get(shade)?.releaseAtSeconds !== releaseAtSeconds)
        aimed.set(shade, { releaseAtSeconds, strikeSeconds: undefined });
}

/** Seconds into `shade`'s blow on a page, as `measureClawSeconds` counts
 *  it, its blow's wind-up and rest `seconds`; -1 outside its wind-up and
 *  its rest. Read in a frame callback. */
export function readClawSeconds(
    shade: Entity,
    seconds: BlowSeconds = readShadeBlowSeconds(shade),
) {
    const progress = readCastProgress(shade);
    const cast = shade.get(CastingTrait);
    const world = findEntityWorld(shade);
    //  ponytail: the engine's cast progress holds at the aimed page's
    //  deadline until the release lands, so this counts the page's clock
    //  past it itself. The engine could move that into readCastProgress.
    const isAimedHere =
        !!cast && cast.target !== null && isLocallyControlled(cast.target);
    const pageSeconds = world ? readRoomSeconds(world) : 0;
    const tickRate = world ? readTickRate(world) : 1;
    let aimed = world ? aimedBlowsByWorld.get(world) : undefined;
    if (world && !aimed) {
        aimed = new Map();
        aimedBlowsByWorld.set(world, aimed);
    }
    if (aimed && cast && isAimedHere)
        keepAimedRelease(aimed, shade, cast.releaseAtSeconds, pageSeconds);
    const blow = aimed?.get(shade);
    if (
        blow &&
        blow.strikeSeconds === undefined &&
        pageSeconds >= blow.releaseAtSeconds
    )
        blow.strikeSeconds = pageSeconds;
    const end = shade.get(ShadeStrikeTrait)?.restEndAtSeconds ?? -1;
    const options: ClawClockOptions = {
        cast:
            progress && cast
                ? {
                      castSeconds: progress.castSeconds,
                      releaseAtSeconds: cast.releaseAtSeconds,
                      isAimedHere,
                      secondsLeft: progress.secondsLeft,
                  }
                : null,
        restEndAtSeconds: end,
        streamedRestLeft:
            end < 0 ? 0 : readSecondsUntil(shade, ShadeStrikeTrait, end),
        aimedReleaseAtSeconds: blow?.releaseAtSeconds,
        aimedStrikeSeconds: blow?.strikeSeconds,
        pageSeconds,
        tickRate,
        blowSeconds: seconds,
    };
    if (!options.cast && isAimedReleaseOver(options)) {
        aimed?.delete(shade);
        options.aimedReleaseAtSeconds = undefined;
        options.aimedStrikeSeconds = undefined;
    }
    return measureClawSeconds(options);
}

/** Seconds into `shade`'s blow in a step, at the step's own tick: through
 *  its wind-up, then on from its release while its rest runs; -1 outside
 *  both, and after a cancel, which starts no rest. */
export function readStepClawSeconds(step: AuthoritativeStep, shade: Entity) {
    const cast = shade.get(CastingTrait);
    if (cast)
        return Math.max(
            0,
            cast.castSeconds - readSecondsUntil(step, cast.releaseAtSeconds),
        );
    const left = readRestLeft(shade);
    //  Most creatures rest from no blow: they read no blow's settings.
    if (left <= 0) return -1;
    const { windUp, rest } = readShadeBlowSeconds(shade);
    return windUp + rest - left;
}
