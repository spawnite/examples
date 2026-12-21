import {
    isInValleyWedge,
    readValleyReach,
    wedgeSetback,
} from "../gathering/bands";
import { gameValley, type Valley } from "../lantern/valley";
import { placePvpZoneLabel } from "./pvpZoneLabel";
import type { MapPoint } from "./mapMarks";
import type { MapPicture } from "./mapPicture";
import {
    findVisibleLabel,
    readLabelFrame,
    readVisibleLabelSpan,
    type MapLabelSpace,
} from "./mapLabelSpace";

/** The zoom the district's marks show from, and the local view's. */
export const districtZoom = 1.8;
export const localZoom = 4.5;

/** The bearings the band names stand on, the compass's four points: between
 *  the roads on the diagonals, north first, up the map. */
const nameBearings = [-Math.PI / 2, 0, Math.PI / 2, Math.PI] as const;

/** A point `radius` metres from the Pine on `bearing`. */
export function readAround(
    picture: Pick<MapPicture, "pine">,
    radius: number,
    bearing: number,
) {
    return {
        x: picture.pine.x + Math.cos(bearing) * radius,
        z: picture.pine.z + Math.sin(bearing) * radius,
    };
}

/** True when the label's full footprint is within one depth. */
function isDepthLabelInside(
    point: MapPoint,
    pine: MapPoint,
    valley: Valley,
    from: number,
    to: number,
    halfWidth: number,
    halfHeight: number,
) {
    const x = Math.abs(point.x - pine.x);
    const z = Math.abs(point.z - pine.z);
    const nearest = Math.hypot(
        Math.max(0, x - halfWidth),
        Math.max(0, z - halfHeight),
    );
    const farthest = Math.hypot(x + halfWidth, z + halfHeight);
    if (nearest < from || farthest > to) return false;
    if (valley.radius !== undefined) return farthest <= valley.radius;
    return (
        Math.abs(point.x) + halfWidth <= valley.halfSize &&
        Math.abs(point.z) + halfHeight <= valley.halfSize
    );
}

/** Each depth's name sits halfway across the ground it names, from the
 *  line out along each bearing that reaches it. */
