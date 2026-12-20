import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import { Vector3 } from "three";

//  The yards whose cue lights stand: the shading pool draws 32 lights at
//  most, cues among them, and the valley's 62 camps and workings and 11
//  forts would stand 84 cues (`test/landmarks/yardLights.test.tsx`). Only
//  the yards nearest the camera light their fires; the rest keep their
//  drawn glow, which reads from far.

/** Seconds between two picks of the yards nearest the camera: a player
 *  walks a few metres in one, and the nearest yards are 100 m apart. */
export const nearYardSeconds = 1;

/** A point of a yard: x, y and z. */
type YardPoint = readonly [number, number, number];

/** The indexes of the `count` points nearest `at` on the ground, in the
 *  order the points come. */
export function pickNearestPoints(
    points: readonly YardPoint[],
    at: { x: number; z: number },
    count: number,
): number[] {
    const order = points.map((_, index) => index);
    if (points.length <= count) return order;
    const reach = points.map(([x, , z]) => {
        const across = x - at.x;
        const along = z - at.z;
        return across * across + along * along;
    });
    return order
        .sort((a, b) => reach[a] - reach[b])
        .slice(0, count)
        .sort((a, b) => a - b);
}

function isSameList(a: readonly number[], b: readonly number[]) {
    return (
        a.length === b.length && a.every((value, index) => value === b[index])
    );
}

const cameraAt = new Vector3();

const none: readonly number[] = [];

/** The indexes of the `count` points of `points` nearest the camera,
 *  picked again each `nearYardSeconds`, none before the first frame or
 *  before the first pick from new points. */
export function useNearestYards(
    points: readonly YardPoint[],
    count: number,
): readonly number[] {
    const [near, setNear] = useState({ points, indexes: none });
    const waitRef = useRef(0);
    useFrame(({ camera }, deltaSeconds) => {
        waitRef.current -= deltaSeconds;
        if (waitRef.current > 0 && near.points === points) return;
        waitRef.current = nearYardSeconds;
        camera.getWorldPosition(cameraAt);
        const indexes = pickNearestPoints(points, cameraAt, count);
        setNear((last) =>
            last.points === points && isSameList(last.indexes, indexes)
                ? last
                : { points, indexes },
        );
    });
    return near.points === points ? near.indexes : none;
}
