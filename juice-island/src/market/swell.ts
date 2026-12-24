import { Color, MathUtils, Vector3, type BufferGeometry } from "three";
import { readWaveDelay, revealSeconds, riseSeconds, wetSeconds } from "./shore";

/** A vertex of the finished coast. Move it to where it starts. */
export interface SwellPoint {
    at: Vector3;
    tint: Color;
    index: number;
    /** When it leaves and when it arrives, in seconds after the purchase.
     * It goes up as the wave passes unless this is set. */
    span?: readonly [from: number, to: number];
    /** How brightly the water foams as it moves. */
    foam: number;
}

export interface Swell {
    /** Draws the coast this long after the purchase. */
    draw: (seconds: number) => void;
}

const wetSand = 0.72;

interface SwellOptions {
    geometry: BufferGeometry;
    findStart: (point: SwellPoint) => void;
}

/** Moves a coast from its old shape to its new one as a wave from the
 * price passes each vertex. Yields through its setup and ends on the same
 * numbers the geometry was painted with. */
export function* createSwell({
    geometry,
    findStart,
}: SwellOptions): Generator<void, Swell> {
    const places = geometry.getAttribute("position");
    const colours = geometry.getAttribute("color");
    const point: SwellPoint = {
        at: new Vector3(),
        tint: new Color(),
        index: 0,
        foam: 0,
    };
    const moving: number[] = [];
    const starts: number[] = [];
    const ends: number[] = [];
    const spans: number[] = [];
    const foams: number[] = [];
    // How much of a vertex's move is new ground. Land that was already dry
    // takes its new colour as the wave passes, without getting wet.
    const lifts: number[] = [];
    const { at, tint } = point;
    for (let index = 0; index < places.count; index++) {
        if (index % 500 === 499) yield;
        const end = [
            places.getX(index),
            places.getY(index),
            places.getZ(index),
            colours.getX(index),
            colours.getY(index),
            colours.getZ(index),
        ];
        point.index = index;
        point.span = undefined;
        at.set(end[0], end[1], end[2]);
        findStart(point);
        const start = [at.x, at.y, at.z, tint.r, tint.g, tint.b];
        if (start.every((value, part) => Math.abs(value - end[part]) < 0.004))
            continue;
        moving.push(index);
        starts.push(...start);
        ends.push(...end);
        const wave = readWaveDelay(at.x, at.z);
        spans.push(...(point.span ?? [wave, wave + riseSeconds]));
        foams.push(point.foam);
        lifts.push(MathUtils.smoothstep(end[1] - start[1], 0.15, 0.75));
    }
    let isSettled = false;
    return {
        draw(seconds) {
            if (isSettled) return;
            isSettled = seconds >= revealSeconds;
            for (let index = 0; index < moving.length; index++) {
                const vertex = moving[index];
                const first = index * 6;
                const from = spans[index * 2];
                const to = spans[index * 2 + 1];
                const now = isSettled ? Infinity : seconds;
                const rise = MathUtils.smootherstep(now, from, to);
                const dry = MathUtils.smoothstep(
                    now,
                    MathUtils.lerp(from, to, 0.45),
                    to + wetSeconds,
                );
                const crest = Math.sin(rise * Math.PI);
                const share = MathUtils.lerp(rise, dry, lifts[index]);
                const wet = 1 - (1 - wetSand) * lifts[index] * rise * (1 - dry);
                const foam = foams[index] * crest;
                places.setXYZ(
                    vertex,
                    MathUtils.lerp(starts[first], ends[first], rise),
                    MathUtils.lerp(starts[first + 1], ends[first + 1], rise) +
                        0.09 * crest * lifts[index],
                    MathUtils.lerp(starts[first + 2], ends[first + 2], rise),
                );
                const red = MathUtils.lerp(
                    starts[first + 3],
                    ends[first + 3],
                    share,
                );
                const green = MathUtils.lerp(
                    starts[first + 4],
                    ends[first + 4],
                    share,
                );
                const blue = MathUtils.lerp(
                    starts[first + 5],
                    ends[first + 5],
                    share,
                );
                colours.setXYZ(
                    vertex,
                    red * wet + (1 - red) * foam,
                    green * wet + (1 - green) * foam,
                    blue * wet + (1 - blue) * foam,
                );
            }
            places.needsUpdate = true;
            colours.needsUpdate = true;
        },
    };
}
