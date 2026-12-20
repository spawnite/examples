import type { Spot } from "../src/land/layout";

export interface SegmentDistanceOptions {
    point: Spot;
    from: Spot;
    to: Spot;
}

/** The ground distance from `point` to the segment from `from` to `to`. */
export function measureToSegment({ point, from, to }: SegmentDistanceOptions) {
    const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
    const length = dx * dx + dz * dz;
    const share =
        length === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(
                      1,
                      ((point[0] - from[0]) * dx + (point[2] - from[2]) * dz) /
                          length,
                  ),
              );
    return Math.hypot(
        point[0] - (from[0] + share * dx),
        point[2] - (from[2] + share * dz),
    );
}
