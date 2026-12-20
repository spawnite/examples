import {
    MapLabel,
    MapMarker,
    MapPingMarker,
    Stack,
    useMapZoom,
    useWorldRead,
    type MapMarkerProps,
    type MapPath,
    formatMarkDistance,
} from "@spawnite/engine";
import { createContext, use, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
    bandNames as deepBandNames,
    isInValleyWedge,
    nameBand,
    readBand,
    readValleyReach,
    wedgeSetback,
} from "../gathering/bands";
import { Seal } from "../hud/Seal";
import {
    createQuery,
    readUnixSeconds,
    type World,
} from "@spawnite/engine/core";
import { isCacheShown, readCacheTakenAt } from "../landmarks/cache";
import { SiteStatesTrait } from "../landmarks/siteStates";
import { readCompass } from "./compassWords";
import { describeSiteMark, listSiteCardNotes, type SiteMark } from "./siteMark";
import {
    describeSignalState,
    signalColor,
    useShownSignals,
    useSignalAction,
} from "./SignalLook";
import { signalReach } from "./signals.plugin";
import {
    readLandmarkSites,
    SiteKind,
    type LandmarkSite,
} from "../landmarks/sites";
import { readLanternTitle } from "../lantern/lantern";
import { LandKind } from "../lantern/mapLands";
import { gameValley, type Valley } from "../lantern/valley";
import { placePvpZoneLabel } from "./pvpZoneLabel";
import { SiegeStage } from "../night/siege";
import { pingLooks, type MapPoint, type ShownPing } from "./mapMarks";
import type { MapLantern, MapPicture, MapSiege } from "./mapPicture";
import { MarkCard, MarkPeekContext, type MarkPointActions } from "./MarkCard";
import {
    HomeGlyph,
    LightPool,
    lineLook,
    MemberGlyph,
    PvpHatch,
    pvpLook,
    SiegeGlyph,
    WaypointGlyph,
} from "./mapGlyphs";
import { readSiteLook, SiteBadge, siteLookClasses } from "./SiteBadge";
import { listGridLines, readGridCell } from "./mapGrid";
import type { MapFilter } from "./mapFilters";
import { useLandmarkSites } from "../landmarks/useLandmarkSites";
import { isDiscoverableSite } from "../landmarks/discovery";
import {
    findVisibleLabel,
    readLabelFrame,
    readVisibleLabelSpan,
    type MapLabelSpace,
} from "./mapLabelSpace";

//  What Last Light draws over the valley's ground, in metres, in three
//  presentations by zoom, as iZurvive sizes its names by a place's weight
//  (its app page, read 2026-11-08). The valley shows the bowl, the bands,
//  the Pine, the lake, the roads, the group and the reader's home; the
//  district adds the homes' names, the sites' kinds and the posts where
//  they cross the line; the local view adds the roads' names
//  and every lantern's level. A mark's full name and what it is stand on
//  its card, at the screen's top right, which a click opens. One accent,
//  the lantern's amber, means light and what is the reader's; the danger
//  red means a siege or player damage.

const ink = "var(--hud-ink)";
const muted = "var(--hud-ink-muted)";
const accent = "var(--hud-accent)";
const danger = "var(--hud-danger)";

/** The zoom the district's marks show from, and the local view's. */
export const districtZoom = 1.8;
export const localZoom = 4.5;

/** Label priorities: what keeps its name where two touch. */
const priority = {
    chosen: 105,
    pine: 100,
    you: 95,
    site: 45,
    home: 80,
    lake: 75,
    member: 70,
    ping: 68,
    siege: 66,
    waypoint: 64,
    line: 60,
    ridge: 55,
    pvp: 52,
    band: 50,
    camp: 40,
    post: 30,
    road: 20,
    grid: 5,
    nearestLight: 90,
} as const;

/** The label classes by weight: a landmark's, a place's and a detail's. */
const labelLarge = "text-[1.125rem] tracking-[0.08em]";
const labelMedium = "text-[0.875rem]";
const labelSmall = "text-[0.75rem]";

/** What the marks a player acts on offer: a waypoint and a ping. */
export interface MarkActions {
    /** The reader's place, for each card's distance; null before it
     *  stands. */
    reader: MapPoint | null;
    /** What a card at a point offers, as `marker` the mark it is of. */
    readPoint(point: MapPoint): MarkPointActions;
}

/** The chosen mark and where its card draws. */
interface MapCardHost {
    selectedId: string | null;
    host: HTMLElement | null;
}

/** The chosen mark's id and the element its card draws in. */
export const MapCardContext = createContext<MapCardHost>({
    selectedId: null,
    host: null,
});

/** A mark a click chooses, its card at the screen's top right while it is
 *  the chosen one. */
function CardMarker({
    card,
    id,
    ...marker
}: MapMarkerProps & { id: string; card: ReactNode }) {
    const { selectedId, host } = use(MapCardContext);
    const isChosen = selectedId === id;
    return (
        <>
            <MapMarker
                id={id}
                interactive
                //  A hover shows the card without its actions in the chosen
                //  card's place, and a click chooses it.
                popup={
                    isChosen ? undefined : <MarkPeek card={card} host={host} />
                }
                {...marker}
            />
            {isChosen && host && createPortal(card, host)}
        </>
    );
}

/** A hovered mark's card without its actions, in the chosen card's place at
 *  the top right, which fits every screen, while the engine's popup plate
 *  it rides stands hidden. ponytail: the engine's map view tells a game
 *  which mark is selected but not which is hovered, so the peek rides the
 *  popup a hover mounts; a hovered-mark callback on `MapImageView` lifts
 *  it. */
function MarkPeek({
    card,
    host,
}: {
    card: ReactNode;
    host: HTMLElement | null;
}) {
    return (
        <>
            <Stack data-mark-peek-anchor className="hidden">
                {null}
            </Stack>
            {host &&
                createPortal(
                    <Stack data-mark-peek>
                        <MarkPeekContext value>{card}</MarkPeekContext>
                    </Stack>,
                    host,
                )}
        </>
    );
}

