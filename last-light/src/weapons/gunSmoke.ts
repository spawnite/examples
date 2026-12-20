import { Color, Vector3, type Object3D } from "three";
import type { ParticleHandle, ParticleSpawner } from "@spawnite/engine";
import { WeaponId, readFamily } from "./arms";
import { GunFamily } from "./gunFamily";
import type { GunPose } from "./gunActions";
import type { GunShot } from "./pageGuns";
import {
    gunSmoke as smoke,
    revolverSmoke as revolverPuffs,
} from "../particles/effectFiles";

//  A gun's smoke after its flash: the library's `gun-smoke`, five soft
//  puffs that leave the muzzle slowly along the barrel, slow within a few
//  centimetres, rise and spread to most of a metre, and are gone in 1.3
//  to 2 s, as the Anvil's and Hunt's revolvers leave a cloud that hangs
//  for a second or more in gameplay video. The Division 2 draws its
//  flash, streak and impact separately, with smoke after the flash. The
//  smoke is a cue that gives the shooter away, the same at every quality
//  level, and too thin to hide anyone. The library's smoke is unlit, so its colour follows the
//  look's night share here.

/** The library's smoke, which the scene's `<Particles>` holds. */
export const gunSmoke = smoke;

/** The smoke's grey by day: the library's own, in the working space. */
export const dayGunSmoke = new Color(0.75, 0.74, 0.715);
/** Its colour at night: a dark, faintly blue grey, so an unlit puff never
 *  glows against the night as the day's grey would, yet light enough to
 *  read beside the lantern, where 0.05 read as no smoke. */
export const nightGunSmoke = new Color(0.11, 0.115, 0.13);

//  A revolver throws two puffs of the library's five, so its flip reads
//  clear of its smoke by the time it comes down, as the Anvil's gun shows
//  clear through its recovery. They leave as the gun flips, from
//  the muzzle where the gun stands that frame, so the smoke follows the
//  barrel up as Hunt's revolvers trail it, rather than hanging at the
//  wrist where the level muzzle was (from memory). The rifle keeps its
//  whole cloud at the shot.
/** The revolver's smoke, which the scene's `<Particles>` holds. */
export const revolverSmoke = revolverPuffs;

/** Seconds a revolver's smoke rides its muzzle, past its last puff; its
 *  puffs then stay where each was born. */
export const smokeRideSeconds = 0.2;

/** The barrel's way in the gun's axes. */
const barrelAhead = new Vector3(0, 0, -1);

/** Writes into `out` the smoke's colour at `nightShare`, 0 by day to 1 at
 *  night. */
export function readGunSmokeColor(out: Color, nightShare: number) {
    const share = Math.min(1, Math.max(0, nightShare));
    return out.lerpColors(dayGunSmoke, nightGunSmoke, share);
}

/** What one drawn gun's smoke reads each frame: which gun, where it stands
 *  this frame and its muzzle in its own axes, the object at its drawn
 *  muzzle that a revolver's smoke rides, null before it mounts, its
 *  character's last shot, the look's night share, and the page's seconds
 *  of the shot it last took. */
export interface GunSmokeOptions {
    gun: WeaponId;
    pose: GunPose;
    muzzle: readonly [number, number, number];
    mount: Object3D | null;
    shot: GunShot | undefined;
    nightShare: number;
    takenAt: number;
}

/** Where a drawn gun's smoke starts when its view mounts: its character's
 *  last shot, taken as already seen, so a view that mounts after a shot
 *  puffs none for it, and every shot after the mount puffs once. */
export function readSmokeTakenAtMount(shot: GunShot | undefined) {
    return shot?.at ?? -Infinity;
}

/** What a frame's smoke took: the seconds of the shot it has now taken,
 *  which the next frame passes back, and the smoke a revolver started
 *  riding its muzzle this frame, or null. */
export interface GunSmokeResult {
    takenAt: number;
    ride: ParticleHandle | null;
}

/** Puffs the smoke from a gun's muzzle along its barrel once for each new
 *  shot of a revolver or a rifle, however late its gun is first posed after
 *  it. A revolver's rides its mount, which the caller
 *  stops `smokeRideSeconds` on; with no mount it plays where the muzzle
 *  stands. A shot of another gun is taken with no smoke, so switching back
 *  puffs none. */
export function puffGunSmoke(
    particles: Pick<ParticleSpawner, "spawn" | "follow">,
    { gun, pose, muzzle, mount, shot, nightShare, takenAt }: GunSmokeOptions,
): GunSmokeResult {
    if (!shot || shot.at === takenAt) return { takenAt, ride: null };
    if (shot.gun !== gun) return { takenAt: shot.at, ride: null };
    const color = readGunSmokeColor(new Color(), nightShare);
    const isRevolver = readFamily(gun) === GunFamily.Revolver;
    if (isRevolver && mount)
        return {
            takenAt: shot.at,
            ride: particles.follow(revolverSmoke, mount, { color }),
        };
    particles.spawn(isRevolver ? revolverSmoke : gunSmoke, {
        at: new Vector3(...muzzle)
            .applyQuaternion(pose.quaternion)
            .add(pose.position),
        direction: barrelAhead.clone().applyQuaternion(pose.quaternion),
        color,
    });
    return { takenAt: shot.at, ride: null };
}