export function placeBandNames({
    picture,
    valley,
    bearings = nameBearings,
    space,
    pixelsPerMetre = 0,
    labelHalfWidth = 28,
    westRow = false,
    accepts,
}: DepthLabelLayout): MapPoint[][] {
    const starts = [picture.lineRadius, ...picture.bandRadii];
    const frame =
        space?.width && space.height && pixelsPerMetre
            ? readLabelFrame(
                  space,
                  pixelsPerMetre,
                  westRow ? labelHalfWidth : 44,
              )
            : null;
    const farthest =
        valley.radius ??
        Math.SQRT2 * valley.halfSize +
            Math.hypot(picture.pine.x, picture.pine.z);
    if (westRow && frame) {
        const eastReach = readValleyReach(valley, 0);
        const midpoints = starts.map((start, index) => {
            const end = Math.min(starts[index + 1] ?? eastReach, eastReach);
            const point = readAround(picture, (start + end) / 2, 0);
            return { x: 2 * picture.pine.x - point.x, z: picture.pine.z };
        });
        const horizontalRoom = midpoints.filter((point) => {
            const { x } = frame.project(point);
            return x >= frame.left && x <= frame.right;
        }).length;
        let best = starts.map((): MapPoint[] => []);
        let bestCount = 0;
        //  Try the shortest move first, choosing the upper side on a tie.
        //  Keep all four names on the same row, including when one is cropped.
        for (let distance = 0; distance <= 48; distance++) {
            for (const shift of distance ? [-distance, distance] : [0]) {
                const row = midpoints.map((base, index) => {
                    const point = {
                        ...base,
                        z: base.z + shift / pixelsPerMetre,
                    };
                    return frame.fits(point) &&
                        isDepthLabelInside(
                            point,
                            picture.pine,
                            valley,
                            starts[index],
                            starts[index + 1] ?? farthest,
                            labelHalfWidth / pixelsPerMetre,
                            9 / pixelsPerMetre,
                        )
                        ? [point]
                        : [];
                });
                const count = row.flat().length;
                if (count === horizontalRoom) return row;
                if (count > bestCount) {
                    best = row;
                    bestCount = count;
                }
            }
        }
        return best;
    }
    return starts.map((start, index) => {
        const depthEnd = starts[index + 1] ?? farthest;
        const staysInDepth = (point: MapPoint) =>
            isDepthLabelInside(
                point,
                picture.pine,
                valley,
                start,
                depthEnd,
                labelHalfWidth / pixelsPerMetre,
                9 / pixelsPerMetre,
            ) &&
            (!accepts || accepts(point, index));
        const places = bearings.flatMap((bearing) => {
            const reach = readValleyReach(valley, bearing);
            const end = Math.min(starts[index + 1] ?? reach, reach);
            if (end <= start) return [];
            const radius = (start + end) / 2;
            const point = readAround(picture, radius, bearing);
            if (!frame || (frame.fits(point) && staysInDepth(point)))
                return [point];

            //  Keep the radial rows. If a panel, marker or view edge hides
            //  an anchor, try the visible part before turning to either side.
            const margin = 4 / pixelsPerMetre;
            const turn = 34 / (radius * pixelsPerMetre);
            for (const offset of [0, 1, -1, 2, -2, 3, -3]) {
                const heading = bearing + offset * turn;
                const edge = Math.min(end, readValleyReach(valley, heading));
                const span = readVisibleLabelSpan(
                    frame,
                    picture.pine,
                    heading,
                    pixelsPerMetre,
                    start + margin,
                    edge - margin,
                );
                if (!span) continue;
                const [first, last] = span;
                const width = last - first;
                for (const at of [
                    Math.min(last, Math.max(first, radius)),
                    first + width / 4,
                    last - width / 4,
                    first + width / 2,
                    first + margin,
                    last - margin,
                ]) {
                    if (at < first || at > last) continue;
                    const alternate = readAround(picture, at, heading);
                    if (frame.fits(alternate) && staysInDepth(alternate))
                        return [alternate];
                }
            }
            return [];
        });
        if (places.length || !frame) return places;
        const margin = 4 / pixelsPerMetre;
        const alternate = findVisibleLabel(frame, {
            pine: picture.pine,
            start: start + margin,
            end: depthEnd - margin,
            preferred: readAround(picture, (start + depthEnd) / 2, bearings[0]),
            accepts: staysInDepth,
        });
        return alternate ? [alternate] : [];
    });
}

interface DepthLabelLayout {
    picture: Pick<MapPicture, "pine" | "lineRadius" | "bandRadii">;
    valley: Valley;
    bearings?: readonly number[];
    space?: MapLabelSpace;
    pixelsPerMetre?: number;
    /** Half the width of the depth text and its outline, in CSS pixels. */
    labelHalfWidth?: number;
    westRow?: boolean;
    /** A caller can reserve part of a depth for a separate label row. */
    accepts?: (point: MapPoint, depthIndex: number) => boolean;
}

