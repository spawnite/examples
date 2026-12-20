import {
    findGroundUnder,
    readGameSeconds,
    readTrait,
    TransformTrait,
    useCharacter,
    useWorld,
    type Position,
    type ReadonlyVector3,
    type World,
} from "@spawnite/engine";
import { useRef, type RefObject } from "react";
import { Vector3 } from "three";
import { findGoalRoute } from "../kits/diorama-village/goalRoute";
import { findFloorHeight } from "./floorHeight";
import { fraction } from "./trailCards";

/** The way to the goal as a view reads it: the walk left, and the point
 *  any metres ahead of the feet. A mark placed by the metres it stands
 *  from the goal stays where it is in the world as the player walks. */
export interface GoalWay {
    length: number;
    /** Writes the point `ahead` metres on, and the heading there. */
    readAt(ahead: number, out: Vector3): number;
    /** The floor a foot finds at x and z, a bridge's deck before the
     *  water under it, within a stair's rise of `near`, the feet's height
     *  where left out. */
    readGround(x: number, z: number, near?: number): number;
    seconds: number;
    deltaSeconds: number;
    feet: Vector3;
    /** Whether the goal is another one since the last read, and the metres
     *  one that walks, such as a villager, put on the way itself. */
    isNewGoal: boolean;
    goalShift: number;
}

/** Seconds between two searches for the route. */
const routeSeconds = 0.25;
/** Metres between two reads past which the goal is another one, where less
 *  is a villager's own steps. */
const newGoalMetres = 2;

/** The walk from `feet` to `goal`: the feet, then the route's corners, or
 *  the goal alone where the map has no route to it. */
export function readWalk(world: World, feet: ReadonlyVector3, goal: Position) {
    const corners = findGoalRoute(world, { feet, goal })?.corners?.slice(1);
    return [
        new Vector3().copy(feet),
        ...(corners?.map((corner) => corner.clone()) ?? [new Vector3(...goal)]),
    ];
}

/** Writes the point `metres` along `walk` into `out`, or its end past it;
 *  answers the metres walked to it. */
export function findWalkPoint(
    walk: readonly Vector3[],
    metres: number,
    out: Vector3,
) {
    let walked = 0;
    out.copy(walk[0]);
    for (const [index, to] of walk.entries()) {
        const from = walk[index - 1] ?? to;
        const length = Math.hypot(to.x - from.x, to.z - from.z);
        if (length > 0 && walked + length >= metres) {
            out.lerpVectors(from, to, (metres - walked) / length);
            return metres;
        }
        walked += length;
        out.copy(to);
    }
    return walked;
}

const measureMove = (from: Position, to: Position) =>
    Math.hypot(to[0] - from[0], to[2] - from[2]);

const next = new Vector3();
/** The metres between two eased points of the way, how far on it is eased,
 *  and how fast a point follows a route that changes side. */
const easing = { spacing: 0.5, reach: 16, perSecond: 5 };

/** Reads the player's way to `target` each frame, one route search every
 *  `routeSeconds`. */
export function useGoalWay(target: Position | null) {
    const world = useWorld();
    const character = useCharacter();
    const kept = useRef({
        walk: [new Vector3()],
        askedAt: -Infinity,
        target: null as Position | null,
        /** Where the goal stood as the route was asked for. */
        walkedTo: [0, 0, 0] as Position,
    });
    const last = useRef(0);
    //  By their place from the goal, so a point stands still as the player
    //  walks and slides over when the route takes the other side of a post.
    const eased = useRef(new Map<number, Vector3>());
    return (): GoalWay | undefined => {
        const feet =
            character && readTrait(character, TransformTrait)?.position;
        if (!feet || !target) return undefined;
        const way = kept.current;
        const seconds = readGameSeconds(world);
        const isNewGoal =
            !way.target || measureMove(way.target, target) > newGoalMetres;
        if (isNewGoal) eased.current.clear();
        let goalShift = 0;
        if (isNewGoal || seconds - way.askedAt >= routeSeconds) {
            way.walk = readWalk(world, feet, target);
            //  Both from the feet now, since the route of a moment ago may
            //  turn at a corner the player has passed.
            if (!isNewGoal && measureMove(way.walkedTo, target) > 0)
                goalShift =
                    findWalkPoint(way.walk, Infinity, next) -
                    findWalkPoint(
                        readWalk(world, feet, way.walkedTo),
                        Infinity,
                        next,
                    );
            way.askedAt = seconds;
            way.walkedTo = target;
        }
        way.target = target;
        way.walk[0].copy(feet);
        const deltaSeconds = Math.min(seconds - last.current, 0.1);
        last.current = seconds;
        const out = new Vector3();
        const length = findWalkPoint(way.walk, Infinity, out);
        const points = eased.current;
        const first = Math.ceil(length / easing.spacing);
        const end = Math.max(
            Math.floor((length - easing.reach) / easing.spacing),
            0,
        );
        for (const step of points.keys())
            if (step > first || step < end) points.delete(step);
        for (let step = end; step <= first; step += 1) {
            findWalkPoint(
                way.walk,
                Math.max(length - step * easing.spacing, 0),
                out,
            );
            const point = points.get(step);
            if (point)
                point.lerp(out, 1 - Math.exp(-easing.perSecond * deltaSeconds));
            else points.set(step, out.clone());
        }
        const readPoint = (ahead: number, at: Vector3) => {
            const place = Math.max(length - ahead, 0) / easing.spacing;
            const from = points.get(Math.floor(place));
            const to = points.get(Math.ceil(place));
            if (from && to) at.lerpVectors(from, to, fraction(place));
            else findWalkPoint(way.walk, Math.max(ahead, 0), at);
        };
        return {
            length,
            readAt(ahead, at) {
                readPoint(ahead, at);
                readPoint(ahead + 0.4, next);
                if (next.distanceToSquared(at) < 1e-4) {
                    readPoint(Math.max(ahead - 0.4, 0), next);
                    return Math.atan2(at.x - next.x, at.z - next.z);
                }
                return Math.atan2(next.x - at.x, next.z - at.z);
            },
            readGround: (x, z, near = way.walk[0].y) =>
                readGround(world, x, near, z),
            seconds,
            deltaSeconds,
            feet: way.walk[0],
            isNewGoal,
            goalShift,
        };
    };
}

/** What a trail along the way takes. */
export interface TrailProps {
    way: RefObject<GoalWay | undefined>;
    /** How far it has faded in, 0 to 1. */
    strength: RefObject<number>;
    /** Metres left to the goal at which it has faded out. */
    near: number;
}

function readGround(world: World, x: number, y: number, z: number) {
    const ground = findGroundUnder(world, { x, y, z });
    return findFloorHeight(world, { x, z }, y, { ground });
}
