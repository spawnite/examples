import { Entity, Views } from "@spawnite/engine";
import { useMemo } from "react";
import {
    buildTravelArch,
    TravelArch,
    TravelArchRoof,
    TravelArchSign,
    TravelArchTrim,
    type TravelArchLook,
} from "../kits/diorama-village";
import { FarmMap, roads } from "./maps";
import { placeGate } from "./RoadGate";

/** The maps an arch stands on or leads to: every map but the mine's
 *  inside, which its mouths lead into. */
type ArchMap = Exclude<FarmMap, FarmMap.MineInside>;

//  The picked concepts give each map its own roof and trim, and every
//  arch the same shape. A new map takes a line here, or fails to build.
/** Each map's arch: the roof and the trim of an arch standing on it, and
 *  the sign of an arch leading to it. */
const archLooks: Record<ArchMap, TravelArchLook> = {
    [FarmMap.Farm]: {
        roof: TravelArchRoof.Tiles,
        trim: TravelArchTrim.Vines,
        sign: TravelArchSign.Wheat,
    },
    [FarmMap.Village]: {
        roof: TravelArchRoof.Slate,
        trim: TravelArchTrim.Banners,
        sign: TravelArchSign.House,
    },
    [FarmMap.Harbour]: {
        roof: TravelArchRoof.Planks,
        trim: TravelArchTrim.Rope,
        sign: TravelArchSign.Anchor,
    },
    [FarmMap.Mine]: {
        roof: TravelArchRoof.Planks,
        trim: TravelArchTrim.Iron,
        sign: TravelArchSign.Pickaxe,
    },
    [FarmMap.Glade]: {
        roof: TravelArchRoof.Thatch,
        trim: TravelArchTrim.Vines,
        sign: TravelArchSign.Leaf,
    },
};

/** Metres an arch stands past its road's end: at the map's end, in the
 *  line of the fence where one runs there, the fence's opening. The road
 *  takes the player before they reach it: the arch only has to be seen. */
export const archSetBack = -0.9;

const isArchMap = (map: FarmMap): map is ArchMap => map !== FarmMap.MineInside;

/** Whether the road from `from` to `to` stands under no arch: the
 *  farm's road into the glade, and the harbour's road west to the
 *  village, which the camera would see side on, where a coach stands. */
const isArchless = (from: FarmMap, to: FarmMap) =>
    //  ponytail: the glade is left once, so its road in stands shut for
    //  good; a road back to it takes an arch with it.
    to === FarmMap.Glade ||
    (from === FarmMap.Harbour && to === FarmMap.Village);

/** Each arch on `map`: the map its road leads to, where it stands at
 *  the road's end, and its look. A road at a map's edge has one, but the
 *  archless ones. */
export const listTravelArches = (map: FarmMap) =>
    roads
        .filter(
            ({ from, to, door }) =>
                from === map && door === null && !isArchless(from, to),
        )
        .flatMap(({ from, to }) =>
            isArchMap(from) && isArchMap(to)
                ? [
                      {
                          to,
                          placement: placeGate(from, to, {
                              setBack: archSetBack,
                          }),
                          look: {
                              ...archLooks[from],
                              sign: archLooks[to].sign,
                          },
                      },
                  ]
                : [],
        );

const archColliders = buildTravelArch();

/** The arches over the roads at `map`'s edges. */
export function TravelArches({ map }: { map: FarmMap }) {
    //  Once a map, so each arch keeps its look and builds its mesh once.
    const arches = useMemo(() => listTravelArches(map), [map]);
    return arches.map(({ to, placement, look }) => (
        <Entity
            key={to}
            name={`travel arch to the ${to}`}
            position={placement.middle}
            rotation={[0, placement.yawRadians, 0]}
            collider={archColliders}
        >
            <Views>
                {/*  Its maps are played alone, so the roof hides nobody. */}
                <TravelArch look={look} fades />
            </Views>
        </Entity>
    ));
}
