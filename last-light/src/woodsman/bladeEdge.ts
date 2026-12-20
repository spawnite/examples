import { Vector3 } from "three";
import type { Entity, World } from "@spawnite/engine";
import type { GroundPoint } from "../gathering/bite";

//  Where each woodsman's hatchet edge stands as his page last drew it, while
//  it is in his hand, so a hit's chips leave the bark at the blade's own
//  height: the chest follows the look's pitch, which lifts or drops the
//  blade by a few centimetres the clip cannot know. Kept per world, as a
//  page's hit record is (`gathering/motion.ts`).

/** Seconds an edge stays fresh after the frame that drew it. */
const freshSeconds = 0.25;

/** One drawn edge. */
interface DrawnEdge {
    point: Vector3;
    /** Canvas seconds it was drawn at. */
    atSeconds: number;
}

const edges = new WeakMap<World, Map<Entity, DrawnEdge>>();

/** What `noteBladeEdge` notes. */
export interface NoteBladeEdgeOptions extends DrawnEdge {
    woodsman: Entity;
}

/** Notes a woodsman's edge as his page draws it. */
export function noteBladeEdge(
    world: World,
    { woodsman, point, atSeconds }: NoteBladeEdgeOptions,
) {
    let drawn = edges.get(world);
    if (!drawn) {
        drawn = new Map();
        edges.set(world, drawn);
    }
    const held = drawn.get(woodsman);
    if (held) {
        held.point.copy(point);
        held.atSeconds = atSeconds;
    } else drawn.set(woodsman, { point: point.clone(), atSeconds });
}

/** What `findBladeEdge` reads. */
export interface FindBladeEdgeOptions {
    /** The canvas's seconds now. */
    nowSeconds: number;
    /** The woodsman whose edge it reads; any woodsman's near `near` where
     *  left out. */
    woodsman?: Entity;
    /** Where across the ground the edge stands within `radius` of, the
     *  nearest taken. */
    near?: GroundPoint;
    radius?: number;
}

/** A fresh edge: `woodsman`'s, or the nearest to `near` within
 *  `radius`, the blade behind a hit whose chopper the page does not
 *  know; undefined where none was drawn in the last quarter second. */
export function findBladeEdge(
    world: World,
    { nowSeconds, woodsman, near, radius = 0 }: FindBladeEdgeOptions,
) {
    const drawn = edges.get(world);
    if (!drawn) return undefined;
    const isFresh = (held: DrawnEdge) =>
        nowSeconds - held.atSeconds <= freshSeconds;
    if (woodsman) {
        const held = drawn.get(woodsman);
        return held && isFresh(held) ? held.point : undefined;
    }
    if (!near) return undefined;
    let found: Vector3 | undefined;
    let nearest = radius;
    for (const held of drawn.values()) {
        if (!isFresh(held)) continue;
        const away = Math.hypot(held.point.x - near.x, held.point.z - near.z);
        if (away <= nearest) {
            nearest = away;
            found = held.point;
        }
    }
    return found;
}

/** What `findStrikeEdge` reads. */
export interface FindStrikeEdgeOptions {
    nowSeconds: number;
    /** The woodsman a hit names as its striker, if any. */
    striker?: Entity;
}

/** The edge or the point behind a hit: its striker's, so another
 *  gatherer's tool beside the node lends it nothing; none where the hit
 *  names no striker this page holds, which then takes its stroke's own
 *  height. */
export function findStrikeEdge(
    world: World,
    { nowSeconds, striker }: FindStrikeEdgeOptions,
) {
    return striker
        ? findBladeEdge(world, { nowSeconds, woodsman: striker })
        : undefined;
}