/** What every layer together reads. */
export interface MapLayersProps {
    picture: MapPicture;
    /** The ground's paths, the roads. */
    paths: readonly MapPath[];
    showsClaims: boolean;
    visibility: Readonly<Record<MapFilter, boolean>>;
    /** The lake's middle and the bowl's ridge, as the bake found them. */
    features: { lake: MapPoint | null; ridge: MapPoint | null };
    waypoint: MapPoint | null;
    pings: readonly ShownPing[];
    actions: MarkActions;
    /** Whether the night has fallen, for the lanterns' words. */
    isNight: boolean;
    labelSpace: MapLabelSpace;
    discoveredSiteIds: readonly string[];
}

/** The Deep's band names, from the line out. */
const bandNames = Object.values(deepBandNames);

/** The bearings the band names stand on, the compass's four points: between
 *  the roads on the diagonals, north first, up the map. */
const nameBearings = [-Math.PI / 2, 0, Math.PI / 2, Math.PI] as const;

/** A point `radius` metres from the Pine on `bearing`. */
function readAround(
    picture: Pick<MapPicture, "pine">,
    radius: number,
    bearing: number,
) {
    return {
        x: picture.pine.x + Math.cos(bearing) * radius,
        z: picture.pine.z + Math.sin(bearing) * radius,
    };
}

/** Where `point` lies, as a card writes it: its depth past the line, how
 *  far and which way from the reader, and its grid cell. `hasDistance`
 *  leaves the way out for another player, whose distance the map never
 *  gives. */
function readPlace(
    actions: MarkActions,
    point: MapPoint,
    hasDistance = true,
): string {
    const { reader } = actions;
    const metres = reader
        ? Math.hypot(point.x - reader.x, point.z - reader.z)
        : 0;
    const way =
        reader && hasDistance
            ? metres < 1
                ? "Here"
                : `${formatMarkDistance(metres)} ${readCompass(
                      Math.atan2(point.z - reader.z, point.x - reader.x),
                  ).toLowerCase()}`
            : null;
    return [
        nameBand(readBand(point.x, point.z)),
        way,
        readGridCell(point.x, point.z),
    ]
        .filter(Boolean)
        .join(" · ");
}

/** The callout grid: faint lines every eighth of the map, and each cell's
 *  name in its north-west corner from the district's view. */
function Grid() {
    const lines = listGridLines();
    const near = lines[0].edge;
    const far = near + lines[0].cell * lines.length;
    const stroke = { stroke: "#e8e2cf", strokeOpacity: 0.12, strokeWidth: 1 };
    return (
        <g data-map-layer-name="grid">
            {lines.slice(1).map(({ edge }) => (
                <g key={edge}>
                    <line
                        x1={edge}
                        y1={near}
                        x2={edge}
                        y2={far}
                        style={stroke}
                    />
                    <line
                        x1={near}
                        y1={edge}
                        x2={far}
                        y2={edge}
                        style={stroke}
                    />
                </g>
            ))}
            {lines.flatMap((column) =>
                lines.map((row) => (
                    <MapLabel
                        key={`${column.letter}${row.number}`}
                        x={column.edge + column.cell * 0.08}
                        z={row.edge + row.cell * 0.06}
                        minZoom={districtZoom}
                        labelPriority={priority.grid}
                        className={`${labelSmall} text-[#e8e2cf]/55`}
                    >
                        {`${column.letter}${row.number}`}
                    </MapLabel>
                )),
            )}
        </g>
    );
}

