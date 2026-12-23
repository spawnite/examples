import { MapMarker, readMap } from "@spawnite/engine";
import { Anchor, Beer, type LucideIcon } from "lucide-react";
import { createElement, type ReactNode } from "react";
import { harbourPlaces, tradeStallName } from "../../../maps/harbourPlaces";
import { FarmMap, mapFiles } from "../../maps";

//  The places a player steers by, as Stardew Valley's map marks its
//  shops, its bridges and the mine: each an icon at its place, named for
//  a reader, kept at its pixel size at any zoom, and the stalls'
//  striped awnings drawn in metres beside the roofs.

/** A prop a map file stands, with its kind and its place. */
export interface MapProp {
    name: string;
    kind: string;
    fields: Record<string, unknown>;
    x: number;
    z: number;
    yaw: number;
}

/** The props `map`'s file stands, by name. */
export function readProps(map: FarmMap): MapProp[] {
    return Object.entries(readMap(mapFiles[map]).props ?? {}).flatMap(
        ([name, prop]) => {
            //  A prop placed by its model's file names no kind.
            if (!("kind" in prop)) return [];
            const flat = (at: readonly number[]) => ({
                x: at[0],
                z: at.length === 3 ? at[2] : at[1],
            });
            const start = flat(prop.position);
            //  A prop laid between two ends, such as a bridge, is marked
            //  over its middle.
            const end = "end" in prop && prop.end ? flat(prop.end) : start;
            return [
                {
                    name,
                    kind: prop.kind,
                    //  A prop whose fields are all defaults keeps none.
                    fields: ("fields" in prop ? prop.fields : {}) as Record<
                        string,
                        unknown
                    >,
                    x: (start.x + end.x) / 2,
                    z: (start.z + end.z) / 2,
                    yaw: prop.yaw ?? 0,
                },
            ];
        },
    );
}

/** The market stalls whose counter buys the player's goods: the farm's
 *  own and the harbour's. */
const sellingStalls = new Set(["stall", tradeStallName]);

/** Where the dock's mark stands: on the pier's landward half, east of
 *  its head, where the berthed ship's own mark would cover it. */
const dockMark = { x: harbourPlaces.berth[0] + 9, z: harbourPlaces.berth[2] };

/** Whether `prop` is an inn: a house that names itself one. */
export const isInn = (prop: MapProp) =>
    prop.kind === "house" && /(^|-)inn$/.test(prop.name);

/** The farm's cream, which a place's name is written in over its dark
 *  halo. */
const labelColour = "text-[#fff1cf]";

/** A place's name a size up from the engine's, to read beside the card's
 *  icons on a phone. */
const labelSize = "text-base font-semibold";

/** The dark rim each icon's strokes share, so it reads on any ground. */
const ink = "stroke-[#2a1a10]";

/** A landmark's name, as a reader hears it, its icon, drawn in a 14 by 14
 *  box, and whether the opened map writes its name: one of a kind, as
 *  Stardew Valley's map names its shops, not each signpost and stall. */
interface Landmark {
    name: string;
    icon: ReactNode;
    isNamed?: boolean;
}

const landmarkIcons: Record<string, Landmark> = {
    "market-stall": {
        name: "Market stall",
        icon: (
            <>
                <path
                    d="M 1 6 L 3 1.5 H 11 L 13 6 Z"
                    className={`fill-[#d9534f] ${ink} [stroke-width:1.2]`}
                />
                <rect
                    x={2.5}
                    y={6}
                    width={9}
                    height={6.5}
                    className={`fill-[#f2c14e] ${ink} [stroke-width:1.2]`}
                />
            </>
        ),
    },
    signpost: {
        name: "Signpost",
        icon: (
            <path
                d="M 4 12.5 V 1.5 H 10 L 11.5 3.5 L 10 5.5 H 4"
                className={`fill-[#f0c27a] ${ink} [stroke-width:1.4]`}
            />
        ),
    },
    well: {
        name: "Well",
        isNamed: true,
        icon: (
            <>
                <circle
                    cx={7}
                    cy={7}
                    r={5.5}
                    className={`fill-[#9a9a92] ${ink} [stroke-width:1.4]`}
                />
                <circle cx={7} cy={7} r={3} className="fill-[#3a78c2]" />
            </>
        ),
    },
    bridge: {
        name: "Bridge",
        icon: (
            <>
                <path
                    d="M 1 11 Q 7 3 13 11"
                    className={`fill-none ${ink} [stroke-width:4]`}
                />
                <path
                    d="M 1 11 Q 7 3 13 11"
                    className="fill-none stroke-[#c8955a] [stroke-width:2]"
                />
            </>
        ),
    },
    "notice-board": {
        name: "Notice board",
        isNamed: true,
        icon: (
            <>
                <path
                    d="M 4 9 V 13 M 10 9 V 13"
                    className={`${ink} [stroke-width:1.6]`}
                />
                <rect
                    x={1.5}
                    y={2}
                    width={11}
                    height={7.5}
                    className={`fill-[#b07a45] ${ink} [stroke-width:1.2]`}
                />
                <rect
                    x={3.5}
                    y={3.5}
                    width={3}
                    height={3.5}
                    className="fill-[#fff1cf]"
                />
                <rect
                    x={7.5}
                    y={3.5}
                    width={3}
                    height={2.5}
                    className="fill-[#fff1cf]"
                />
            </>
        ),
    },
    "mine-entrance": {
        name: "Mine entrance",
        isNamed: true,
        icon: (
            <path
                d="M 2 13 V 7 A 5 5 0 0 1 12 7 V 13 Z"
                className="fill-[#1a120c] stroke-[#c8955a] [stroke-width:2]"
            />
        ),
    },
};

