import type {
    ImpactBurst,
    ParticleSpawner,
    SurfaceImpact,
} from "@spawnite/engine";
import { Color, type Vector3Like } from "three";
import { casterEffects } from "../creatures/casterCues";
import { runnerEffects } from "../creatures/runnerTrail";
import { creatureFiles } from "../creatures/kinds";
import { ShadeKind, shadeSurfaces } from "../night/shades";
import {
    commonHitEmbers,
    groundShotDust,
    runnerFlash,
    runnerRings,
    shadeDeathAsh,
    shadeDeathEmbers,
    shadeHitAsh,
    shadeDeathCore,
    shadeHitCore,
    shadeHitEmbers,
    shadeHitFlash,
    shadeWeakSpotCore,
    shadeWoundEmbers,
    shotAsh,
    shotCore,
    shotEmbers,
    shotFlash,
    shotWeakSpotCore,
    wardenEmbers,
} from "./effectFiles";

//  What a creature of the night throws off as it is struck and as it dies,
//  each a library burst recut to a shade: the spark sprite's embers,
//  additive and hot, and flakes of ash that leave it glowing and cool to
//  grey. The colours pass the bloom threshold on purpose, the one
//  thing on a shade that does: a hit and a death are the moments a player
//  must not miss, at noon as at night. A cue under the art rule's parity,
//  so no quality level draws them differently. The scene's `<Particles
//  effects>` holds `shadeEffects`, and its `<Impacts>` plays a shot's hit
//  from `shadeImpacts`.

/** Every effect the creatures play, for a scene's `<Particles effects>`. */
export const shadeEffects = [
    shadeHitEmbers,
    commonHitEmbers,
    shadeHitFlash,
    shadeHitCore,
    shadeWeakSpotCore,
    shadeDeathCore,
    shadeHitAsh,
    shadeDeathEmbers,
    shadeDeathAsh,
    shadeWoundEmbers,
    shotFlash,
    shotCore,
    shotWeakSpotCore,
    shotEmbers,
    shotAsh,
    groundShotDust,
    wardenEmbers,
    ...casterEffects,
    ...runnerEffects,
];

/** A weak spot's gold, against a body hit's orange: Division's yellow for
 *  a weak point, and the shot-sequence reference's. */
const weakSpotGold = new Color(2.2, 1.5, 0.25);
/** Embers a body hit throws, and a weak spot. */
const hitEmbers = 24;
const weakSpotEmbers = 44;
/** The common's embers, fewer and larger than the file's, and the weak
 *  spot's: estimates for the play check. */
const commonEmbers = 14;
const commonWeakSpotEmbers = 22;
/** The ash a hit on an Ashen throws, and a weak spot's. */
const hitAsh = 6;
const weakSpotAsh = 10;
/** The Ashen a hit throws its core and its ash off, and a kill its larger
 *  core: the common, with the runner on its body, the thrower, the heavy
 *  and the guardian. The warden keeps its own tuning, and the watcher,
 *  which no player kills, its fold. */
export const coredKinds: ReadonlySet<ShadeKind> = new Set([
    ShadeKind.Shade,
    ShadeKind.Caster,
    ShadeKind.Breaker,
    ShadeKind.Guardian,
]);

export interface BurstOptions {
    /** How many times larger than the bursts' own body the struck body
     *  is: the shape the embers start in grows, as a heavy's wound is
     *  larger. */
    scale: number;
}

/** Metres tall the body the bursts' embers were tuned on stands, the
 *  height a burst at scale 1 fits. */
const burstBodyHeight = 0.9;

/** How many times `burstBodyHeight` a creature of `kind` stands, drawn at
 *  its scale, which its bursts grow by, and never under 1. */
export function readBurstScale(kind: ShadeKind) {
    const { height, drawScale = 1 } = creatureFiles[kind];
    return Math.max(1, (height * drawScale) / burstBodyHeight);
}

/** What a hit's burst reads of the creature struck. */
export interface HitBurstOptions extends BurstOptions {
    kind: ShadeKind;
    isWeakSpot: boolean;
}

/** The white-hot core's gold on a weak spot, past the flash's own. */
const weakSpotCoreGold = new Color(4.4, 3.2, 0.9);

/** A hit's flash and its embers, gold and fuller on a weak spot; a
 *  common's embers stay round the point struck. An Ashen's adds a white-hot
 *  core in front of the flash and a throw of ash out of the wound. */
function listHitBursts({
    kind,
    scale,
    isWeakSpot,
}: HitBurstOptions): ImpactBurst[] {
    const color = isWeakSpot ? weakSpotGold : undefined;
    const isCommon = kind === ShadeKind.Shade;
    const flash = {
        effect: shadeHitFlash,
        color,
        //  Two flashes stacked read twice as bright on a weak spot.
        count: isWeakSpot ? 2 : 1,
    };
    const embers = {
        effect: isCommon ? commonHitEmbers : shadeHitEmbers,
        color,
        count: isCommon
            ? isWeakSpot
                ? commonWeakSpotEmbers
                : commonEmbers
            : isWeakSpot
              ? weakSpotEmbers
              : hitEmbers,
        scale,
    };
    if (!coredKinds.has(kind)) return [flash, embers];
    return [
        flash,
        isWeakSpot
            ? { effect: shadeWeakSpotCore, color: weakSpotCoreGold, count: 1 }
            : { effect: shadeHitCore, count: 1 },
        embers,
        {
            effect: shadeHitAsh,
            count: isWeakSpot ? weakSpotAsh : hitAsh,
            scale,
        },
    ];
}

