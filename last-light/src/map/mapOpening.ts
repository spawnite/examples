import { gameValley, type Valley } from "../lantern/valley";
import type { MapPoint } from "./mapMarks";

//  Where the map opens: on the reader every time it can, at a span that takes in
//  their home and the site they chose or the nearest landmark, so the first
//  look answers "where am I, and how do I get home". Elden Ring and Valheim
//  open their maps on the player (from memory); a view kept from the last
//  open sent a player hunting for their own mark in the play test of
//  2026-11-13.

/** Metres across the map opens at least and at most on a square map,
 *  such as the forest edge's: a local view, up to 1.8 km, or the whole map
 *  where its picture is smaller. */
export const squareOpeningSpans = { least: 400, most: 1800 } as const;
/** Metres down the screen a round map opens at least: two thirds of the
 *  valley, and all of it across a wide screen, so the first look shows the
 *  whole lit bowl, every depth and where the sites stand, and the player
 *  zooms in. Fortnite's map opens on its whole island (read 2026-11-25). */
export const roundOpeningLeastSpan = 1600;

/** The metres across `valley`'s map opens at least and at most: on a
 *  round map from `roundOpeningLeastSpan` to its whole circle. */
export function readOpeningSpans(valley: Valley = gameValley): {
    least: number;
    most: number;
} {
    return valley.radius === undefined
        ? squareOpeningSpans
        : { least: roundOpeningLeastSpan, most: 2 * valley.radius };
}
/** The share of the view's half the farthest kept point may reach, so its
 *  mark and its label stand clear of the view's faded edge. */
const openingReach = 0.7;

/** What the opening span takes in round the reader. */
export interface OpeningSpanOptions {
    reader: MapPoint;
    home: MapPoint | null;
    /** The place the player chose, their waypoint or the tracker's: in place
     *  of the nearest landmark. @defaultValue none */
    chosen?: MapPoint | null;
    landmarks: readonly MapPoint[];
    /** The map's valley, whose shape sets the spans.
     *  @defaultValue the valley the rules read */
    valley?: Valley;
}

/** The metres across the map opens at, centred on the reader. */
export function readOpeningSpan({
    reader,
    home,
    chosen,
    landmarks,
    valley = gameValley,
}: OpeningSpanOptions): number {
    const reach = (point: MapPoint) =>
        Math.max(Math.abs(point.x - reader.x), Math.abs(point.z - reader.z));
    const nearest = landmarks.reduce<MapPoint | null>(
        (best, point) =>
            !best ||
            Math.hypot(point.x - reader.x, point.z - reader.z) <
                Math.hypot(best.x - reader.x, best.z - reader.z)
                ? point
                : best,
        null,
    );
    const farthest = Math.max(
        0,
        ...[home, chosen ?? nearest].map((point) => (point ? reach(point) : 0)),
    );
    const span = (2 * farthest) / openingReach;
    const { least, most } = readOpeningSpans(valley);
    return Math.min(most, Math.max(least, span));
}

/** The map's picture: the metres it spans across and its middle. */
export interface OpeningMap {
    span: number;
    middle: MapPoint;
}

/** Where the map opens and the metres across, at most the picture's own
 *  span: on the reader, or on the map's middle where only the whole map
 *  takes in what the view keeps, since the reader near a side would leave
 *  the far one off screen. */
export function readOpeningView(
    options: OpeningSpanOptions & { map: OpeningMap },
): { span: number; center: MapPoint } {
    const { map } = options;
    const most = Math.min(readOpeningSpans(options.valley).most, map.span);
    const span = Math.min(most, readOpeningSpan(options));
    return { span, center: span >= most ? map.middle : options.reader };
}
