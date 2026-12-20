import { Matrix4, Quaternion, Ray, Vector3, type Vector3Like } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import type { MineralRockModel } from "../content/mineral-rock";
import models from "../models.json";
import {
    measureChopWarp,
    pickBite,
    maxWarpSlide,
    type BodyPoint,
} from "./bite";

//  Where a stone's face stands along the bearing a pick strikes it from,
//  read from the mineable rock's own convex hull as the gathering draws it
//  in its stage: its model, turn and scale (`rockPoses.ts`). The room and
//  every page read it from the site and the node's health alone, so the
//  room's reach, the warp that carries the point and the chips all take one
//  contact. The hull the model's bake keeps beside its manifest stands about
//  1 cm on the mean and 4 cm at worst off the drawn mesh at the point's
//  height (test/gathering/stoneFace.test.ts), and the point bites that mean
//  into it.

/** A rock's shape in one stage: its model's convex hull, turned and
 *  scaled, seated by its hull's lowest point on its position, as the
 *  engine seats a turned copy and stands its solid. */
export interface StoneHull {
    model: MineralRockModel;
    position: readonly [number, number, number];
    /** Its turn, x, y, z and w. */
    rotation: readonly [number, number, number, number];
    scale: readonly [number, number, number];
}

/** A stone with no rock of the rules behind it, such as a hand-placed
 *  rock's stand-in: an upright post of `radius` from the ground to
 *  `height` over its foot. */
export interface StonePost {
    radius: number;
    height: number;
}

/** What a stone's contact is read from: its foot, and its hull or its
 *  post. */
export interface StoneSite {
    x: number;
    y: number;
    z: number;
    stone: StoneHull | StonePost;
}

/** Metres the point bites into a hull: the hull's mean stand-off from the
 *  drawn mesh. */
const biteDepth = 0.01;
/** Metres under the point a stone's top may stand and still take the
 *  point without the body bending to it. */
const tipDepth = 0.02;
/** Metres between the radii a low stone's top is read at. */
const topStep = 0.03;

/** Radians the drawn body bends forward at most to bring the point down
 *  onto a stone lower than it. */
export const maxStrikeLeanRadians = (12 * Math.PI) / 180;

/** Metres the point drops at most as the body bends to a low stone: the
 *  point's arc about the feet by `maxStrikeLeanRadians`. */
export const maxStrikeDrop = readLeanDrop(maxStrikeLeanRadians);

/** Metres the point drops as the body bends `leanRadians` forward about
 *  its feet. */
export function readLeanDrop(leanRadians: number) {
    const arm = Math.hypot(pickBite.up, pickBite.ahead);
    const rise = Math.atan2(pickBite.up, pickBite.ahead);
    return pickBite.up - arm * Math.sin(rise - leanRadians);
}

/** Radians the body bends forward about its feet to drop the point by
 *  `drop` metres, within `maxStrikeLeanRadians`; 0 for none. */
export function readStrikeLean(drop: number) {
    if (drop <= 0) return 0;
    const arm = Math.hypot(pickBite.up, pickBite.ahead);
    const rise = Math.atan2(pickBite.up, pickBite.ahead);
    const lean =
        rise - Math.asin(Math.max(-1, Math.min(1, (pickBite.up - drop) / arm)));
    return Math.min(Math.max(lean, 0), maxStrikeLeanRadians);
}

/** A stone's contact in the striker's own axes: metres to his right,
 *  ahead and up over his feet. */
export interface StrikePoint extends BodyPoint {
    up: number;
}

/** How the drawn body bends forward, turns and slides so the pick's point
 *  meets `bite`: the bend first, about his feet, onto a contact lower than
 *  the point, then the turn and the slide that carry the bent point
 *  across the ground, each within its bound. */
export function measureStrikeWarp(bite: StrikePoint) {
    const bendRadians = readStrikeLean(pickBite.up - bite.up);
    const clipBite = {
        right: pickBite.right,
        ahead:
            pickBite.ahead * Math.cos(bendRadians) +
            pickBite.up * Math.sin(bendRadians),
    };
    return { bendRadians, ...measureChopWarp(bite, clipBite) };
}

/** Metres across the ground from the feet to the pick's point as the
 *  body stands bent `bendRadians` forward. */
