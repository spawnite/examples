import type { useWorld, Entity } from "@spawnite/engine";
import { type Vector3Like, Vector3 } from "three";
import { readLanternLights, type LanternLight } from "../../night/lanterns";
import { forEachLitLamp } from "../../night/light";
import { clamp } from "./shadeHerdMath";
import type { Drawn } from "./shadeHerdDrawn";
import { turnRadians } from "./shadeHerdMotions";

/** Metres a watcher turns its head to a player with a lit lamp within,
 *  the seconds it holds one before it may turn to another, and the
 *  radians a second its head turns. */
const watchReach = 25;
const watchHoldSeconds = 3;
const lookRadiansPerSecond = 1.6;

/** Every lit carried lamp this frame, by its character. */
const lamps: { character: Entity; x: number; z: number }[] = [];

export function readLamps(world: ReturnType<typeof useWorld>) {
    lamps.length = 0;
    forEachLitLamp(world, (character, at) =>
        lamps.push({ character, x: at.x, z: at.z }),
    );
}

/** Turns a watcher's head to the nearest player with a lit lamp within
 *  `watchReach`, holding each one at least `watchHoldSeconds`, each
 *  watcher on its own timing; read from the players' places and lamps the
 *  page holds, so no field of the room's says where it looks. */
export function watch(drawn: Drawn, seconds: number) {
    if (drawn.dying >= 0 || drawn.gone >= 0) return;
    drawn.watchedSeconds += seconds;
    const held = lamps.find(({ character }) => character === drawn.watched);
    const isHeld =
        held &&
        Math.hypot(held.x - drawn.feet.x, held.z - drawn.feet.z) <= watchReach;
    //  Its own timing: each watcher's seed stretches its hold.
    if (!isHeld || drawn.watchedSeconds > watchHoldSeconds * (1 + drawn.seed)) {
        let nearest: (typeof lamps)[number] | undefined;
        let nearestAway = watchReach;
        for (const lamp of lamps) {
            const away = Math.hypot(
                lamp.x - drawn.feet.x,
                lamp.z - drawn.feet.z,
            );
            if (away <= nearestAway) {
                nearest = lamp;
                nearestAway = away;
            }
        }
        if ((nearest?.character ?? null) !== drawn.watched) {
            drawn.watched = nearest?.character ?? null;
            drawn.watchedSeconds = 0;
        }
    }
    const target = lamps.find(({ character }) => character === drawn.watched);
    let aim = 0;
    if (target) {
        //  The angle to it from the heading, toward its own +x positive,
        //  as `watcher.py`'s turn sweeps from its -x to its +x.
        const dx = target.x - drawn.feet.x;
        const dz = target.z - drawn.feet.z;
        const c = Math.cos(drawn.heading);
        const s = Math.sin(drawn.heading);
        const across = dx * c - dz * s;
        const ahead = -dx * s - dz * c;
        aim = clamp(Math.atan2(across, ahead), -turnRadians, turnRadians);
    }
    const step = lookRadiansPerSecond * seconds;
    drawn.lookRadians += clamp(aim - drawn.lookRadians, -step, step);
}

/** The resin lights a page holds this frame, read once a frame into
 *  scratch: each lit lantern's flame, then each lit carried lamp, where
 *  each burns. */
const frameLights: { x: number; y: number; z: number }[] = [];
const lanternsScratch: LanternLight[] = [];

/** Metres over its feet a lantern's flame burns, and a carried lamp's. */
const lanternFlame = 1.2;
const lampFlame = 1;

export function readFrameLights(world: ReturnType<typeof useWorld>) {
    let count = 0;
    const write = (x: number, y: number, z: number) => {
        const light = frameLights[count] ?? { x: 0, y: 0, z: 0 };
        frameLights[count++] = light;
        light.x = x;
        light.y = y;
        light.z = z;
    };
    for (const light of readLanternLights(world, lanternsScratch))
        if (light.isLit) write(light.x, light.y + lanternFlame, light.z);
    forEachLitLamp(world, (_, at) => write(at.x, at.y + lampFlame, at.z));
    frameLights.length = count;
}

/** The eyes of a watcher return a light's glow only within this cone of
 *  the line back to it, fading out by the next, while its head faces the
 *  light within the third, and only to `watchReach` from it: the section's
 *  30, 45 and 70 degrees. */
const returnFull = Math.cos((30 * Math.PI) / 180);
const returnGone = Math.cos((45 * Math.PI) / 180);
const returnFacing = Math.cos((70 * Math.PI) / 180);

/** How much of a watcher's eyes show to `eye`: the brightest return of
 *  every resin light near it, a lantern's or a carried lamp's. */
export function readEyesReturn(drawn: Drawn, eyes: Vector3, eye: Vector3) {
    let best = 0;
    for (const light of frameLights)
        best = Math.max(
            best,
            measureEyesReturn({
                heading: drawn.heading,
                lookRadians: drawn.lookRadians,
                eyes,
                eye,
                light,
            }),
        );
    return best;
}

/** One light, the eyes and the camera, as `measureEyesReturn` reads
 *  them. */
export interface EyesReturnOptions {
    /** The body's heading and the head's turn from it, in radians, as the
     *  herd turns them: a turn toward the creature's own +x is positive. */
    heading: number;
    lookRadians: number;
    eyes: Vector3Like;
    /** The camera. */
    eye: Vector3Like;
    light: Vector3Like;
}

/** The share of a watcher's eyes one light's return shows to the camera:
 *  full within the section's 30 degree cone of the line back to the light,
 *  gone by 45, while the head faces the light within 70 degrees, and only
 *  to `watchReach` from it. */
export function measureEyesReturn({
    heading,
    lookRadians,
    eyes,
    eye,
    light,
}: EyesReturnOptions) {
    //  A turn toward its own +x swings its front, -z, toward +x: the
    //  heading less the turn, as the engine turns a heading from -z.
    const head = heading - lookRadians;
    toLightScratch.set(light.x - eyes.x, light.y - eyes.y, light.z - eyes.z);
    const away = toLightScratch.length();
    if (away > watchReach || away < 0.01) return 0;
    toLightScratch.divideScalar(away);
    const flat = Math.hypot(toLightScratch.x, toLightScratch.z) || 1;
    const facing =
        (-Math.sin(head) * toLightScratch.x -
            Math.cos(head) * toLightScratch.z) /
        flat;
    if (facing < returnFacing) return 0;
    toCamera.set(eye.x - eyes.x, eye.y - eyes.y, eye.z - eyes.z).normalize();
    const cone = clamp(
        (toLightScratch.dot(toCamera) - returnGone) / (returnFull - returnGone),
        0,
        1,
    );
    return cone * clamp((watchReach - away) / 3, 0, 1);
}

export const toCamera = new Vector3();
const toLightScratch = new Vector3();
