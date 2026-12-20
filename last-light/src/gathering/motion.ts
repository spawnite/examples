import type { Entity, World } from "@spawnite/engine";
import { treeFallSeconds } from "./kinds";

//  What a page heard of each node's hits, for its look to move by: when
//  the last hit landed, when the felling one did, and the way the tree
//  falls. A page's own, on the canvas's clock, which the devtools hold with
//  the world, so a paused or stepped session holds the fall too; the room
//  keeps none. Kept per world, since a world made after another reuses
//  its entity numbers.

/** A node's last hit and fall, as this page heard them. */
export interface NodeMotion {
    /** Canvas seconds the last hit landed at. */
    hitAtSeconds: number;
    /** Canvas seconds the felling hit landed at; -1 while it stands. */
    felledAtSeconds: number;
    /** Canvas seconds the player's own felling blow landed at on this
     *  page, which leans the tree away until the room's felling comes, or -1
     *  where none waits. */
    heldAtSeconds: number;
    /** The tree's tilt as this hit landed, the way its top leaned times
     *  the radians, which settles from there along its own way while the
     *  hit moves the tree along its fall, so a new hit, from any side,
     *  never jumps the drawn tree. */
    leanFromX: number;
    leanFromZ: number;
    /** The way the tree falls on the ground, a unit vector away from its
     *  chopper. */
    fallX: number;
    fallZ: number;
    /** Whether this page played the felling's landing, so a view that
     *  mounts again, back within sight, does not play it twice. */
    isLanded: boolean;
}

//  By the node's entity, a number at run time, which a WeakMap refuses,
//  inside a WeakMap by world, which goes with its world.
const motions = new WeakMap<World, Map<Entity, NodeMotion>>();

/** What this page heard of `node`'s hits in `world`; none where it heard
 *  none. */
export function readNodeMotion(
    world: World,
    node: Entity,
): NodeMotion | undefined {
    return motions.get(world)?.get(node);
}

/** Notes a hit on `node` in `world` this page heard at `nowSeconds`, the
 *  canvas's: `health` 0 for the one that fells it. */
export function noteNodeHit(
    world: World,
    node: Entity,
    hit: { health: number; fallX: number; fallZ: number },
    nowSeconds: number,
) {
    writeMotion(world, node, {
        hitAtSeconds: nowSeconds,
        felledAtSeconds: hit.health === 0 ? nowSeconds : -1,
        heldAtSeconds: -1,
        ...readHeardTilt(world, node, nowSeconds),
        fallX: hit.fallX,
        fallZ: hit.fallZ,
        isLanded: false,
    });
}

/** Notes the player's own blow that this page expects to fell `node`, at
 *  his drawn strike: the tree leans away and holds there until the room's
 *  felling hit starts the fall from that lean, so the blow and the fall
 *  read as one motion. Only the room's hit fells it. */
export function noteFellingStrike(
    world: World,
    node: Entity,
    fall: { fallX: number; fallZ: number },
    nowSeconds: number,
) {
    writeMotion(world, node, {
        hitAtSeconds: nowSeconds,
        felledAtSeconds: -1,
        heldAtSeconds: nowSeconds,
        ...readHeardTilt(world, node, nowSeconds),
        fallX: fall.fallX,
        fallZ: fall.fallZ,
        isLanded: false,
    });
}

function writeMotion(world: World, node: Entity, motion: NodeMotion) {
    let heard = motions.get(world);
    if (!heard) {
        heard = new Map();
        motions.set(world, heard);
    }
    heard.set(node, motion);
}

function readHeardTilt(world: World, node: Entity, nowSeconds: number) {
    const heard = motions.get(world)?.get(node);
    //  A tree hit after it fell stands again, renewed by a dawn: it starts
    //  upright.
    if (heard && heard.felledAtSeconds >= 0)
        return { leanFromX: 0, leanFromZ: 0 };
    const tilt = readTilt(heard, nowSeconds);
    return { leanFromX: tilt.x, leanFromZ: tilt.z };
}

/** Radians a hit shakes a tree at most, the seconds the shake rings, and
 *  its rate: a struck trunk starts from rest at its full speed, so the
 *  shake peaks 30 mrad, 1.7 degrees, about 35 ms after the blow and is
 *  still within 0.45 s, before the next stroke's swing. An estimate for
 *  the play check, read against the shoulder camera. */
export const hitShake = { radians: 0.048, seconds: 0.45, rate: 34 };
/** The lean of the player's own felling blow: radians away from him, the
 *  seconds it takes to lean there, the most it holds for the room's
 *  felling, past any round trip a player keeps playing at, and the
 *  seconds it then takes to stand again. Estimates for the play check. */
export const fellingLean = {
    radians: 0.04,
    riseSeconds: 0.12,
    holdSeconds: 1,
    releaseSeconds: 0.3,
};
/** Seconds a lean a new hit took over settles back over. */
const settleSeconds = 0.15;
/** Radians a felled tree lies at, a touch short of flat, as its boughs
 *  prop the trunk. */