/** The gradients, the hatch and the lane's head the layers fill with. */
function MapDefs() {
    const { pixelsPerMetre } = useMapZoom();
    const hatchPitch = pixelsPerMetre ? 18 / pixelsPerMetre : 18;
    return (
        <defs>
            <radialGradient id="map-light">
                <stop offset="0%" stopColor="#ffd38a" stopOpacity={0.75} />
                <stop offset="55%" stopColor="#f4a43a" stopOpacity={0.4} />
                <stop offset="100%" stopColor="#f4a43a" stopOpacity={0} />
            </radialGradient>
            <radialGradient id="map-siege">
                <stop offset="0%" stopColor="#ff7a4a" stopOpacity={0.75} />
                <stop offset="45%" stopColor="#e2483d" stopOpacity={0.45} />
                <stop offset="100%" stopColor="#e2483d" stopOpacity={0} />
            </radialGradient>
            <PvpHatch id="map-pvp" pitch={hatchPitch} />
            <marker
                id="map-lane-head"
                viewBox="0 0 10 10"
                refX={5}
                refY={5}
                markerWidth={7}
                markerHeight={7}
                orient="auto-start-reverse"
            >
                <path d="M 0 0 L 10 5 L 0 10 Z" style={{ fill: danger }} />
            </marker>
        </defs>
    );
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

const depthCasing = {
    fill: "none",
    stroke: "#111912",
    strokeOpacity: 0.88,
    strokeWidth: 4,
};

const depthEdge = {
    fill: "none",
    stroke: "#b6c6bd",
    strokeOpacity: 0.8,
    strokeWidth: 1.75,
};

/** The outline of the Deep and the start of each depth. */
function DepthRings({ picture }: Pick<MapLayersProps, "picture">) {
    return (
        <g data-map-layer-name="bands">
            {picture.bandRadii.map((radius) => (
                <g key={radius}>
                    <circle
                        cx={picture.pine.x}
                        cy={picture.pine.z}
                        r={radius}
                        vectorEffect="non-scaling-stroke"
                        style={depthCasing}
                    />
                    <circle
                        data-map-depth-edge
                        cx={picture.pine.x}
                        cy={picture.pine.z}
                        r={radius}
                        vectorEffect="non-scaling-stroke"
                        style={depthEdge}
                    />
                </g>
            ))}
            <circle
                data-map-line
                cx={picture.pine.x}
                cy={picture.pine.z}
                r={picture.lineRadius}
                {...lineLook}
            />
        </g>
    );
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

/** The radial rows of depth names and the mirrored row due west. */
function DepthNames({
    picture,
    labelSpace,
    westNames,
}: Pick<MapLayersProps, "picture" | "labelSpace"> & {
    westNames: readonly MapPoint[][];
}) {
    const { zoom, pixelsPerMetre } = useMapZoom();
    const depthLabelSize = zoom >= districtZoom ? labelMedium : labelSmall;
    const { names, lineBearing } = placeMapDepthNames({
        picture,
        valley: gameValley,
        labelSpace,
        zoom,
        pixelsPerMetre,
        westNames,
    });
    const renderLabels = (rows: readonly MapPoint[][]) =>
        rows.flatMap((places, index) =>
            places.map((place, side) => (
                <MapLabel
                    key={`${bandNames[index]}-${side}`}
                    {...place}
                    labelPriority={priority.band}
                    className={`${depthLabelSize} text-[#dce7df]`}
                >
                    {bandNames[index]}
                </MapLabel>
            )),
        );
    return (
        <g data-map-layer-name="depth-names">
            <MapLabel
                {...readAround(picture, picture.lineRadius - 26, lineBearing)}
                labelPriority={priority.line}
                className={`${labelMedium} text-[var(--hud-accent)]`}
            >
                The line
            </MapLabel>
            {renderLabels(names)}
            <g data-map-west-depth-row>{renderLabels(westNames)}</g>
        </g>
    );
}

/** Whether `valley`'s map is its circle, whose rim is the world's edge,
 *  rather than its whole square. */
export function isRoundMap(valley: Valley = gameValley) {
    return valley.radius !== undefined;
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

/** The dark casing under the PvP zone's red edge. */
const pvpCasing = {
    fill: "none",
    stroke: "#0b0c0a",
    strokeOpacity: 0.92,
    strokeWidth: 7,
};

/** Radians the overview's zone name stands north of the wedge's middle,
 *  where the depths' names run: a little above their row, near the
 *  wedge's middle. */
const zoneNameTurn = Math.PI / 36;

const zoneLabelHalfWidth = 54;
const zoneLabelHalfHeight = 12;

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
function placeZoneName(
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

/** The dark player damage is on: the wedge from its setback past the line
 *  out to the map's edge, washed and hatched in the danger red inside a
 *  whole red edge, so where it begins and ends reads at a glance. */
function PvpZone({
    picture,
    label,
}: Pick<MapLayersProps, "picture"> & { label: MapPoint | null }) {
    const { bearings, name } = picture.pvpZone;
    const inner = picture.lineRadius + wedgeSetback;
    const { outer, clip } = readPvpZoneShape(picture);
    const clipId = useId();
    const wedgeId = useId();
    const { x, z } = picture.pine;
    const point = (radius: number, bearing: number) =>
        `${x + Math.cos(bearing) * radius} ${z + Math.sin(bearing) * radius}`;
    const path = `M ${point(inner, bearings[0])} L ${point(outer, bearings[0])} A ${outer} ${outer} 0 0 1 ${point(outer, bearings[1])} L ${point(inner, bearings[1])} A ${inner} ${inner} 0 0 0 ${point(inner, bearings[0])} Z`;
    return (
        <g data-map-layer-name="pvp">
            {clip && (
                <clipPath id={clipId}>
                    <rect
                        x={clip.minX}
                        y={clip.minZ}
                        width={clip.maxX - clip.minX}
                        height={clip.maxZ - clip.minZ}
                    />
                </clipPath>
            )}
            {clip && (
                <clipPath id={wedgeId}>
                    <path d={path} />
                </clipPath>
            )}
            <g clipPath={clip ? `url(#${clipId})` : undefined}>
                <path d={path} {...pvpLook.wash} />
                <path d={path} fill="url(#map-pvp)" />
                <path
                    d={path}
                    vectorEffect="non-scaling-stroke"
                    style={pvpCasing}
                />
                <path
                    d={path}
                    data-map-pvp-edge
                    vectorEffect="non-scaling-stroke"
                    {...pvpLook.edge}
                />
            </g>
            {/* The square's own side closes the edge where it cuts the
                wedge, drawn inside the wedge alone. */}
            {clip && (
                <g data-map-pvp-side clipPath={`url(#${wedgeId})`}>
                    <rect
                        x={clip.minX}
                        y={clip.minZ}
                        width={clip.maxX - clip.minX}
                        height={clip.maxZ - clip.minZ}
                        vectorEffect="non-scaling-stroke"
                        style={pvpCasing}
                    />
                    <rect
                        x={clip.minX}
                        y={clip.minZ}
                        width={clip.maxX - clip.minX}
                        height={clip.maxZ - clip.minZ}
                        vectorEffect="non-scaling-stroke"
                        {...pvpLook.edge}
                    />
                </g>
            )}
            {label && (
                <MapLabel
                    {...label}
                    labelPriority={priority.pvp}
                    className={`${labelLarge} text-[var(--hud-harm-ink)]`}
                >
                    {name}
                </MapLabel>
            )}
        </g>
    );
}

/** The ground's roads, a light line on a dark casing, wider at the
 *  valley's view, and each road's name from the local view. The post
 *  where a road crosses the line is a landmark, which `Landmarks` draws. */
function Roads({ paths, picture }: Pick<MapLayersProps, "paths" | "picture">) {
    const { zoom } = useMapZoom();
    //  Thinner from afar, so the four roads do not draw an X over the
    //  valley before its ground reads.
    const width = zoom < districtZoom ? 1.5 : 2;
    const casing = zoom < districtZoom ? 0.45 : 0.7;
    return (
        <g data-map-layer-name="roads" fill="none">
            {paths.map((road, index) => {
                const points = road.points
                    .map(([x, z]) => `${x},${z}`)
                    .join(" ");
                return (
                    // The paths never reorder: a map's paths are its file's.
                    // eslint-disable-next-line react/no-array-index-key
                    <g key={index}>
                        <polyline
                            points={points}
                            style={{
                                stroke: "#1a160f",
                                strokeOpacity: casing,
                                strokeWidth: width + 2.5,
                            }}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                        <polyline
                            points={points}
                            style={{
                                stroke: "#efe2c2",
                                strokeOpacity: 0.95,
                                strokeWidth: width,
                            }}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </g>
                );
            })}
            {paths.map((road, index) => {
                const [x, z] = road.points[road.points.length - 1];
                const bearing = Math.atan2(
                    z - picture.pine.z,
                    x - picture.pine.x,
                );
                const words = readCompass(bearing);
                const middle = readAround(
                    picture,
                    picture.lineRadius * 0.55,
                    bearing,
                );
                return (
                    // eslint-disable-next-line react/no-array-index-key
                    <g key={`name-${index}`}>
                        <MapLabel
                            {...middle}
                            minZoom={localZoom}
                            labelPriority={priority.road}
                            className={`${labelSmall} text-[#efe2c2]`}
                        >
                            {`${words} road`}
                        </MapLabel>
                    </g>
                );
            })}
        </g>
    );
}

/** The valley's own names: the lake and the ridge, where the bake found
 *  them. */
function PlaceNames({ features }: Pick<MapLayersProps, "features">) {
    return (
        <g data-map-layer-name="names">
            {features.lake && (
                <MapLabel
                    {...features.lake}
                    labelPriority={priority.lake}
                    className={`${labelLarge} text-[#cfe3e6] italic`}
                >
                    Stillwater
                </MapLabel>
            )}
            {features.ridge && (
                <MapLabel
                    {...features.ridge}
                    labelPriority={priority.ridge}
                    className={`${labelMedium} text-[#e6dcc4] italic`}
                >
                    Greyback Ridge
                </MapLabel>
            )}
        </g>
    );
}

/** The Pine's silhouette on a 42-unit square, which the compass shares. */
export const pineGlyph =
    "M 21 4 L 27 13 L 24.5 13 L 30 20 L 26.5 20 L 32.5 28 L 23 28 L 23 35 L 19 35 L 19 28 L 9.5 28 L 15.5 20 L 12 20 L 17.5 13 L 15 13 Z";

const pineMarkSize = 42;

/** The Pine on its plaza: the world's one landmark, at every zoom, drawn
 *  as a tall pine's silhouette in gold. */
function Pine({
    picture,
    actions,
    labelSpace,
}: Pick<MapLayersProps, "picture" | "actions" | "labelSpace">) {
    const { pixelsPerMetre } = useMapZoom();
    //  Its event's notice (B-12): the plaza ringed in the danger red, and
    //  the label the gather's countdown or the wave.
    const notice = picture.pineNotice;
    const ring = notice ? danger : accent;
    //  The plain name can stand on any side of the glyph. The Pine's
    //  event notice keeps its own caption and card.
    const frame = pixelsPerMetre
        ? readLabelFrame(labelSpace, pixelsPerMetre, 49)
        : null;
    const glyph = frame?.project(picture.pine);
    const halfMark = pineMarkSize / 2;
    const glyphIsVisible =
        glyph &&
        glyph.x + halfMark > 0 &&
        glyph.x - halfMark < labelSpace.width &&
        glyph.z + halfMark > 0 &&
        glyph.z - halfMark < labelSpace.height;
    const pineName =
        notice || !frame || !glyphIsVisible
            ? null
            : [
                  [0, -54],
                  [86, 0],
                  [-86, 0],
                  [0, 67],
              ]
                  .map(([x, z]) => ({
                      x: picture.pine.x + x / pixelsPerMetre,
                      z: picture.pine.z + z / pixelsPerMetre,
                  }))
                  .find((point) => frame.fits(point));

    return (
        <g data-map-layer-name="pine">
            <circle
                cx={picture.pine.x}
                cy={picture.pine.z}
                r={picture.plazaRadius}
                style={{
                    fill: ring,
                    fillOpacity: 0.09,
                    stroke: ring,
                    strokeOpacity: 0.6,
                    strokeWidth: notice ? 3 : 1.5,
                }}
            />
            <CardMarker
                id="pine"
                {...picture.pine}
                size={pineMarkSize}
                label={notice ? `${notice.title}: ${notice.fact}` : undefined}
                labelPriority={priority.pine}
                className="text-[#f2cf6b] [&_text]:text-[1.125rem]"
                name="The Pine"
                card={
                    <MarkCard
                        title="The Pine"
                        place={readPlace(actions, picture.pine)}
                        icon={
                            <svg viewBox="0 0 42 42" width="100%" height="100%">
                                <PineGlyph />
                            </svg>
                        }
                        {...(notice && {
                            state: `${notice.title}: ${notice.fact}`,
                            stateTone: "danger" as const,
                        })}
                        lines={[
                            "The safest ground in the valley, and your stash.",
                            "Every held night feeds it. Its plaza makes ammunition for anyone.",
                        ]}
                        noun="the Pine"
                        point={actions.readPoint(picture.pine)}
                    />
                }
            >
                <PineGlyph />
            </CardMarker>
            {pineName && (
                <MapLabel
                    {...pineName}
                    labelPriority={priority.pine}
                    className={`${labelLarge} text-[#f2cf6b]`}
                >
                    The Pine
                </MapLabel>
            )}
        </g>
    );
}

/** The Pine's mark in a 42 px box: its silhouette in gold on a disc. */
function PineGlyph() {
    return (
        <>
            <circle
                cx={21}
                cy={21}
                r={20}
                style={{
                    fill: "#0d120e",
                    fillOpacity: 0.85,
                    stroke: "#f2cf6b",
                    strokeWidth: 2,
                }}
            />
            <path d={pineGlyph} style={{ fill: "#f2cf6b" }} />
        </>
    );
}

/** What a site's kind is on the map: its short name under its mark, what
 *  its card's action calls it, and its card's lines: what stands there, the
 *  reward, and how it differs from the other kinds. */
const siteCards: Readonly<
    Record<
        LandmarkSite["kind"],
        { short: string; noun: string; lines: readonly [string, string] }
    >
> = {
    [SiteKind.WatchFort]: {
        short: "Fort",
        noun: "the Fort",
        lines: [
            "A guardian and its watch. Its fall can give your group this depth's spark to raise your lantern.",
            "Its chest: embers and a heal for each fighter who earns a share. Hard alone.",
        ],
    },
    [SiteKind.BurntCamp]: {
        short: "Camp",
        noun: "the camp",
        lines: [
            "A few guards round a fire, the quickest fight in the Deep.",
            "Their last fall stands a chest of embers, with a chance of more.",
        ],
    },
    [SiteKind.RoadPost]: {
        short: "Post",
        noun: "the post",
        lines: [
            "A safe light at the forest's edge. It heals you and opens your stash.",
            "No guards and no chest: the last stop before the Deep.",
        ],
    },
    [SiteKind.SulfurWorking]: {
        short: "Sulfur",
        noun: "the working",
        lines: [
            "Guards watch several sulfur veins. Mine them for crafted rounds.",
            "No chest. Bring a pick.",
        ],
    },
    [SiteKind.PvpCache]: {
        short: "Cache",
        noun: "the cache",
        lines: [
            "Clear the pack, then open the cache first to claim its embers and a surprise.",
            "It stands again every half hour, where players can hurt you.",
        ],
    },
    [SiteKind.Heart]: {
        short: "Heart",
        noun: "the Heart",
        lines: [
            "The strongest guardian in the valley. Its fall can give your group the deepest spark.",
            "Its chest: embers and a heal for each fighter who earns a share. Come as a group.",
        ],
    },
};

/** The legend's filter a site's kind shows under, or null for one no
 *  filter hides. */
const siteFilters: Readonly<Record<LandmarkSite["kind"], MapFilter | null>> = {
    [SiteKind.WatchFort]: "forts",
    [SiteKind.Heart]: "forts",
    [SiteKind.SulfurWorking]: "workings",
    [SiteKind.RoadPost]: "posts",
    [SiteKind.BurntCamp]: null,
    [SiteKind.PvpCache]: null,
};

/** A site's card on the map: its kind's words, its signal's state while
 *  one shows with its own state among the lines, its own state otherwise,
 *  and Signal for help beside the map's own actions at a site a fight
 *  stands at. */
function SiteCard({
    site,
    actions,
    signalLeft,
    mark,
}: {
    site: LandmarkSite;
    actions: MarkActions;
    signalLeft: string | null;
    mark: SiteMark | null;
}) {
    const signal = useSignalAction(site, actions.reader);
    const { noun, lines } = siteCards[site.kind];
    return (
        <MarkCard
            title={site.name}
            place={readPlace(actions, site.middle)}
            icon={
                <SiteBadge
                    kind={site.kind}
                    look={readSiteLook(mark, signalLeft !== null)}
                />
            }
            {...(signalLeft
                ? {
                      state: describeSignalState(signalLeft),
                      stateTone: "signal" as const,
                  }
                : mark && { state: mark.state, stateTone: mark.tone })}
            lines={[...listSiteCardNotes(mark, signalLeft !== null), ...lines]}
            noun={noun}
            point={actions.readPoint(site.middle)}
            actions={signal ? [signal] : []}
        />
    );
}

/** Each guarded site's mark at the world's second, by site id, as plain
 *  records `useWorldRead` compares by value. */
function readSiteMarks(world: World): Record<string, SiteMark> {
    const now = readUnixSeconds(world);
    const takenAt = readCacheTakenAt(world);
    const entries = world
        .queryFirst(siteStateLedgers)
        ?.get(SiteStatesTrait)?.entries;
    const marks: Record<string, SiteMark> = {};
    for (const site of readLandmarkSites(world)) {
        const entry = entries?.find((each) => each.site === site.id) ?? null;
        const mark = describeSiteMark(site, entry, now, takenAt);
        if (mark) marks[site.id] = mark;
    }
    return marks;
}

const siteStateLedgers = createQuery(SiteStatesTrait);

/** The id a site's mark is chosen by. */
export const readSiteMarkId = (site: LandmarkSite) => `site-${site.id}`;

/** Public landmarks and the camps, forts and workings the reader has visited. */
export function isLandmarkShown(
    site: LandmarkSite,
    { discoveredSiteIds, isCacheMarked }: LandmarkVisibility,
) {
    if (site.kind === SiteKind.PvpCache) return isCacheMarked;
    return !isDiscoverableSite(site) || discoveredSiteIds.includes(site.id);
}

interface LandmarkVisibility {
    discoveredSiteIds: readonly string[];
    isCacheMarked: boolean;
}

/** The Deep's sites, each its kind's badge at every zoom, whose look says
 *  its state, and its kind's short name from the district's view: its
 *  whole name once it is chosen. A signalled site takes the flare's colour
 *  and a ring of the signal's reach, and its label the countdown. */
function Landmarks({
    actions,
    visibility,
    discoveredSiteIds,
}: Pick<MapLayersProps, "actions" | "visibility" | "discoveredSiteIds">) {
    const { selectedId } = use(MapCardContext);
    const allSites = useLandmarkSites();
    const marks = useWorldRead(readSiteMarks);
    //  The zone's cache shows while it stands and from 5 minutes before
    //  the next.
    const isCacheMarked = useWorldRead((read) =>
        isCacheShown(readCacheTakenAt(read), readUnixSeconds(read)),
    );
    const shownSignals = useShownSignals();
    const signalledIds = shownSignals.map((shown) => shown.site.id);
    const sites = allSites.filter((site) => {
        const filter = siteFilters[site.kind];
        //  A signalled site, and the one chosen, show whatever is off.
        return (
            (filter === null ||
                visibility[filter] ||
                signalledIds.includes(site.id) ||
                selectedId === readSiteMarkId(site)) &&
            isLandmarkShown(site, { discoveredSiteIds, isCacheMarked })
        );
    });
    return (
        <g data-map-layer-name="landmarks">
            {shownSignals.map(({ site }) => (
                <circle
                    key={`signal-${site.id}`}
                    cx={site.middle.x}
                    cy={site.middle.z}
                    r={signalReach}
                    style={{
                        fill: signalColor,
                        fillOpacity: 0.14,
                        stroke: signalColor,
                        strokeOpacity: 0.85,
                        strokeWidth: 3,
                    }}
                />
            ))}
            {sites.map((site) => {
                const signalLeft =
                    shownSignals.find((shown) => shown.site.id === site.id)
                        ?.left ?? null;
                const mark = marks[site.id] ?? null;
                const look = readSiteLook(mark, signalLeft !== null);
                const id = readSiteMarkId(site);
                const isChosen = selectedId === id;
                const name = isChosen ? site.name : siteCards[site.kind].short;
                return (
                    <CardMarker
                        key={site.id}
                        id={id}
                        x={site.middle.x}
                        z={site.middle.z}
                        size={30}
                        label={
                            signalLeft
                                ? `${name}: help called, ${signalLeft}`
                                : name
                        }
                        labelMinZoom={isChosen || signalLeft ? 0 : districtZoom}
                        labelPriority={
                            isChosen ? priority.chosen : priority.site
                        }
                        className={siteLookClasses[look]}
                        name={site.name}
                        card={
                            <SiteCard
                                site={site}
                                actions={actions}
                                signalLeft={signalLeft}
                                mark={mark}
                            />
                        }
                    >
                        <SiteBadge kind={site.kind} look={look} />
                    </CardMarker>
                );
            })}
        </g>
    );
}

/** The stroke of a land by whose it is: the reader's in the accent, a
 *  friend's in the ink, a stranger's muted and dashed. */
const landStrokes: Readonly<
    Record<LandKind, { color: string; width: number; dash?: string }>
> = {
    [LandKind.Own]: { color: accent, width: 2 },
    [LandKind.Friend]: { color: ink, width: 1.5 },
    [LandKind.Stranger]: { color: muted, width: 1, dash: "4 3" },
};

/** The light each lantern casts, and its land: the light coverage, a
 *  layer the legend turns off, and in the claim view the ground the
 *  reader's next lantern may not take. */
function LightCoverage({
    lanterns,
    showsClaims,
    isNight,
}: {
    lanterns: readonly MapLantern[];
    showsClaims: boolean;
    isNight: boolean;
}) {
    return (
        <g
            data-map-layer-name="light"
            className={isNight ? "[&_[data-map-pool]]:mix-blend-screen" : ""}
        >
            {lanterns.map((lantern) =>
                lantern.isLit ? (
                    <g key={`light-${lantern.x}-${lantern.z}`}>
                        <LightPool
                            x={lantern.x}
                            z={lantern.z}
                            radius={lantern.lightRadius * (isNight ? 1.8 : 1.5)}
                            opacity={
                                (lantern.isLow ? 0.55 : 1) * (isNight ? 1 : 0.8)
                            }
                        />
                        {isNight && (
                            <circle
                                cx={lantern.x}
                                cy={lantern.z}
                                r={lantern.lightRadius}
                                fill="none"
                                style={{
                                    stroke: "#ffcf7a",
                                    strokeOpacity: lantern.isLow ? 0.5 : 0.9,
                                    strokeWidth: 1.5,
                                }}
                            />
                        )}
                    </g>
                ) : null,
            )}
            {lanterns.map((lantern) => {
                const stroke = landStrokes[lantern.kind];
                return (
                    <circle
                        key={`land-${lantern.x}-${lantern.z}`}
                        data-map-land={lantern.kind}
                        cx={lantern.x}
                        cy={lantern.z}
                        r={lantern.landRadius}
                        fill="none"
                        strokeDasharray={stroke.dash}
                        style={{
                            stroke: stroke.color,
                            strokeWidth: stroke.width,
                        }}
                    />
                );
            })}
            {showsClaims &&
                lanterns
                    .filter((lantern) => lantern.keepOutRadius > 0)
                    .map((lantern) => (
                        <circle
                            key={`keep-${lantern.x}-${lantern.z}`}
                            cx={lantern.x}
                            cy={lantern.z}
                            r={lantern.keepOutRadius}
                            fill="none"
                            strokeDasharray="3 3"
                            style={{
                                stroke: danger,
                                strokeOpacity: 0.7,
                                strokeWidth: 1,
                            }}
                        />
                    ))}
        </g>
    );
}

/** A lantern's state in words and the mark's look: lit, low or dark. */
function readLanternState(lantern: MapLantern) {
    if (!lantern.isLit) return "Dark";
    return lantern.isLow ? "Lit, fuel low" : "Lit";
}

/** Pixels from the reader's mark within which their home's label would run
 *  under it: the mark's 60 px box and the label's height. */
const ownLabelReach = 64;

/** Every lantern's mark: a home as a house, with its card. The legend's homes filter hides every one but the
 *  reader's own home. */
function LanternMarks({
    lanterns,
    visibility,
    actions,
    isNight,
}: Pick<MapLayersProps, "visibility" | "actions" | "isNight"> & {
    lanterns: readonly MapLantern[];
}) {
    //  At night the nearest lit lantern names itself, the refuge to run to.
    const { reader } = actions;
    const { pixelsPerMetre } = useMapZoom();
    const nearest =
        isNight && reader
            ? lanterns
                  .filter((lantern) => lantern.isLit)
                  .reduce<MapLantern | null>(
                      (best, lantern) =>
                          !best ||
                          Math.hypot(
                              lantern.x - reader.x,
                              lantern.z - reader.z,
                          ) < Math.hypot(best.x - reader.x, best.z - reader.z)
                              ? lantern
                              : best,
                      null,
                  )
            : null;
    return (
        <g data-map-layer-name="lanterns">
            {lanterns.map((lantern) => {
                const isNearest = lantern === nearest;
                const nearestLabel =
                    isNearest && reader
                        ? `${lantern.isReaders ? "Home, n" : "N"}earest light, ${formatMarkDistance(Math.hypot(lantern.x - reader.x, lantern.z - reader.z))}`
                        : undefined;
                //  The reader's own home shows with the others off: it is
                //  where they are going.
                if (!visibility.homes && !lantern.isReaders) return null;
                const state = readLanternState(lantern);
                const title = readLanternTitle({
                    isReaders: lantern.isReaders,
                    ownerName: lantern.ownerName,
                });
                const id = `lantern-${lantern.x}-${lantern.z}`;
                const card = (
                    <MarkCard
                        title={title}
                        place={readPlace(actions, lantern)}
                        icon={
                            lantern.isReaders ? (
                                <Seal level={lantern.level} size={48} />
                            ) : (
                                <svg
                                    viewBox="0 0 24 24"
                                    width="100%"
                                    height="100%"
                                >
                                    <HomeGlyph lantern={lantern} color={ink} />
                                </svg>
                            )
                        }
                        state={`Level ${lantern.level} · ${state}`}
                        stateTone={
                            lantern.isLit
                                ? lantern.isLow
                                    ? "low"
                                    : "lit"
                                : "dark"
                        }
                        lines={
                            isNight && lantern.isLit
                                ? ["A refuge from the dark."]
                                : []
                        }
                        noun={lantern.isReaders ? "your home" : "this home"}
                        point={actions.readPoint(lantern)}
                    />
                );
                const color = lantern.isReaders
                    ? accent
                    : lantern.kind === LandKind.Friend
                      ? ink
                      : muted;
                const isOwnHome = lantern.isReaders;
                //  The reader's home carries its distance, by day and night
                //  alike, the figure the compass gives.
                //  Within the reader's mark's reach on the screen it drops its
                //  words, which would run under that mark.
                const ownMetres = reader
                    ? Math.hypot(lantern.x - reader.x, lantern.z - reader.z)
                    : null;
                const ownLabel =
                    ownMetres === null
                        ? "Home"
                        : ownMetres * pixelsPerMetre < ownLabelReach
                          ? undefined
                          : `Home · ${formatMarkDistance(ownMetres)}`;
                return (
                    <CardMarker
                        key={id}
                        id={id}
                        x={lantern.x}
                        z={lantern.z}
                        size={isOwnHome ? 30 : 20}
                        label={
                            isOwnHome
                                ? ownLabel
                                : (nearestLabel ??
                                  lantern.ownerName ??
                                  undefined)
                        }
                        labelMinZoom={
                            lantern.isReaders || isNearest ? 0 : districtZoom
                        }
                        labelPriority={
                            isNearest
                                ? priority.nearestLight
                                : lantern.isReaders
                                  ? priority.home
                                  : priority.camp
                        }
                        name={title}
                        card={card}
                        clampToEdge={lantern.isReaders}
                        className={
                            isOwnHome
                                ? "text-[var(--hud-accent)] [&_text]:text-[0.875rem]"
                                : lantern.isReaders
                                  ? "text-[var(--hud-accent)]"
                                  : "text-[var(--hud-ink)]"
                        }
                    >
                        <svg viewBox="0 0 24 24" width="100%" height="100%">
                            <HomeGlyph
                                lantern={lantern}
                                color={color}
                                isOwn={isOwnHome}
                            />
                        </svg>
                    </CardMarker>
                );
            })}
        </g>
    );
}

/** Metres past a lantern's light a lane's arrow starts, and ends short. */
const laneOut = 70;
const laneShort = 6;

/** The words of a fought siege's stage. */
const siegeStages: Partial<Record<SiegeStage, string>> = {
    [SiegeStage.Ready]: "The bell has rung",
    [SiegeStage.Wave]: "A wave is coming",
    [SiegeStage.Gap]: "Between waves",
};

/** A siege's glow, its lanes and its mark. */
function Siege({ siege, actions }: { siege: MapSiege; actions: MarkActions }) {
    const glow = Math.max(siege.lightRadius * 4, 60);
    const title = siege.isReaders
        ? "Your home is under attack"
        : "A home under attack";
    return (
        <g data-map-siege={siege.stage}>
            <circle cx={siege.x} cy={siege.z} r={glow} fill="url(#map-siege)" />
            {siege.laneBearings.map((bearing) => {
                const from = siege.lightRadius + laneOut;
                const to = siege.lightRadius + laneShort;
                return (
                    <line
                        key={bearing}
                        data-map-lane
                        x1={siege.x + Math.cos(bearing) * from}
                        y1={siege.z + Math.sin(bearing) * from}
                        x2={siege.x + Math.cos(bearing) * to}
                        y2={siege.z + Math.sin(bearing) * to}
                        markerEnd="url(#map-lane-head)"
                        strokeDasharray="6 4"
                        style={{ stroke: danger, strokeWidth: 2.5 }}
                    />
                );
            })}
            <CardMarker
                id={`siege-${siege.x}-${siege.z}`}
                x={siege.x}
                z={siege.z}
                size={26}
                label={siege.isReaders ? "Your lantern" : undefined}
                labelPriority={priority.siege}
                name={title}
                className="text-[var(--hud-harm-ink)]"
                card={
                    <MarkCard
                        title={title}
                        place={readPlace(actions, siege)}
                        icon={
                            <svg viewBox="0 0 24 24" width="100%" height="100%">
                                <SiegeGlyph />
                            </svg>
                        }
                        state={siegeStages[siege.stage] ?? "Fought"}
                        stateTone="danger"
                        lines={[
                            `Creatures come by ${siege.laneBearings.length} ${siege.laneBearings.length === 1 ? "lane" : "lanes"}.`,
                            ...(siege.isReaders
                                ? []
                                : ["Walk to its glow and help hold it."]),
                        ]}
                        noun={siege.isReaders ? "your home" : "this home"}
                        point={actions.readPoint(siege)}
                    />
                }
            >
                {/*  Over the home's own mark, which stands under it. */}
                <svg
                    viewBox="0 0 24 24"
                    y={-24}
                    width="100%"
                    height="100%"
                    overflow="visible"
                >
                    <SiegeGlyph />
                </svg>
            </CardMarker>
        </g>
    );
}

/** The reader's waypoint: a pin, a dashed line from the reader to it, and
 *  how far it is. */
function Waypoint({
    waypoint,
    actions,
}: {
    waypoint: MapPoint;
    actions: MarkActions;
}) {
    const { reader } = actions;
    const metres = reader
        ? Math.hypot(waypoint.x - reader.x, waypoint.z - reader.z)
        : null;
    return (
        <g data-map-layer-name="waypoint">
            {reader && (
                <line
                    data-map-route
                    x1={reader.x}
                    y1={reader.z}
                    x2={waypoint.x}
                    y2={waypoint.z}
                    strokeDasharray="2 5"
                    strokeLinecap="round"
                    style={{
                        stroke: "#f2f0e6",
                        strokeOpacity: 0.85,
                        strokeWidth: 2,
                    }}
                />
            )}
            <CardMarker
                id="waypoint"
                {...waypoint}
                size={26}
                label={
                    metres === null
                        ? "Your waypoint"
                        : formatMarkDistance(metres)
                }
                labelPriority={priority.waypoint}
                name="Your waypoint"
                clampToEdge
                className="text-[#f2f0e6]"
                card={
                    <MarkCard
                        title="Your waypoint"
                        place={readPlace(actions, waypoint)}
                        icon={
                            <svg viewBox="0 0 26 26" width="100%" height="100%">
                                <WaypointGlyph />
                            </svg>
                        }
                        lines={["It clears when you reach it."]}
                        noun="this spot"
                        point={actions.readPoint(waypoint)}
                    />
                }
            >
                <WaypointGlyph />
            </CardMarker>
        </g>
    );
}

/** One of the group's pings: its kind's glyph in its colour, pulsing,
 *  with its sender's name. */
function Ping({ ping, actions }: { ping: ShownPing; actions: MarkActions }) {
    const look = pingLooks[ping.kind];
    const id = `ping-${ping.sender}`;
    const { selectedId, host } = use(MapCardContext);
    const badge = (
        <g style={{ color: look.color }}>
            <circle
                cx={13}
                cy={13}
                r={12}
                style={{
                    fill: "#0d0f0c",
                    fillOpacity: 0.85,
                    stroke: look.color,
                    strokeWidth: 2,
                }}
            />
            <path
                d={look.glyph}
                transform="translate(4.5 4.5) scale(0.7)"
                style={{ fill: look.color }}
            />
        </g>
    );
    return (
        <>
            <MapPingMarker
                id={id}
                interactive
                x={ping.x}
                z={ping.z}
                size={26}
                label={`${ping.senderName}: ${look.word}`}
                labelPriority={priority.ping}
                name={`${look.word}, from ${ping.senderName}`}
                clampToEdge
                className={look.textClass}
            >
                {badge}
            </MapPingMarker>
            {selectedId === id &&
                host &&
                createPortal(
                    <MarkCard
                        title={look.word}
                        place={readPlace(actions, ping)}
                        icon={
                            <svg viewBox="0 0 26 26" width="100%" height="100%">
                                {badge}
                            </svg>
                        }
                        lines={[`A ping from ${ping.senderName}.`]}
                        noun="this ping"
                        point={actions.readPoint(ping)}
                    />,
                    host,
                )}
        </>
    );
}

/** Degrees an SVG turns a mark for `yawRadians`, as `MapMarker` turns
 *  one: clockwise on screen, so a yaw toward -x turns left. */
function readTurnDegrees(yawRadians: number) {
    return Math.round((-yawRadians * 18000) / Math.PI) / 100;
}

/** The group's members: each in their number's shape and colour, with
 *  their name and a notch the way they face, held at the edge while off
 *  the view. The notch turns inside the mark, so the number stays
 *  upright and the two clamp together. */
function Members({
    picture,
    actions,
}: Pick<MapLayersProps, "picture" | "actions">) {
    return (
        <g data-map-layer-name="group">
            {picture.members.map((member) => (
                <CardMarker
                    key={member.id}
                    id={`member-${member.id}`}
                    x={member.x}
                    z={member.z}
                    size={18}
                    label={member.name}
                    labelPriority={priority.member}
                    name={member.name}
                    clampToEdge
                    className="text-[var(--hud-ink)]"
                    card={
                        <MarkCard
                            title={member.name}
                            //  Never how far: the map gives no player's
                            //  distance.
                            place={readPlace(actions, member, false)}
                            icon={
                                <svg
                                    viewBox="0 0 18 18"
                                    width="100%"
                                    height="100%"
                                >
                                    <MemberGlyph look={member.look} />
                                </svg>
                            }
                            lines={["In your group."]}
                            noun={member.name}
                            //  No waypoint and no ping: a pin on a player's
                            //  place would outlast their place in the group.
                            point={{ waypoint: null, ping: null }}
                        />
                    }
                >
                    <path
                        d="M 9 -6 L 13.5 0.5 L 4.5 0.5 Z"
                        transform={`rotate(${readTurnDegrees(member.yawRadians)} 9 9)`}
                        style={{
                            fill: member.look.color,
                            stroke: "#0b0c0a",
                            strokeWidth: 1.5,
                            strokeLinejoin: "round",
                        }}
                    />
                    <MemberGlyph look={member.look} />
                </CardMarker>
            ))}
        </g>
    );
}

/** Keeps the next label placement clear of names already placed. */
function reserveMapLabels(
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

/** Everything Last Light draws over its map, under the reader's arrow. */
export function MapLayers({
    picture,
    paths,
    showsClaims,
    visibility,
    features,
    waypoint,
    pings,
    actions,
    isNight,
    labelSpace,
    discoveredSiteIds,
}: MapLayersProps) {
    const { zoom, pixelsPerMetre } = useMapZoom();
    const labelHalfWidth = zoom >= districtZoom ? 28 : 24;
    const westNames =
        isRoundMap() && pixelsPerMetre && labelSpace.width && labelSpace.height
            ? placeBandNames({
                  picture,
                  valley: gameValley,
                  westRow: true,
                  space: labelSpace,
                  pixelsPerMetre,
                  labelHalfWidth,
              })
            : [];
    const zoneSpace = reserveMapLabels(
        labelSpace,
        westNames.flat(),
        pixelsPerMetre,
        labelHalfWidth,
        9,
    );
    const zoneLabel = placeZoneName(picture, zoneSpace, zoom, pixelsPerMetre);
    const depthSpace = reserveMapLabels(
        labelSpace,
        zoneLabel ? [zoneLabel] : [],
        pixelsPerMetre,
        zoneLabelHalfWidth,
        zoneLabelHalfHeight,
    );
    return (
        <>
            <MapDefs />
            <Grid />
            <DepthRings picture={picture} />
            <Roads paths={paths} picture={picture} />
            <PlaceNames features={features} />
            {visibility.light && (
                <LightCoverage
                    lanterns={picture.lanterns}
                    showsClaims={showsClaims}
                    isNight={isNight}
                />
            )}
            <PvpZone picture={picture} label={zoneLabel} />
            <DepthNames
                picture={picture}
                labelSpace={depthSpace}
                westNames={westNames}
            />
            <LanternMarks
                lanterns={picture.lanterns}
                visibility={visibility}
                actions={actions}
                isNight={isNight}
            />
            <Pine picture={picture} actions={actions} labelSpace={labelSpace} />
            <Landmarks
                actions={actions}
                visibility={visibility}
                discoveredSiteIds={discoveredSiteIds}
            />
            {visibility.siege &&
                picture.sieges.map((siege) => (
                    <Siege
                        key={`${siege.x}-${siege.z}`}
                        siege={siege}
                        actions={actions}
                    />
                ))}
            {visibility.personal && waypoint && (
                <Waypoint waypoint={waypoint} actions={actions} />
            )}
            {visibility.group && (
                <>
                    <Members picture={picture} actions={actions} />
                    {pings.map((ping) => (
                        <Ping key={ping.sender} ping={ping} actions={actions} />
                    ))}
                </>
            )}
        </>
    );
}