function readBentReach(bendRadians: number) {
    return Math.hypot(
        pickBite.right,
        pickBite.ahead * Math.cos(bendRadians) +
            pickBite.up * Math.sin(bendRadians),
    );
}

/** Metres across the ground from the feet past which no contact is
 *  reached: the point at the deepest bend and the warp's slide. */
const farthestReach = readBentReach(maxStrikeLeanRadians) + maxWarpSlide;

/** Whether the warp lays the point on a contact `across` metres from the
 *  feet over the ground and `drop` metres under the point's height: the
 *  bend within its bound, and the slide out that carries the bent point
 *  within its own, each with `slack` metres more. A body nearer than the
 *  slide back reaches stands inside the stone's skin, about 0.37 m from
 *  the point, so nearer is never refused. */
function isStrikeClosed(across: number, drop: number, slack = 0) {
    if (drop > maxStrikeDrop + slack) return false;
    const reach = readBentReach(readStrikeLean(drop));
    return across - reach <= maxWarpSlide + slack + 1e-9;
}

//  Each model's hull in its own frame, built once.
const hulls = new Map<MineralRockModel, ConvexHull>();

/** The corners of `model`'s hull, which a rock's face is read from and
 *  which the engine seats a turned copy on. */
function readHullPoints(model: MineralRockModel): readonly number[] {
    const entry = models[model] as { hullPoints?: number[] };
    if (!entry.hullPoints)
        throw new Error(
            `${model} holds no hull in models.json, which a rock's face is read from: bake the models with hullPoints on.`,
        );
    return entry.hullPoints;
}

function readHull(model: MineralRockModel) {
    let hull = hulls.get(model);
    if (hull) return hull;
    const points = readHullPoints(model);
    const corners: Vector3[] = [];
    for (let index = 0; index < points.length; index += 3)
        corners.push(
            new Vector3(points[index], points[index + 1], points[index + 2]),
        );
    hull = new ConvexHull().setFromPoints(corners);
    hulls.set(model, hull);
    return hull;
}

//  Each placed hull's frame, its inverse and its outer radius, by its
//  placement.
const frames = new WeakMap<
    StoneHull,
    { matrix: Matrix4; inverse: Matrix4; outer: number }
>();

function readFrame(stone: StoneHull) {
    let frame = frames.get(stone);
    if (frame) return frame;
    //  As the engine's InstancedModel stands a turned copy and its solid:
    //  seated on its hull's lowest point (`composeRestFrame`).
    const points = readHullPoints(stone.model);
    const matrix = new Matrix4().compose(
        new Vector3(),
        new Quaternion(...stone.rotation),
        new Vector3(...stone.scale),
    );
    let lowest = Infinity;
    let outer = 0;
    const corner = new Vector3();
    for (let index = 0; index < points.length; index += 3) {
        corner.fromArray(points, index).applyMatrix4(matrix);
        lowest = Math.min(lowest, corner.y);
        outer = Math.max(outer, Math.hypot(corner.x, corner.z));
    }
    matrix.setPosition(
        stone.position[0],
        stone.position[1] - lowest,
        stone.position[2],
    );
    frame = { matrix, inverse: matrix.clone().invert(), outer: outer + 0.1 };
    frames.set(stone, frame);
    return frame;
}

/** The matrix `stone`'s model stands by: its turn and scale, seated on its
 *  hull's lowest point at its position, as the engine stands the drawn copy
 *  and its solid. */
export function readStoneMatrix(stone: StoneHull): Matrix4 {
    return readFrame(stone).matrix;
}

const local = new Ray();
const hit = new Vector3();

/** Where a ray from `origin` along `direction`, in the world, first meets
 *  `stone`'s hull, written into `out`; null where it misses. */
function castOnHull(
    stone: StoneHull,
    origin: Vector3,
    direction: Vector3,
    out: Vector3,
) {
    const { matrix, inverse } = readFrame(stone);
    local.origin.copy(origin).applyMatrix4(inverse);
    local.direction.copy(direction).transformDirection(inverse);
    if (!readHull(stone.model).intersectRay(local, hit)) return null;
    return out.copy(hit).applyMatrix4(matrix);
}

const aimed = new Vector3();

