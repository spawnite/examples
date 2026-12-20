import type { MapPoint } from "./mapMarks";

//  Where the map writes the PvP zone's name: in the hatch, on the map's
//  drawn ground, which fades out in a disc round the map's middle. A wedge
//  can run off a small map's ground, as the forest edge's does.

/** Metres a label's anchor keeps inside the drawn ground's disc, so its
 *  text stays on the ground. */
const groundMargin = 30;

//  ponytail: bearings are tried a degree apart, so an arc of usable ground
//  narrower than a degree, about 6 m at 370 m and under a label's width,
//  is missed and the preferred point is kept. The sector's nearest point to
//  the map's middle, clamped to the radii, would lift it.
/** Bearings tried round a whole turn, one a degree. */
const steps = 360;

/** Metres the label steps inward where no bearing fits at its radius. */
const inwardStep = 10;

/** Where the map asks to write the zone's name. */
export interface PvpZoneLabelOptions {
    pine: Readonly<MapPoint>;
    /** Metres from the Pine the label prefers. */
    radius: number;
    /** Metres from the Pine it may step in to, inside the hatch. */
    minRadius: number;
    /** The wedge's bearings. */
    bearings: readonly [from: number, to: number];
    /** Bearing within the sector that gives the name room. Defaults to the midpoint. */
    preferredBearing?: number;
    /** Metres from the map's middle to each side, or to a round map's
     *  edge. */
    halfSize: number;
}

/** The label's anchor: the wedge's middle bearing, where it stands on the
 *  drawn ground; else the middle of the
 *  longest run of the zone's bearings that does, stepping inward toward
 *  `minRadius` until one does; else the preferred point. */
export function placePvpZoneLabel({
    pine,
    radius,
    minRadius,
    bearings,
    preferredBearing,
    halfSize,
}: PvpZoneLabelOptions): MapPoint {
    const [from, to] = bearings;
    const preferred = preferredBearing ?? (from + to) / 2;
    const at = (bearing: number, metres: number) => ({
        x: pine.x + Math.cos(bearing) * metres,
        z: pine.z + Math.sin(bearing) * metres,
    });
    const isOnGround = ({ x, z }: MapPoint) =>
        Math.hypot(x, z) <= halfSize - groundMargin;
    const count = Math.max(
        1,
        Math.round(((to - from) / (2 * Math.PI)) * steps),
    );
    //  Each step inward, and `minRadius` itself last.
    const radii: number[] = [];
    for (let metres = radius; metres > minRadius; metres -= inwardStep)
        radii.push(metres);
    radii.push(minRadius);
    for (const metres of radii) {
        if (isOnGround(at(preferred, metres))) return at(preferred, metres);
        let best = { start: 0, length: 0 };
        let run = { start: 0, length: 0 };
        for (let index = 0; index <= count; index++) {
            if (isOnGround(at(from + ((to - from) * index) / count, metres))) {
                run = {
                    start: run.length ? run.start : index,
                    length: run.length + 1,
                };
                if (run.length > best.length) best = run;
            } else run = { start: 0, length: 0 };
        }
        if (best.length) {
            const middle = best.start + (best.length - 1) / 2;
            return at(from + ((to - from) * middle) / count, metres);
        }
    }
    return at(preferred, radius);
}