/** A lucide outline in the 14 by 14 box, in the icons' rim. */
const outline = (icon: LucideIcon) => (
    <>
        <circle
            cx={7}
            cy={7}
            r={6.5}
            className={`fill-[#fff1cf] ${ink} [stroke-width:1.2]`}
        />
        {createElement(icon, {
            x: 2.5,
            y: 2.5,
            width: 9,
            height: 9,
            className: "text-[#5a2e12]",
            strokeWidth: 2.5,
        })}
    </>
);

/** A stall's awning, in metres: its stripes across its width. */
function StallAwning({ x, z, yaw, fields }: MapProp) {
    const width = typeof fields.width === "number" ? fields.width : 3;
    const depth = 1.8;
    const stripes = Math.max(Math.round(width / 0.5), 3);
    return (
        <g
            transform={`translate(${x} ${z}) rotate(${-yaw})`}
            //  A pixel's outline on the minimap too, as MapRoof's.
            className="[&_*]:[vector-effect:non-scaling-stroke]"
        >
            {Array.from({ length: stripes }, (_, index) => (
                <rect
                    key={index}
                    x={-width / 2 + (index * width) / stripes}
                    y={-depth / 2}
                    width={width / stripes}
                    height={depth}
                    fill={index % 2 === 0 ? "#d9534f" : "#fff1cf"}
                />
            ))}
            <rect
                x={-width / 2}
                y={-depth / 2}
                width={width}
                height={depth}
                fill="none"
                stroke="#2a1a10"
                strokeWidth={1.5}
            />
        </g>
    );
}

/** `map`'s landmarks: each stall's awning, then an icon for each stall,
 *  signpost, well, bridge, notice board, mine entrance and inn, and the
 *  harbour's dock, `iconSize` pixels a side, and with `isLabelled` the
 *  names of the one-of-a-kind places under their icons. */
export function MapLandmarks({
    map,
    iconSize,
    isLabelled = false,
}: {
    map: FarmMap;
    iconSize: number;
    isLabelled?: boolean;
}) {
    const props = readProps(map);
    const marks = props.flatMap((prop) => {
        const mark = isInn(prop)
            ? { name: "Inn", icon: outline(Beer), isNamed: true }
            : landmarkIcons[prop.kind];
        return mark ? [{ ...mark, prop }] : [];
    });
    return (
        <>
            {props
                .filter((prop) => prop.kind === "market-stall")
                .map((prop) => (
                    <StallAwning key={prop.name} {...prop} />
                ))}
            {marks.map(({ name, icon, isNamed, prop }) => (
                <MapMarker
                    key={prop.name}
                    id={`${map}:${prop.name}`}
                    name={name}
                    label={isLabelled && isNamed ? name : undefined}
                    className={labelColour}
                    labelClassName={labelSize}
                    x={prop.x}
                    z={prop.z}
                    size={iconSize}
                    //  The stall that buys stays on the rim while it is
                    //  out of reach, so the way to sell is always shown;
                    //  the others gather into one mark as the view pulls
                    //  back.
                    clampToEdge={sellingStalls.has(prop.name)}
                    cluster={
                        prop.kind === "market-stall" &&
                        !sellingStalls.has(prop.name)
                            ? "market-stall"
                            : undefined
                    }
                >
                    <svg viewBox="0 0 14 14" width={iconSize} height={iconSize}>
                        {icon}
                    </svg>
                </MapMarker>
            ))}
            {map === FarmMap.Harbour && (
                <MapMarker
                    id={`${map}:dock`}
                    name="Dock"
                    label={isLabelled ? "Dock" : undefined}
                    className={labelColour}
                    labelClassName={labelSize}
                    x={dockMark.x}
                    z={dockMark.z}
                    size={iconSize}
                >
                    <svg viewBox="0 0 14 14" width={iconSize} height={iconSize}>
                        {outline(Anchor)}
                    </svg>
                </MapMarker>
            )}
        </>
    );
}