/** Metres along `ray` to where it first meets `stone`'s hull, as the
 *  crosshair aims at a rock; Infinity where it misses. */
export function measureHullAim(
    stone: StoneHull,
    ray: { origin: Vector3; direction: Vector3 },
) {
    const met = castOnHull(stone, ray.origin, ray.direction, aimed);
    return met ? met.distanceTo(ray.origin) / ray.direction.length() : Infinity;
}

/** Whether `stone` is a placed hull rather than a post. */
function isHull(stone: StoneHull | StonePost): stone is StoneHull {
    return "model" in stone;
}

/** Metres from a hull's position, across the ground, past which no part of
 *  it stands, with 10 cm to spare: its farthest corner as it stands. */
function readOuter(stone: StoneHull) {
    return readFrame(stone).outer;
}

/** Metres from `stone`'s axis past which no part of it stands: a hull's
 *  widest half width, or a post's radius. */
function readStoneOuter(stone: StoneHull | StonePost) {
    return isHull(stone) ? readOuter(stone) : stone.radius;
}

/** Sphere centred on `at` that contains the feet of every stance in
 *  pick reach. The transformed hull's vertices bound every contact,
 *  expanded by the pick's horizontal reach and the possible drop from
 *  its stroke height. The exact contact test narrows this sphere. */
export function readHullPickRadius(stone: StoneHull, at: Vector3Like) {
    const points = readHullPoints(stone.model);
    const { matrix } = readFrame(stone);
    const corner = new Vector3();
    let radius = 0;
    for (let index = 0; index < points.length; index += 3) {
        corner.fromArray(points, index).applyMatrix4(matrix);
        const across = Math.hypot(corner.x - at.x, corner.z - at.z);
        const feetY = corner.y - at.y - pickBite.up;
        const rise = Math.max(
            Math.abs(feetY - biteDepth),
            Math.abs(feetY + maxStrikeDrop),
        );
        radius = Math.max(radius, Math.hypot(across + farthestReach, rise));
    }
    return radius;
}

/** Where the pick's point meets a stone. */
export interface StoneContact {
    x: number;
    y: number;
    z: number;
    /** Metres across the ground from the stone's axis. */
    radius: number;
}

const from = new Vector3();
const way = new Vector3();
const met = new Vector3();
const down = new Vector3(0, -1, 0);

//  The bearing read for feet on a stone's axis, such as a keeper a jump
//  stood on a last piece: every bearing is as near, so one is taken.
const onAxis = { x: 0, z: 1 };

/** The bearing from `site`'s axis toward `feet`, across the ground, as a
 *  unit vector, or `onAxis` where the feet stand on the axis. */
function readBearing(site: StoneSite, feet: Vector3Like) {
    const x = feet.x - site.x;
    const z = feet.z - site.z;
    const length = Math.hypot(x, z);
    return length < 1e-6 ? onAxis : { x: x / length, z: z / length };
}

/** Metres from `site`'s axis to its face along `bearing` at `height`, as
 *  a horizontal ray from outside meets it; null where the stone stands
 *  lower than `height` all along the bearing. */
function readFaceAt(
    site: StoneSite,
    bearing: { x: number; z: number },
    height: number,
) {
    const { stone } = site;
    if (!isHull(stone))
        return height >= site.y && height <= site.y + stone.height
            ? stone.radius
            : null;
    const outer = readOuter(stone);
    from.set(site.x + bearing.x * outer, height, site.z + bearing.z * outer);
    way.set(-bearing.x, 0, -bearing.z);
    return castOnHull(stone, from, way, met)
        ? Math.hypot(met.x - site.x, met.z - site.z)
        : null;
}

/** The world height of `site`'s top at `radius` along `bearing`; null
 *  where no part of it stands there. */
function readTopAt(
    site: StoneSite,
    bearing: { x: number; z: number },
    radius: number,
    over: number,
) {
    const { stone } = site;
    if (!isHull(stone))
        return radius <= stone.radius ? site.y + stone.height : null;
    from.set(site.x + bearing.x * radius, over, site.z + bearing.z * radius);
    return castOnHull(stone, from, down, met) ? met.y : null;
}