/** Places the ordinary depth captions around the mirrored west row. */
export function placeMapDepthNames({
    picture,
    valley,
    labelSpace,
    zoom,
    pixelsPerMetre,
    westNames,
}: {
    picture: DepthLabelLayout["picture"];
    valley: Valley;
    labelSpace: MapLabelSpace;
    zoom: number;
    pixelsPerMetre: number;
    westNames: readonly MapPoint[][];
}) {
    const dx = labelSpace.center.x - picture.pine.x;
    const dz = labelSpace.center.z - picture.pine.z;
    const bearing = Math.atan2(dz, dx);
    const awayFromAxes = Math.abs(Math.sin(2 * bearing)) > Math.SQRT1_2;
    const nearDeep = Math.hypot(dx, dz) >= picture.lineRadius / 2;
    const bearings =
        nearDeep && zoom >= localZoom
            ? [bearing]
            : nearDeep && zoom >= districtZoom && awayFromAxes
              ? [...nameBearings, bearing]
              : nameBearings;
    const district = zoom >= districtZoom;
    const hasWestRow = westNames.length > 0;
    const names = placeBandNames({
        picture,
        valley,
        space: labelSpace,
        pixelsPerMetre,
        labelHalfWidth: district ? 28 : 24,
        bearings:
            hasWestRow && zoom < localZoom
                ? bearings.filter((angle) => angle !== Math.PI)
                : bearings,
        //  Let the local search name contested ground when this depth's
        //  mirrored anchor lies beyond the view or behind a mark.
        accepts: (point, index) =>
            !westNames[index]?.length ||
            !isInValleyWedge(valley, point.x, point.z),
    });
    const lineBearing = nearDeep && district ? bearing : nameBearings[0];
    return { names, lineBearing };
}

/** The PvP zone's wedge on `valley`'s map: the radius its arc runs out to,
 *  past every corner of a square map, and the square it is cut to there,
 *  none on a round map, whose rim the arc follows. */
export function readPvpZoneShape(
    picture: Pick<MapPicture, "pine">,
    valley: Valley = gameValley,
) {
    if (valley.radius !== undefined)
        return { outer: valley.radius, clip: null };
    const half = valley.halfSize;
    return {
        outer: Math.hypot(
            half + Math.abs(picture.pine.x),
            half + Math.abs(picture.pine.z),
        ),
        clip: { minX: -half, minZ: -half, maxX: half, maxZ: half },
    };
}

/** Radians the overview's zone name stands north of the wedge's middle,
 *  where the depths' names run: a little above their row, near the
 *  wedge's middle. */
const zoneNameTurn = Math.PI / 36;

export const zoneLabelHalfWidth = 54;
export const zoneLabelHalfHeight = 12;

/** Checks the rectangle's corners against both sides of the PvP sector. */
function isLabelWithinBearings(
    point: MapPoint,
    pine: MapPoint,
    bearings: readonly [number, number],
    halfWidth: number,
    halfHeight: number,
) {
    const x = point.x - pine.x;
    const z = point.z - pine.z;
    const [from, to] = bearings;
    const middle = (from + to) / 2;
    for (const dx of [x - halfWidth, x + halfWidth]) {
        for (const dz of [z - halfHeight, z + halfHeight]) {
            const relative = Math.atan2(dz, dx) - middle;
            const angle =
                middle + Math.atan2(Math.sin(relative), Math.cos(relative));
            if (angle < from || angle > to) return false;
        }
    }
    return true;
}

/** The whole label belongs on contested ground, including its stroke. */
function isZoneLabelInside(
    point: MapPoint,
    picture: Pick<MapPicture, "pine" | "pvpZone">,
    inner: number,
    pixelsPerMetre: number,
) {
    const halfWidth = zoneLabelHalfWidth / pixelsPerMetre;
    const halfHeight = zoneLabelHalfHeight / pixelsPerMetre;
    return (
        isDepthLabelInside(
            point,
            picture.pine,
            gameValley,
            inner,
            Infinity,
            halfWidth,
            halfHeight,
        ) &&
        isLabelWithinBearings(
            point,
            picture.pine,
            picture.pvpZone.bearings,
            halfWidth,
            halfHeight,
        )
    );
}

interface ZoneLabelLayout {
    picture: MapPicture;
    space: MapLabelSpace;
    inner: number;
    pixelsPerMetre: number;
}