/** The hit's flash and its embers at `at`, gold and fuller on a weak
 *  spot, for a hit with no point: a shot's plays
 *  through `shadeImpacts`. */
export function playHitBurst(
    spawner: ParticleSpawner,
    at: Vector3Like,
    options: HitBurstOptions,
) {
    for (const { effect, ...burst } of listHitBursts(options))
        spawner.spawn(effect, { at, ...burst });
}

/** Sparks a shot throws on the body and on a weak spot, and char flakes. */
const shotSparks = { body: 10, weakSpot: 16 };
const shotFlakes = { body: 4, weakSpot: 6 };

/** A shot's mark where it touches a creature of `kind`: a small flash,
 *  its white-hot point, and a tight cone of sparks, with char out of an
 *  Ashen, all from the point, whatever the body's size, so the mark sits
 *  where the shot landed. Gold and fuller on a weak spot. */
function listShotBursts({
    kind,
    isWeakSpot,
}: Omit<HitBurstOptions, "scale">): ImpactBurst[] {
    const color = isWeakSpot ? weakSpotGold : undefined;
    const flash = { effect: shotFlash, color, count: isWeakSpot ? 2 : 1 };
    const sparks = {
        effect: shotEmbers,
        color,
        count: isWeakSpot ? shotSparks.weakSpot : shotSparks.body,
    };
    if (!coredKinds.has(kind)) return [flash, sparks];
    return [
        flash,
        isWeakSpot
            ? { effect: shotWeakSpotCore, color: weakSpotCoreGold, count: 1 }
            : { effect: shotCore, count: 1 },
        sparks,
        {
            effect: shotAsh,
            count: isWeakSpot ? shotFlakes.weakSpot : shotFlakes.body,
        },
    ];
}

/** What a shot plays where it strikes a creature, for the scene's
 *  `<Impacts surfaces>`: each kind's body its shot's mark, its core the
 *  weak spot's gold, in place of the engine's flesh. */
function createShadeImpacts() {
    const surfaces: Record<string, SurfaceImpact> = {};
    for (const kind of Object.values(ShadeKind)) {
        const { body, core } = shadeSurfaces[kind];
        surfaces[body] = {
            bursts: listShotBursts({ kind, isWeakSpot: false }),
        };
        if (core)
            surfaces[core] = {
                bursts: listShotBursts({ kind, isWeakSpot: true }),
            };
    }
    return surfaces;
}

/** Each creature's surfaces' impacts, which the scene's `<Impacts>`
 *  plays. */
export const shadeImpacts = createShadeImpacts();

/** The death's flash, the kill's larger white-hot core on a `kind` the
 *  hit throws its core off, its embers pouring up and its body's shreds
 *  at `at`, the point the killing shot struck. */
export function playDeathBurst(
    spawner: ParticleSpawner,
    at: Vector3Like,
    { kind, scale, color }: BurstOptions & { kind: ShadeKind; color?: Color },
) {
    spawner.spawn(shadeHitFlash, { at, count: 2, color });
    if (coredKinds.has(kind)) spawner.spawn(shadeDeathCore, { at, color });
    spawner.spawn(shadeDeathEmbers, { at, scale, color });
    spawner.spawn(shadeDeathAsh, { at, scale });
}

/** The runner's green, past the bloom's threshold as the hit's flash is. */
const runnerGreen = new Color(0.9, 3.2, 0.08);

/** The runner's burst at the lantern, at `at` on the ground where it
 *  stood, `toPostMetres` from the lantern's post: a large green flash,
 *  `runnerFlash`, green embers pouring up as a death's do, its body's
 *  shreds, and the first of its rings that passes the post by
 *  `ringPastPost`, spreading flat over the ground. */
export function playRunnerBurst(
    spawner: ParticleSpawner,
    at: Vector3Like,
    toPostMetres = 0,
) {
    const chest = { x: at.x, y: at.y + 1.2, z: at.z };
    spawner.spawn(runnerFlash, { at: chest });
    spawner.spawn(shadeDeathEmbers, {
        at: chest,
        scale: 1.6,
        color: runnerGreen,
    });
    spawner.spawn(shadeDeathAsh, { at: chest, scale: 1.3 });
    const ring =
        runnerRings.find(({ reach }) => reach >= toPostMetres + ringPastPost) ??
        runnerRings[runnerRings.length - 1];
    spawner.spawn(ring.effect, {
        at: { x: at.x, y: at.y + runnerRingLift, z: at.z },
    });
}

/** Metres past the post a ring's slowest spark goes, so it reads through
 *  the post's own girth. */
export const ringPastPost = 0.25;

/** Metres over its feet the runner's ring spreads, past the grass, which
 *  stands about 0.4 m and hid a ring on the ground at night. */
export const runnerRingLift = 0.35;

/** A few embers dripping from a wound at `at`. */
export function playWoundDrip(
    spawner: ParticleSpawner,
    at: Vector3Like,
    { scale }: BurstOptions,
) {
    spawner.spawn(shadeWoundEmbers, { at, scale });
}
