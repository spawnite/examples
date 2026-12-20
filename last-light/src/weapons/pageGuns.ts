import { type Entity, type World } from "@spawnite/engine";
import { readGameSeconds, readSecondsUntil } from "@spawnite/engine/core";
import type { Vector3 } from "three";
import { isGunId, WeaponId, weaponIds } from "./arms";
import { GunPoseTrait, isGunDrawnAt } from "./gunPoses";
import { createHand, type HandSettleOptions, type GunHand } from "./hand";
import { useGunPage } from "./gunStore";
import type { GunPose } from "./gunActions";
import { findItemInHand } from "@spawnite/engine/inventory";

//  What the page's guns share between the trigger and the drawn guns: the
//  local player's hands, each character's last shot, which flashes its muzzle and runs its bolt, and
//  each drawn gun's muzzle, where a shot leaves. On the page alone; the
//  room never reads it.

/** The page's clock in seconds, which every hand's time is on: the
 *  frames' own seconds, which the trigger adds each frame, so a held or a
 *  recorded session's frames run the cycles, the reloads and the kicks at
 *  the game's pace, as the wall's clock would not. */
let pageSeconds = 0;

export function readPageSeconds() {
    return pageSeconds;
}

/** Moves the page's clock on by a frame's `seconds`. */
export function advancePageSeconds(seconds: number) {
    pageSeconds += Math.max(0, seconds);
}

const handsByWorld = new WeakMap<World, Record<WeaponId, GunHand>>();

/** The local player's hands in `world`, one per gun, made empty on the
 *  first read. */
export function readHands(world: World): Record<WeaponId, GunHand> {
    let hands = handsByWorld.get(world);
    if (!hands) {
        hands = Object.fromEntries(
            weaponIds.map((gun) => [gun, createHand(gun)]),
        ) as Record<WeaponId, GunHand>;
        handsByWorld.set(world, hands);
    }
    return hands;
}

/** One character's last shot: which gun, and when on the page's clock. */
export interface GunShot {
    gun: WeaponId;
    at: number;
}

const shots = new Map<Entity, GunShot>();

/** Notes a shot of `gun` from `character` at `at`, which its drawn gun
 *  flashes and cycles from. */
export function markGunShot(character: Entity, gun: WeaponId, at: number) {
    shots.set(character, { gun, at });
}

/** `character`'s last shot, or undefined. */
export function readGunShot(character: Entity) {
    return shots.get(character);
}

const barrels = new Map<Entity, Vector3>();

/** Keeps `barrel`, the tip of `character`'s drawn barrel as its gun stands
 *  this frame, kick and sway included, which its drawn gun writes each
 *  frame, or forgets it with null. */
export function keepBarrel(character: Entity, barrel: Vector3 | null) {
    if (barrel) barrels.set(character, barrel);
    else barrels.delete(character);
}

/** Writes the tip of `character`'s drawn barrel in the world into `out`,
 *  where its flash rides and its tracer starts; null where no gun of its
 *  is drawn. A shot still leaves from `readShotOrigin`'s point, which no
 *  kick or sway moves. */
export function findBarrel(character: Entity, out: Vector3) {
    const barrel = barrels.get(character);
    return barrel ? out.copy(barrel) : null;
}

const barrelWays = new Map<Entity, Vector3>();

/** Keeps `way`, the way `character`'s drawn barrel points as its gun
 *  stands this frame, kick and sway included, beside its tip, or forgets it
 *  with null. */
export function keepBarrelWay(character: Entity, way: Vector3 | null) {
    if (way) barrelWays.set(character, way);
    else barrelWays.delete(character);
}

/** Writes the way `character`'s drawn barrel points into `out`, which its
 *  flash and the flash's light turn with each frame; null where no gun of
 *  its is drawn, where the flash points along the shot. */
export function findBarrelDirection(character: Entity, out: Vector3) {
    const way = barrelWays.get(character);
    return way ? out.copy(way) : null;
}

/** Writes a drawn barrel's `tip`, at `muzzle` in the gun's axes, and the
 *  `way` it points, down the gun's -z as every gun file's barrel runs,
 *  from the gun standing at `pose` in the world. */
export function placeBarrel(
    { tip, way }: { tip: Vector3; way: Vector3 },
    pose: GunPose,
    muzzle: readonly [number, number, number],
) {
    tip.set(...muzzle)
        .applyQuaternion(pose.quaternion)
        .add(pose.position);
    way.set(0, 0, -1).applyQuaternion(pose.quaternion);
}

/** Takes the room's count of `hand`'s gun, `counted`, into the hand at
 *  once on the first frame the room's record holds it with nothing in
 *  flight, rather than after the settle's wait, and adds the gun to
 *  `taken`. Answers whether the hand holds the room's count: the gun's
 *  rounds the card may show. */
export function takeFirstCount(
    hand: GunHand,
    taken: Set<WeaponId>,
    {
        counted,
        countedKind,
        isInFlight,
    }: Pick<HandSettleOptions, "countedKind" | "isInFlight"> & {
        counted: number | undefined;
    },
) {
    if (taken.has(hand.gun)) return true;
    if (counted === undefined || isInFlight) return false;
    hand.loaded = counted;
    hand.kind = countedKind ?? hand.kind;
    taken.add(hand.gun);
    return true;
}

//  The game seconds of the tick the page steps next as it last saw its
//  drawn gun change, by world.
const pickedAt = new WeakMap<World, number>();

/** Takes the drawn gun from the hotbar's item in hand on the player's
 *  page, its predicted selection: a gun there is drawn, and anything else
 *  puts the drawn one away. The gun put away stops its reload, as a refit
 *  at the bench that takes it does.
 *  Answers whether the drawn gun changed. */
export function followItemInHand(world: World, character: Entity) {
    const item = findItemInHand(character)?.item;
    const next = item && isGunId(item) ? item : null;
    const { drawn } = useGunPage.getState();
    if (next === drawn) return false;
    pickedAt.set(world, readGameSeconds(world));
    if (drawn !== null) readHands(world)[drawn].reload = null;
    useGunPage.setState({ drawn: next });
    return true;
}

/** Whether the local player's `gun` fires on the tick the page steps
 *  next, the tick a shot sent now names: the room's pose of it drawn at
 *  that tick, as `isGunDrawnAt` reads it for the room's rule too. The
 *  record is the room's, streamed, so the page reads it only once the
 *  stream has reached the tick the page last saw its drawn gun change
 *  on: an older record of the same gun, from before a swap away and
 *  back, is not this draw's. */
export function isDrawnOnPage(world: World, character: Entity, gun: WeaponId) {
    const picked = pickedAt.get(world);
    if (
        picked !== undefined &&
        readSecondsUntil(character, GunPoseTrait, picked) > 0
    )
        return false;
    return isGunDrawnAt(
        character.get(GunPoseTrait),
        gun,
        readGameSeconds(world),
    );
}