const lyingRadians = Math.PI / 2 - 0.06;

/** A tree's tilt: the way its top leans on the ground, times the radians
 *  it leans. */
export interface Tilt {
    x: number;
    z: number;
}

/** The trunk's tilt about its foot at `now`, written into `into`: a hit
 *  rocks it a little along the node's fall, the player's own felling
 *  blow leans it away, and a fall tips it to the ground with gravity's
 *  quickening, as a struck pine goes over. Each starts from the tilt the
 *  tree stood at as it began, which settles or turns into it. */
export function readTilt(
    motion: NodeMotion | undefined,
    now: number,
    into: Tilt = { x: 0, z: 0 },
): Tilt {
    into.x = 0;
    into.z = 0;
    if (!motion) return into;
    const { leanFromX, leanFromZ, fallX, fallZ } = motion;
    if (motion.felledAtSeconds >= 0) {
        const share = clamp01((now - motion.felledAtSeconds) / treeFallSeconds);
        const fallen = share * share;
        into.x = leanFromX * (1 - fallen) + fallen * lyingRadians * fallX;
        into.z = leanFromZ * (1 - fallen) + fallen * lyingRadians * fallZ;
        return into;
    }
    const since = now - motion.hitAtSeconds;
    if (since < 0) return into;
    const settled = Math.exp(-since / settleSeconds);
    const along = readShake(since) + readHeldLean(motion, now);
    into.x = leanFromX * settled + along * fallX;
    into.z = leanFromZ * settled + along * fallZ;
    return into;
}

//  Written in place by `readLean`.
const leanTilt: Tilt = { x: 0, z: 0 };

/** Radians the trunk leans at `now` along the way the node falls: its
 *  tilt, read along the fall. */
export function readLean(motion: NodeMotion | undefined, now: number) {
    if (!motion) return 0;
    readTilt(motion, now, leanTilt);
    return leanTilt.x * motion.fallX + leanTilt.z * motion.fallZ;
}

function readShake(since: number) {
    if (since > hitShake.seconds) return 0;
    return (
        hitShake.radians *
        Math.sin(since * hitShake.rate) *
        Math.exp((-since * 5) / hitShake.seconds)
    );
}

/** The held lean's share of `fellingLean.radians` at `now`, eased in,
 *  held, then eased out. */
function readHeldLean(motion: NodeMotion, now: number) {
    if (motion.heldAtSeconds < 0) return 0;
    const since = now - motion.heldAtSeconds;
    const { radians, riseSeconds, holdSeconds, releaseSeconds } = fellingLean;
    const rise = easeInOut(clamp01(since / riseSeconds));
    const release = easeInOut(clamp01((since - holdSeconds) / releaseSeconds));
    return radians * rise * (1 - release);
}

function clamp01(value: number) {
    return Math.min(1, Math.max(0, value));
}

function easeInOut(share: number) {
    return share * share * (3 - 2 * share);
}

/** Marks `node`'s felling landed on this page; false where there is no
 *  felling to land or it landed already, so a landing plays once. */
export function takeLanding(world: World, node: Entity): boolean {
    const motion = motions.get(world)?.get(node);
    if (!motion || motion.felledAtSeconds < 0 || motion.isLanded) return false;
    motion.isLanded = true;
    return true;
}

/** The player's own swing a page answered early, at his drawn strike
 *  mark: the node and the swing's starting game seconds, which the room's hit
 *  carries even where a rate change moves the strike's landing tick. */
export interface EarlyHit {
    node: Entity;
    swingStartAtSeconds: number;
}

//  The early answers the room's hits have not confirmed yet, per world,
//  by each swing's starting game seconds.
const earlyHits = new WeakMap<World, Map<number, Entity>>();

/** Notes that this page answered `hit` early. */
export function noteEarlyHit(world: World, hit: EarlyHit) {
    let held = earlyHits.get(world);
    if (!held) {
        held = new Map();
        earlyHits.set(world, held);
    }
    held.set(hit.swingStartAtSeconds, hit.node);
}

/** Takes the early answer to the player's own hit on `hit.node` that the
 *  room identifies by `hit.swingStartAtSeconds`: true where this page answered that
 *  swing early, so it does not answer it twice. The room's hits reach the
 *  page in swing order, so an answer to an earlier swing than this hit's was
 *  never confirmed, as for a swing refused at its strike, and lapses. */
export function takeEarlyHit(world: World, hit: EarlyHit) {
    const held = earlyHits.get(world);
    if (!held) return false;
    for (const atSeconds of held.keys())
        if (atSeconds < hit.swingStartAtSeconds) held.delete(atSeconds);
    if (held.get(hit.swingStartAtSeconds) !== hit.node) return false;
    held.delete(hit.swingStartAtSeconds);
    return true;
}
