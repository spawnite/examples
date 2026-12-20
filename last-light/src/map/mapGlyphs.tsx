import type { SVGProps } from "react";
import type { MapLantern } from "./mapPicture";
import type { MemberLook } from "./mapMarks";

//  The marks the map, its legend, its cards, the compass and the world
//  share, each drawn once here, so a sample is always the mark it names.

/** A home's glyph in a 24 px box: a roof over a door, its lantern's
 *  light in the door when lit. The compass, the world marker and the
 *  objectives draw it too, so the home reads as one mark everywhere. The
 *  reader's own, `isOwn`, is filled in `color` in a dark casing where
 *  every other home is an outline, so it reads apart by shape at once. */
export function HomeGlyph({
    lantern,
    color,
    isOwn = false,
}: {
    lantern: Pick<MapLantern, "isLit" | "isLow">;
    color: string;
    isOwn?: boolean;
}) {
    const litDoor = isOwn ? "#fff4d6" : "#ffb347";
    return (
        <>
            <path
                d="M 12 2.5 L 22 11 L 19 11 L 19 21 L 5 21 L 5 11 L 2 11 Z"
                style={{
                    fill: isOwn ? color : "#11100c",
                    stroke: isOwn ? "#0b0c0a" : color,
                    strokeWidth: isOwn ? 1.6 : 2,
                    strokeLinejoin: "round",
                }}
            />
            <rect
                x={9.5}
                y={13}
                width={5}
                height={8}
                style={{
                    fill: lantern.isLit
                        ? litDoor
                        : isOwn
                          ? "#11100c"
                          : "#3a362e",
                    fillOpacity: lantern.isLow ? 0.55 : 1,
                }}
            />
        </>
    );
}

/** A home under attack in a 24 px box: a flame in the harm red. */
export function SiegeGlyph() {
    return (
        <path
            d="M 12.6 1.5 C 13.2 6.2 19 8.6 19 15 A 7 7 0 0 1 5 15 C 5 11.4 8 9.8 8.2 6 C 10 7 11 8.8 11 11 C 12.6 9 13.4 5 12.6 1.5 Z"
            style={{
                fill: "#e2483d",
                stroke: "#0b0c0a",
                strokeWidth: 1.4,
                strokeLinejoin: "round",
            }}
        />
    );
}

/** A group member's shape and number in an 18 px box. */
export function MemberGlyph({ look }: { look: MemberLook }) {
    return (
        <>
            <path
                d={look.shape}
                transform="translate(1 1)"
                style={{
                    fill: look.color,
                    stroke: "#0b0c0a",
                    strokeWidth: 1.5,
                }}
            />
            <text
                x={9}
                y={10}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-[#0b0c0a] [stroke:none] text-[0.625rem] font-bold"
            >
                {look.number}
            </text>
        </>
    );
}

/** The reader's waypoint in a 26 px box: a pin. */
export function WaypointGlyph() {
    return (
        <>
            <path
                d="M 13 25 L 5.5 13 A 8 8 0 1 1 20.5 13 Z"
                style={{ fill: "#f2f0e6", stroke: "#11100c", strokeWidth: 2 }}
            />
            <circle cx={13} cy={10} r={3} style={{ fill: "#11100c" }} />
        </>
    );
}

/** A lantern's light round `x`, `z`. */
export function LightPool({
    x,
    z,
    radius,
    opacity,
}: {
    x: number;
    z: number;
    radius: number;
    opacity: number;
}) {
    return (
        <circle
            data-map-pool
            cx={x}
            cy={z}
            r={radius}
            fill="url(#map-light)"
            fillOpacity={opacity}
        />
    );
}

/** The line's stroke. */
export const lineLook: SVGProps<SVGLineElement & SVGCircleElement> = {
    strokeDasharray: "10 5",
    style: {
        fill: "none",
        stroke: "var(--hud-accent)",
        strokeOpacity: 0.95,
        strokeWidth: 2.5,
    },
};

/** The PvP zone's wash and edge, with the hatch in between. */
export const pvpLook = {
    wash: { style: { fill: "#e2483d", fillOpacity: 0.15 } },
    edge: {
        style: {
            fill: "none",
            stroke: "#ff7765",
            strokeOpacity: 0.95,
            strokeWidth: 3.25,
            strokeLinejoin: "round" as const,
        },
    },
};

/** The zone's hatch in map metres or legend units. */
export function PvpHatch({ id, pitch }: { id: string; pitch: number }) {
    return (
        <pattern
            id={id}
            width={pitch}
            height={pitch}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
        >
            <rect
                width={pitch / 12}
                height={pitch}
                fill="#ff7765"
                fillOpacity={0.38}
            />
        </pattern>
    );
}