/** Places the close view's name inside the hatch, near the ground in view. */
function placeLocalZoneLabel({
    picture,
    space,
    inner,
    pixelsPerMetre,
}: ZoneLabelLayout): MapPoint | null {
    const { pine, pvpZone } = picture;
    const [from, to] = pvpZone.bearings;
    const middle = (from + to) / 2;
    const dx = space.center.x - pine.x;
    const dz = space.center.z - pine.z;
    const radius = Math.hypot(dx, dz);
    const relative = Math.atan2(dz, dx) - middle;
    const viewBearing =
        middle + Math.atan2(Math.sin(relative), Math.cos(relative));
    const frame =
        space.width && space.height
            ? readLabelFrame(space, pixelsPerMetre, zoneLabelHalfWidth)
            : null;
    const labelMargin = 26 / pixelsPerMetre;
    const turn = 106 / pixelsPerMetre;
    const reaching = Math.max(inner, radius);
    const angleMargin = Math.atan2(labelMargin, reaching);
    const clockwise = viewBearing < middle ? 1 : -1;
    for (const offset of [
        clockwise,
        -clockwise,
        0,
        clockwise * 2,
        -clockwise * 2,
    ]) {
        const bearing = Math.max(
            from + angleMargin,
            Math.min(
                to - angleMargin,
                viewBearing + Math.atan2(offset * turn, reaching),
            ),
        );
        const outer = readValleyReach(gameValley, bearing);
        if (outer - inner < labelMargin * 2) continue;
        for (const away of [0, -turn, turn]) {
            const metres = Math.max(
                inner + labelMargin,
                Math.min(outer - labelMargin, radius + away),
            );
            const label = readAround(picture, metres, bearing);
            if (
                (!frame || frame.fits(label)) &&
                isZoneLabelInside(label, picture, inner, pixelsPerMetre)
            )
                return label;
        }
    }
    return null;
}

/** Places the name where its full outline fits inside the hatch. */
export function placeZoneName(
    picture: MapPicture,
    labelSpace: MapLabelSpace,
    zoom: number,
    pixelsPerMetre: number,
) {
    const { bearings } = picture.pvpZone;
    const inner = picture.lineRadius + wedgeSetback;
    const { outer } = readPvpZoneShape(picture);
    const overviewLabel = placePvpZoneLabel({
        pine: picture.pine,
        radius: inner + 70,
        minRadius: inner + 10,
        bearings,
        halfSize: gameValley.radius ?? gameValley.halfSize,
        preferredBearing:
            gameValley.radius === undefined
                ? undefined
                : (bearings[0] + bearings[1]) / 2 + zoneNameTurn,
    });
    let label: MapPoint | null = overviewLabel;
    if (pixelsPerMetre && labelSpace.width && labelSpace.height) {
        const frame = readLabelFrame(
            labelSpace,
            pixelsPerMetre,
            zoneLabelHalfWidth,
        );
        const isInside = (point: MapPoint) =>
            isZoneLabelInside(point, picture, inner, pixelsPerMetre);
        const preferred =
            zoom >= districtZoom ? labelSpace.center : overviewLabel;
        label =
            (zoom >= districtZoom
                ? placeLocalZoneLabel({
                      picture,
                      space: labelSpace,
                      inner,
                      pixelsPerMetre,
                  })
                : null) ??
            (frame.fits(overviewLabel) && isInside(overviewLabel)
                ? overviewLabel
                : findVisibleLabel(frame, {
                      pine: picture.pine,
                      start: inner,
                      end: outer,
                      preferred,
                      accepts: isInside,
                  }));
    }
    return label;
}

/** Keeps the next label placement clear of names already placed. */
export function reserveMapLabels(
    space: MapLabelSpace,
    labels: readonly MapPoint[],
    pixelsPerMetre: number,
    halfWidth: number,
    halfHeight: number,
): MapLabelSpace {
    if (!labels.length || !pixelsPerMetre) return space;
    const frame = readLabelFrame(space, pixelsPerMetre, halfWidth);
    return {
        ...space,
        covers: [
            ...space.covers,
            ...labels.map((label) => {
                const { x, z } = frame.project(label);
                return {
                    left: x - halfWidth - 4,
                    right: x + halfWidth + 4,
                    top: z - halfHeight - 4,
                    bottom: z + halfHeight + 4,
                };
            }),
        ],
    };
}
