import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import { ease, sampleNoise } from "../../arena/coast";
import { lobbyLight } from "../light/lobbyLight";
import { homeStage } from "../lobby/lobbyStage";

// The rally buggy's front hubs and the rubber's half width in meters,
// measured on the resting model. Both wheel paths turn about one point.
export const frontAxle = { halfSpan: 0.344, ahead: 0.5125, tire: 0.0396 };
export const bendRadius = 1.42;
// Both the groove and the tread fade into loose sand ahead of the car.
export const tireTrack = { fadeStart: 1.62, end: 2.59 } as const;

/** Position across the curved approach and distance along its center.
 * At the front axle the tracks run tangent to the car's heading. */
export function wheelPath(x: number, ahead: number) {
    const run = ahead - frontAxle.ahead;
    if (run <= 0) return { side: x, run: ahead };
    const radial = bendRadius + x;
    const distance = measureLength(radial, run);
    return {
        side: distance - bendRadius,
        run: frontAxle.ahead + bendRadius * arcCosine(radial / distance),
    };
}

// A shallow press with the displaced sand caught in broken ribs. Both
// layers use the same height where the tire banks meet the approach.
export function measureTrack(across: number, run: number) {
    const worn =
        ease(tireTrack.end, tireTrack.fadeStart, run) * ease(0.46, 0.61, run);
    const edge = Math.abs(Math.abs(across) - frontAxle.halfSpan);
    if (!worn || edge > 0.12) return 0;
    const grit = sampleNoise(run * 64, across * 73);
    const side = edge + (grit - 0.5) * 0.014;
    const lip = ease(0.038, 0.054, side) * ease(0.085, 0.055, side);
    return (
        worn *
        (lip * (0.003 + 0.009 * grit * grit) - 0.01 * ease(0.047, 0.032, side))
    );
}

// Sweep the chassis, cabin and four tires down the sun ray. The same
// projection covers the approach and the layer pressed under the car.
// The own slot's yaw stays fixed for every party size.
export function makeCarShade(yawDegrees = homeStage.lineups[0][0].yawDegrees) {
    const yaw = (yawDegrees * Math.PI) / 180;
    const [x, y, z] = lobbyLight.sun.direction;
    const dx = (x * cosine(yaw) - z * sine(yaw)) / y;
    const dz = (z * cosine(yaw) + x * sine(yaw)) / y;
    const volumes = [
        // Center, half widths, bottom and top, in the car's frame.
        // Include the suspension and the shade between the wheels. A
        // clear gap under the body splits the cast at a very low sun.
        [0, -0.1, 0.35, 0.61, 0.018, 0.31],
        [0, 0.015, 0.27, 0.34, 0.29, 0.47],
        ...[-1, 1].flatMap((sign) => [
            [
                sign * frontAxle.halfSpan,
                -frontAxle.ahead,
                0.055,
                0.128,
                0,
                0.235,
            ],
            [sign * frontAxle.halfSpan, 0.3375, 0.065, 0.142, 0, 0.258],
        ]),
    ].map(([cx, cz, width, length, bottom, top]) => {
        const u = dx / width;
        const v = dz / length;
        return {
            cx,
            cz,
            width,
            length,
            bottom,
            top,
            u,
            v,
            square: u * u + v * v,
        };
    });
    return (px: number, pz: number, height: number) => {
        let shade = 0;
        for (const {
            cx,
            cz,
            width,
            length,
            bottom,
            top,
            u,
            v,
            square,
        } of volumes) {
            const a = (px - cx) / width;
            const b = (pz - cz) / length;
            const rise = Math.max(
                0,
                bottom - height,
                Math.min(top - height, -(a * u + b * v) / square),
            );
            const distance = measureLength(a + rise * u, b + rise * v);
            const blur = (0.018 + rise * 0.13) / Math.min(width, length);
            shade = Math.max(shade, ease(1 + blur, 1 - blur, distance));
            if (shade === 1) break;
        }
        return shade;
    };
}
