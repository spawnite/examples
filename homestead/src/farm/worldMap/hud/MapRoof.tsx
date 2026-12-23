import { MapRoof, type MapRoofProps } from "@spawnite/engine";

//  Stardew Valley's and Hay Day's maps paint each building as its roof
//  from above, so a house, a barn and a stall read apart at a glance. The
//  engine draws the roof; the farm picks each look's colour and its marks.

/** What a roof is, which picks its colours and its marks. */
export enum RoofLook {
    Thatch = "thatch",
    Slate = "slate",
    Tiles = "roof-tiles",
    Planks = "planks",
    /** Red with white trim and a cupola on its ridge. */
    Barn = "barn",
    /** Slate with the mill's four sails across it. */
    Mill = "mill",
    /** Tiles with the oven's chimney. */
    Bakery = "bakery",
}

/** A building's outline on the map, in metres. */
export interface Footprint {
    x: number;
    z: number;
    width: number;
    depth: number;
    /** Degrees about the up axis, as a prop's yaw. */
    yaw: number;
    look: RoofLook;
}

/** The farm's white, on a barn's trim and a mill's sails. */
const white = "#f5ecd7";

/** A house's chimney. */
const chimney = "#6b5a4a";

/** A barn's cupola on its ridge. */
const cupola = (
    <rect
        x={-0.7}
        y={-0.7}
        width={1.4}
        height={1.4}
        fill={white}
        stroke="#6a1d16"
        strokeWidth={1}
    />
);

/** The mill's four sails across its roof, `long` metres along the
 *  ridge. */
const sails = (long: number) =>
    [45, 135].map((angle) => (
        <rect
            key={angle}
            x={-long * 0.75}
            y={-0.35}
            width={long * 1.5}
            height={0.7}
            transform={`rotate(${angle})`}
            fill={white}
            stroke="#5a3a20"
            strokeWidth={1}
        />
    ));

type RoofDress = Pick<
    MapRoofProps,
    "color" | "trim" | "chimney" | "ridge" | "children"
>;

/** Each look's roof: its colour and its marks. A barn lays its ridge
 *  along its depth whatever its shape, as the kit builds it. */
const roofLooks: Record<RoofLook, (long: number) => RoofDress> = {
    [RoofLook.Thatch]: () => ({ color: "#e8c66c", chimney }),
    [RoofLook.Slate]: () => ({ color: "#8d9db3", chimney }),
    [RoofLook.Tiles]: () => ({ color: "#d9744c", chimney }),
    [RoofLook.Planks]: () => ({ color: "#b0845a", chimney }),
    [RoofLook.Barn]: () => ({
        color: "#c8402f",
        trim: white,
        ridge: "z",
        children: cupola,
    }),
    [RoofLook.Mill]: (long) => ({ color: "#8d9db3", children: sails(long) }),
    [RoofLook.Bakery]: () => ({ color: "#d9744c", chimney: "#e8a040" }),
};

/** One building's roof on the farm's maps, by its look. */
export function FarmRoof({ look, ...footprint }: Footprint) {
    //  The sails span the roof along its ridge, eaves included.
    const long = Math.max(footprint.width, footprint.depth) + 0.6;
    return <MapRoof {...footprint} kind={look} {...roofLooks[look](long)} />;
}
