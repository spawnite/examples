import type { MapPoint } from "./mapMarks";

/** The view's rectangle and what covers it, in CSS pixels. Marks are in metres. */
export interface MapLabelSpace {
    center: MapPoint;
    width: number;
    height: number;
    covers: readonly LabelCover[];
    marks: readonly MapPoint[];
}

export interface LabelCover {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** Room for the depth text and its halo, and the largest site or reader glyph. */
const halfHeight = 12;
const markRadius = 30;
const markCaptionBottom = 50;
const frameInset = 12;

/** Projects map points into the space a label can occupy. */
export function readLabelFrame(
    space: MapLabelSpace,
    pixelsPerMetre: number,
    halfWidth: number,
) {
    const project = (point: MapPoint) => ({
        x: space.width / 2 + (point.x - space.center.x) * pixelsPerMetre,
        z: space.height / 2 + (point.z - space.center.z) * pixelsPerMetre,
    });
    const marks = space.marks.map(project);
    const left = halfWidth + frameInset;
    const top = halfHeight + frameInset;
    const right = space.width - left;
    const bottom = space.height - top;
    return {
        project,
        unproject: (x: number, z: number) => ({
            x: space.center.x + (x - space.width / 2) / pixelsPerMetre,
            z: space.center.z + (z - space.height / 2) / pixelsPerMetre,
        }),
        pixelsPerMetre,
        left,
        top,
        right,
        bottom,
        fits(point: MapPoint) {
            const { x, z } = project(point);
            return (
                x >= left &&
                x <= right &&
                z >= top &&
                z <= bottom &&
                space.covers.every(
                    (cover) =>
                        x + halfWidth < cover.left ||
                        x - halfWidth > cover.right ||
                        z + halfHeight < cover.top ||
                        z - halfHeight > cover.bottom,
                ) &&
                marks.every(
                    (mark) =>
                        Math.abs(mark.x - x) > halfWidth + markRadius ||
                        z < mark.z - markRadius - halfHeight ||
                        z > mark.z + markCaptionBottom + halfHeight,
                )
            );
        },
    };
}

/** The visible stretch of one bearing, clipped to the frame and the depth. */
export function readVisibleLabelSpan(
    frame: ReturnType<typeof readLabelFrame>,
    pine: MapPoint,
    bearing: number,
    pixelsPerMetre: number,
    start: number,
    end: number,
): readonly [number, number] | null {
    const from = frame.project(pine);
    for (const [origin, step, low, high] of [
        [from.x, Math.cos(bearing) * pixelsPerMetre, frame.left, frame.right],
        [from.z, Math.sin(bearing) * pixelsPerMetre, frame.top, frame.bottom],
    ]) {
        if (Math.abs(step) < 1e-9) {
            if (origin < low || origin > high) return null;
            continue;
        }
        const entry = (low - origin) / step;
        const exit = (high - origin) / step;
        start = Math.max(start, Math.min(entry, exit));
        end = Math.min(end, Math.max(entry, exit));
    }
    return end > start ? [start, end] : null;
}

interface VisibleLabelBand {
    pine: MapPoint;
    start: number;
    end: number;
    preferred: MapPoint;
    accepts: (point: MapPoint) => boolean;
}

/** Searches the visible pieces of a ring when its preferred bearings miss.
 *  Each row meets the ring in at most two intervals. Try both ends and the
 *  nearest point to the preferred anchor, then sample across wider gaps. */
export function findVisibleLabel(
    frame: ReturnType<typeof readLabelFrame>,
    { pine, start, end, preferred, accepts }: VisibleLabelBand,
): MapPoint | null {
    const origin = frame.project(pine);
    const goal = frame.project(preferred);
    const first = start * frame.pixelsPerMetre;
    const last = end * frame.pixelsPerMetre;
    const fit = (value: number, low: number, high: number) =>
        Math.max(low, Math.min(high, value));
    const step = 16;
    const rows = [
        frame.top,
        frame.bottom,
        fit(goal.z, frame.top, frame.bottom),
    ];
    for (let y = frame.top + step; y < frame.bottom; y += step) rows.push(y);
    let best: MapPoint | null = null;
    let bestDistance = Infinity;
    for (const y of rows) {
        const dz = y - origin.z;
        if (Math.abs(dz) >= last) continue;
        const nearest = Math.sqrt(Math.max(0, first ** 2 - dz ** 2));
        const farthest = Math.sqrt(last ** 2 - dz ** 2);
        for (const [from, to] of [
            [-farthest, -nearest],
            [nearest, farthest],
        ]) {
            const left = Math.max(frame.left, origin.x + from);
            const right = Math.min(frame.right, origin.x + to);
            if (left > right) continue;
            const xs = [left, right, fit(goal.x, left, right)];
            for (let x = left + step; x < right; x += step) xs.push(x);
            for (const x of xs) {
                const distance = (x - goal.x) ** 2 + (y - goal.z) ** 2;
                if (distance >= bestDistance) continue;
                const point = frame.unproject(x, y);
                if (!frame.fits(point) || !accepts(point)) continue;
                best = point;
                bestDistance = distance;
            }
        }
    }
    return best;
}