/** Where the pick's point meets `site`'s stone for a striker whose feet
 *  stand at `feet`, along the bearing from the stone's axis toward them,
 *  bitten `biteDepth` in: its face at the point's height over the feet
 *  where the stroke reaches it. Where the face stands past the stroke's
 *  reach, or the stone stands lower than the point all along the bearing,
 *  such as uphill of a boulder on a slope or on a low slab, the place on
 *  its top nearer the feet that the body's bend brings the point down to,
 *  the highest within the reach, never a top over the point. Null where
 *  no part of the stone stands at or under the point along the bearing. */
export function readStoneContact(
    site: StoneSite,
    feet: Vector3Like,
): StoneContact | null {
    const bearing = readBearing(site, feet);
    const height = feet.y + pickBite.up;
    const place = (radius: number, y: number): StoneContact => {
        const bitten = Math.max(radius, 0);
        return {
            x: site.x + bearing.x * bitten,
            y,
            z: site.z + bearing.z * bitten,
            radius: bitten,
        };
    };
    const away = Math.hypot(feet.x - site.x, feet.z - site.z);
    const isReached = (radius: number, y: number) =>
        isStrikeClosed(away - radius, height - y);
    const face = readFaceAt(site, bearing, height);
    if (face !== null && isReached(face - biteDepth, height))
        return place(face - biteDepth, height);
    //  Its top outside the face, read inward from the stone's edge: the
    //  highest place the bend reaches, the outermost of equals. A top over
    //  the point's height there stands over empty space at that height,
    //  such as a boulder's bulge over its narrower foot, and is never taken.
    const outer = readStoneOuter(site.stone);
    const lowest = height - maxStrikeDrop;
    let taken: { radius: number; top: number } | null = null;
    let highest: { radius: number; top: number } | null = null;
    for (let radius = outer; radius >= (face ?? 0); radius -= topStep) {
        const top = readTopAt(site, bearing, radius, height + 10);
        if (top === null || top > height) continue;
        if (!highest || top > highest.top + tipDepth) highest = { radius, top };
        if (top < lowest || !isReached(radius, top - biteDepth)) continue;
        if (!taken || top > taken.top + tipDepth) taken = { radius, top };
    }
    if (taken) return place(taken.radius, taken.top - biteDepth);
    if (face !== null) return place(face - biteDepth, height);
    return highest ? place(highest.radius, highest.top - biteDepth) : null;
}

/** The mean of `site`'s face radii round it at the point's height over
 *  its foot, read from its hull at 24 bearings, or as low as the bend
 *  brings the point where it stands lower. Used for hit effects that
 *  cannot read the contact. */
export function readMeanFaceRadius(site: StoneSite) {
    let sum = 0;
    let count = 0;
    const bearings = 24;
    for (let index = 0; index < bearings; index++) {
        const angle = (index / bearings) * Math.PI * 2;
        const bearing = { x: Math.sin(angle), z: Math.cos(angle) };
        //  A stone lower than the point on a bearing: its face as low as
        //  the bend brings the point.
        const face =
            readFaceAt(site, bearing, site.y + pickBite.up) ??
            readFaceAt(site, bearing, site.y + pickBite.up - maxStrikeDrop);
        if (face === null) continue;
        sum += face;
        count++;
    }
    return count === 0 ? 0.05 : sum / count;
}

/** Whether the pick's point meets `site`'s stone from feet at `feet`:
 *  within the stroke's reach past its contact across the ground, the
 *  clip's point and the warp's slide, and within the bend that brings the
 *  point down onto a stone lower than it, each with `slack` metres more.
 *  The room allows its copy of a walking body the slack the engine's
 *  press reach allows it. */
export function isWithinPickReach(
    feet: Vector3Like,
    site: StoneSite,
    slack = 0,
) {
    //  Past its outermost reach, no read: a page asks every frame.
    const outer = readStoneOuter(site.stone);
    if (
        Math.hypot(feet.x - site.x, feet.z - site.z) - outer >
        farthestReach + slack
    )
        return false;
    const contact = readStoneContact(site, feet);
    if (!contact) return false;
    return isStrikeClosed(
        Math.hypot(contact.x - feet.x, contact.z - feet.z),
        feet.y + pickBite.up - contact.y,
        slack,
    );
}
