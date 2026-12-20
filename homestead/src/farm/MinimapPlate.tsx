import { Stack } from "@spawnite/engine";
import { useState, type CSSProperties, type ReactNode } from "react";
import { smallMinimapSide, useMinimapSide } from "./minimapGiveWay";
import { farmPromptClass, minimapPlateRef, useIsPhoneHeight } from "./prompt";

//  Genshin's and Fortnite's clocks and weather ride on their minimap's
//  rim: the dial stands in the map's top right corner, inside the plate,
//  so the top row loses the dial's width beside the map.
/** The dial's backing: the plate's wood and straw rim, round, so the sky
 *  reads apart from the painted ground under it. */
const dialRimClass =
    "rounded-full border-2 border-[#c99a4a] bg-[#2a1a10] shrink-0";

/** The dial's backing inside the map, in its top right corner. */
const dialInMapClass = `${dialRimClass} absolute top-2 right-2`;

/** The dial inside the map, three quarters of its size beside it: 42 px
 *  on a desktop and 29 on a phone, so it covers a corner and not a side. */
export const mapDialClass = "size-[calc(var(--farm-dial)*0.75)] shrink-0";

/** A phone's minimap, 112 px, on a narrow screen and on a short one, since
 *  a phone held sideways is 667 px wide and 375 high. On a short one it
 *  gives way to the coins and the buttons under it, as `useMinimapSide`
 *  measures. */
export const smallMinimapClass =
    "max-sm:!size-[112px] [@media(max-height:480px)]:!size-[var(--minimap-side,112px)]";

/** What the minimap's plate holds: the map, and the dial when shown. */
export interface MinimapPlateProps {
    children: ReactNode;
    dial?: ReactNode;
}

//  ponytail: the dial covers the map's top right corner, where the engine
//  can clamp the player's arrow and an off-map waypoint at a map's north
//  east edge; a Minimap option that reserves a corner would keep them
//  clear.
/** The minimap's wooden plate, with the day dial on its backing in the
 *  map's top right corner. Where the map gives way on a short screen, the
 *  dial stands beside it in the Panel's row instead, since over a map that
 *  small it would cover the player's arrow and take a press at the map's
 *  middle. The plate's padding is in pixels, so large text takes none of
 *  the column's height from it. */
export function MinimapPlate({ children, dial }: MinimapPlateProps) {
    const [plate, setPlate] = useState<HTMLDivElement | null>(null);
    const side = useMinimapSide(plate);
    const isGivingWay = useIsPhoneHeight() && side < smallMinimapSide;
    //  React's style type names no custom property.
    const style = { "--minimap-side": `${side}px` } as CSSProperties;
    const dialBacking = dial && (
        <Stack className={isGivingWay ? dialRimClass : dialInMapClass}>
            {dial}
        </Stack>
    );
    return (
        <>
            {isGivingWay && dialBacking}
            <Stack
                ref={(element: HTMLDivElement | null) => {
                    minimapPlateRef.current = element;
                    setPlate(element);
                }}
                style={style}
                className={`${farmPromptClass} relative p-[4px]`}
            >
                {children}
                {!isGivingWay && dialBacking}
            </Stack>
        </>
    );
}
