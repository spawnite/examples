import { cosine, readField, sine, type World } from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    buildOpenSurface,
    makeSurfaceHit,
    measureNet,
    measureShell,
    SurfaceTag,
    type ArenaSurface,
} from "../arena/surface";
import { ArenaTrait, readArena } from "../arena/arena";
import { readArenaNumbers } from "../arena/dimensions";
import { Side } from "../rules/sides";
import { readTuning } from "../tuning/tuning";
import type { FlightCourse } from "./activity";
import { courseGround } from "./courseGround";
import { readRingOuterRadius } from "./courses";

//  Whether a circuit fits as the world stands: the course's
//  clearances, every ring's outer edge this far from a wall, a roof and
//  the floor, and every pad on its flat floor. Outdoors the arena is one
//  more box, and a rebuild can grow it into a circuit. On the court, the
//  pads stand on the orange half, clear of the net.

/** Metres each ring's outer edge keeps from a wall or the net, the roof
 *  and the sand. */
export const courseClearance = { wall: 1.5, roof: 2, sand: 1.2 };
/** Points read round each ring's outer edge. */
const rimSamples = 48;
/** Metres each pad's corner keeps from the net. */
const padNetClearance = 1;
/** How far out to its corners a pad's floor is read: just inside, so a
 *  platform's edge is its deck, not its side. */
const padReach = 0.98;

//  Scratch, written before every read.
const hit = makeSurfaceHit();
const normal = new Vector3();
const across = new Vector3();
const along = new Vector3();
const point = new Vector3();

function readNeededClearance(tag: SurfaceTag) {
    if (tag === SurfaceTag.Roof) return courseClearance.roof;
    if (tag === SurfaceTag.Floor || tag === SurfaceTag.FootCurve)
        return courseClearance.sand;
    return courseClearance.wall;
}

/** What keeps `layout` from fitting `surface`, in words, or null where it
 *  fits: the first ring too near the court, or the first pad off the flat
 *  sand of the orange half. */
export function findCourseBlock(
    layout: Pick<FlightCourse, "startPad" | "endPad" | "gates">,
    surface: ArenaSurface,
): string | null {
    for (let index = 0; index < layout.gates.length; index++) {
        const gate = layout.gates[index];
        if (!gate) continue;
        normal.fromArray(gate.normal).normalize();
        across.set(0, 1, 0).cross(normal).normalize();
        if (across.lengthSq() < 0.5) across.set(1, 0, 0);
        along.crossVectors(normal, across).normalize();
        const radius = readRingOuterRadius(gate.aperture);
        for (let sample = 0; sample < rimSamples; sample++) {
            const angle = (sample / rimSamples) * Math.PI * 2;
            point
                .fromArray(gate.center)
                .addScaledVector(across, cosine(angle) * radius)
                .addScaledVector(along, sine(angle) * radius);
            measureShell(surface, point, hit);
            if (hit.clearance < readNeededClearance(hit.tag))
                return `ring ${index + 1} meets the ${hit.tag}`;
            if (surface.open) continue;
            measureNet(surface, Side.Orange, point, hit);
            if (hit.clearance < courseClearance.wall)
                return `ring ${index + 1} meets the net`;
        }
    }
    for (const pad of [layout.startPad, layout.endPad]) {
        const [x, , z] = pad.center;
        const halfX = pad.size[0] / 2;
        const halfZ = pad.size[1] / 2;
        for (let corner = 0; corner < 4; corner++) {
            //  Just inside the corner, on the pad's own floor.
            point.set(
                x + (corner % 2 === 0 ? -halfX : halfX) * padReach,
                pad.center[1] + 0.05,
                z + (corner < 2 ? -halfZ : halfZ) * padReach,
            );
            const isOutdoors = surface.open !== null;
            if (!isOutdoors && point.x >= 0) return "a pad stands past the net";
            if (measureShell(surface, point, hit).tag !== SurfaceTag.Floor)
                return "a pad leaves its flat floor";
            if (isOutdoors) continue;
            if (
                measureNet(surface, Side.Orange, point, hit).clearance <=
                padNetClearance
            )
                return "a pad meets the net";
        }
    }
    return null;
}

/** What keeps `layout` from fitting `world`'s court as it stands, or
 *  null where it fits. */
export function findCourtCourseBlock(
    world: World,
    layout: Pick<FlightCourse, "startPad" | "endPad" | "gates">,
): string | null {
    return findCourseBlock(layout, readCourseSurface(world));
}

const outdoors = new WeakMap<
    World,
    { version: number; surface: ArenaSurface }
>();

/** The ground outdoors with `world`'s arena standing on it, built once a
 *  rebuild, apart from the cars' own so a read here never swaps theirs. */
function readCourseSurface(world: World) {
    const version = readArenaVersion(world);
    const built = outdoors.get(world);
    if (built?.version === version) return built.surface;
    const surface = buildOpenSurface(
        readArena(world) ?? readArenaNumbers(readTuning(world)),
        courseGround,
    );
    outdoors.set(world, { version, surface });
    return surface;
}

/** The arena's version as its record holds it, 0 before it is built:
 *  what a circuit's fit changes with. */
export function readArenaVersion(world: World) {
    const arena = world.queryFirst(ArenaTrait);
    return arena ? (readField(arena, ArenaTrait, "version") ?? 0) : 0;
}
