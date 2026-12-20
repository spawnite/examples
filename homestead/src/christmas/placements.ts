import { createSeededRandom, measureLength } from "@spawnite/engine";
import { decodeBlockHeights } from "@spawnite/schema";
import { MathUtils } from "three";
import { FarmMap, roads } from "../farm/maps";
import { houseRules, VillageHouse, type HouseShape } from "../farm/houses";
import { hillHouseRules, HillHouse } from "../farm/hill";
import { homeRules } from "../farm/home";
import { farmAreas } from "../farm/areas";
import { warehouseSize } from "../farm/HarbourQuay";
import { listCoaches } from "../farm/SleepingCoaches";
import { houseFields } from "../kits/diorama-village";
import gladeFile from "../maps/glade.json";
import farmFile from "../maps/homestead.json";
import harbourFile from "../maps/harbour.json";
import mineFile from "../maps/mine.json";
import townFile from "../maps/town.json";
import villageFile from "../maps/village.json";
import * as farmPlaces from "../maps/farmPlaces";
import * as gladePlaces from "../maps/gladePlaces";
import * as gladeDecor from "../maps/gladeDecor";
import * as harbourPlaces from "../maps/harbourPlaces";
import * as minePlaces from "../maps/minePlaces";
import * as townPlaces from "../maps/townPlaces";
import * as villagePlaces from "../maps/villagePlaces";
import {
    DoorDress,
    type DecoratedHouseFields,
    type HouseDecorOptions,
} from "./shapes";

//  Where the season's pieces stand on each map: a dress for every house,
//  a few pieces placed by hand where a map has a heart, such as the
//  village's square, and small pines scattered by a seeded rule that
//  keeps them off every path, plot, prop, placed spot and solid piece
//  the code stands.

/** A map the season dresses: a farm map, or the shared town. */
export type SeasonMap = FarmMap | "town";

/** A point on a map's ground, [x, z]. */
export type GroundSpot = readonly [x: number, z: number];

/** One prop as a map file places it. */
interface MapFileProp {
    kind: string;
    position: readonly number[];
    end?: readonly number[];
    yaw?: number;
    seed?: number;
    fields?: Record<string, unknown>;
}

/** A map file, as far as the season reads it. */
interface MapFile {
    cells: readonly string[];
    heights: readonly string[];
    legend: Record<string, unknown>;
    props: Record<string, MapFileProp>;
}

/** A house the season dresses: its fields, its seed, its middle on the
 *  ground, the way its front faces and what it wears. */
export interface SeasonHouse {
    fields: DecoratedHouseFields;
    seed: number;
    at: GroundSpot;
    yawRadians: number;
    dress: HouseDecorOptions;
}

/** A house placed by the game's code rather than its map file, dressed
 *  once the book's building of `id` stands built, as a repaired house. */
export interface BuiltHouse {
    id: string;
    house: SeasonHouse;
}

/** What a dressed piece is. */
export enum SeasonPiece {
    SquareTree = "square-tree",
    Pine = "pine",
    Presents = "presents",
}

/** A piece on the ground: what it is, where, its turn, its seed, and its
 *  size, a pine's height in metres or a heap's scale. */
export interface PlacedPiece {
    piece: SeasonPiece;
    at: GroundSpot;
    yawRadians: number;
    seed: number;
    size: number;
}

/** A solid piece the game's code stands rather than the map file, such
 *  as an enemy or a coach: where it stands and how far its body reaches,
 *  in metres. */
export interface CodeSolid {
    at: GroundSpot;
    reach: number;
}

/** What the season lays on one map. */
export interface SeasonPlan {
    file: MapFile;
    /** The game's own tables of places on the map, whose every point the
     *  scatter keeps clear: plots, crates, doors, goals, lesson spots. */
    places: readonly unknown[];
    /** Houses the game's code places, by the building that raises each. */
    built: readonly BuiltHouse[];
    /** The other solid pieces the game's code stands, which the scatter
     *  keeps clear as it keeps the map file's props. */
    solids: readonly CodeSolid[];
    /** The pieces placed by hand. */
    pieces: readonly PlacedPiece[];
    /** How many small pines the scatter lays. */
    scattered: number;
    seed: number;
}

/** The cells a scattered piece may stand on: open grass. */
const openGround = new Set(["grass", "meadow"]);

/** How far a scattered pine stands from what it keeps clear, in metres:
 *  any cell not open grass, a placed spot, a road's end, another pine. */
const clearance = {
    ground: 1.5,
    place: 3.5,
    road: 5,
    prop: 2,
    house: 2.5,
    pine: 7,
} as const;

/** How far past a prop's place its body reaches, by kind, in metres, for
 *  the props wider than the default clearance. A post stands its lamp or
 *  its boards above a pine's crown, and the camera looks north and down,
 *  so a pine just south of one hides its foot and the post reads as
 *  rising out of the pine: a post keeps a pine further off. */
const propReach: Partial<Record<string, number>> = {
    lamppost: 0.4,
    signpost: 0.4,
    barn: 6,
    "market-stall": 2.5,
    well: 1.5,
    "mine-entrance": 4,
    waterfall: 3,
    boat: 4,
    "particle-area": 0,
};

/** How far an enemy's body reaches from its spot, the boss's the widest. */
const enemyReach = 1.5;

/** How far a coach and its horse reach from the coach's place. */
const coachReach = 4;

/** A building's reach from its middle: half its diagonal. */
const measureBuildingReach = ({
    width,
    depth,
}: typeof harbourPlaces.craftShopSize) => measureLength(width, depth) / 2;

/** A solid standing at `position`, reaching `reach`. */
const standSolid = ([x, , z]: readonly number[], reach: number): CodeSolid => ({
    at: [x, z],
    reach,
});

/** The solids the game's code stands on `map`: its coaches, the farm's
 *  enemies, and the harbour's warehouses and craft shops, each from its
 *  first stage on, so a pine never stands where one rises. */
function listCodeSolids(map: FarmMap): CodeSolid[] {
    const coaches = listCoaches(map).map(({ position }) =>
        standSolid(position, coachReach),
    );
    switch (map) {
        case FarmMap.Farm:
            return [
                ...coaches,
                ...Object.values(farmAreas).flatMap(({ enemies }) =>
                    enemies.map(({ position }) =>
                        standSolid(position, enemyReach),
                    ),
                ),
            ];
        case FarmMap.Harbour:
            return [
                ...coaches,
                ...harbourPlaces.harbourPlaces.warehouses.map((position) =>
                    standSolid(position, measureBuildingReach(warehouseSize)),
                ),
                ...Object.values(harbourPlaces.craftLots).map(({ middle }) =>
                    standSolid(
                        middle,
                        measureBuildingReach(harbourPlaces.craftShopSize),
                    ),
                ),
            ];
        default:
            return coaches;
    }
}

/** A house of a map file, dressed. */
function readFileHouse(prop: MapFileProp): SeasonHouse {
    const [x = 0, second = 0, third] = prop.position;
    const seed = prop.seed ?? 0;
    return {
        fields: houseFields.parse(prop.fields ?? {}),
        seed,
        at: third === undefined ? [x, second] : [x, third],
        yawRadians: MathUtils.degToRad(prop.yaw ?? 0),
        dress: dressHouse(seed),
    };
}

/** What a house wears, from its seed: the lights always, a wreath or a
 *  swag in turn, and candles where its windows take them. */
function dressHouse(seed: number): HouseDecorOptions {
    return {
        lights: true,
        door: seed % 2 === 0 ? DoorDress.Wreath : DoorDress.Swag,
        candles: true,
    };
}

/** A house the code places, dressed once its building stands built. */
function readBuiltHouse(id: string, shape: HouseShape): BuiltHouse {
    const [x, , z] = shape.position;
    return {
        id,
        house: {
            fields: houseFields.parse({
                width: shape.width,
                depth: shape.depth,
                stories: shape.stories,
            }),
            seed: shape.seed,
            at: [x, z],
            yawRadians: 0,
            dress: dressHouse(shape.seed),
        },
    };
}

/** The cottage, dressed once someone lives in it: the layout its lived
 *  look draws, with the seed `Cottage.tsx` gives it. */
const cottageSeed = 57;
const livedCottage: BuiltHouse = {
    id: "cottage",
    house: {
        fields: houseFields.parse(farmPlaces.cottageShape),
        seed: cottageSeed,
        at: [farmPlaces.cottagePosition[0], farmPlaces.cottagePosition[2]],
        yawRadians: 0,
        dress: dressHouse(cottageSeed),
    },
};

/** Each map's plan. The mine's inside has no house and no sky, and
 *  wears nothing. */
export const seasonPlans: Partial<Record<SeasonMap, SeasonPlan>> = {
    [FarmMap.Farm]: {
        file: farmFile,
        places: [farmPlaces],
        built: [livedCottage],
        solids: listCodeSolids(FarmMap.Farm),
        pieces: [
            //  By the farmhouse's door, west of its step.
            {
                piece: SeasonPiece.Pine,
                at: [-8.6, -6.6],
                yawRadians: 0,
                seed: 11,
                size: 2.1,
            },
            {
                piece: SeasonPiece.Presents,
                at: [-9.6, -6.9],
                yawRadians: 0.4,
                seed: 0,
                size: 1,
            },
        ],
        scattered: 2,
        seed: 25,
    },
    [FarmMap.Village]: {
        file: villageFile,
        places: [villagePlaces],
        built: [
            ...Object.values(VillageHouse).map((house) =>
                readBuiltHouse(`house:${house}`, houseRules[house]),
            ),
            readBuiltHouse("home", homeRules),
        ],
        solids: listCodeSolids(FarmMap.Village),
        pieces: [
            //  On the square's east side, clear of the well, the fire and
            //  the walk from the bridge to the inn.
            {
                piece: SeasonPiece.SquareTree,
                at: [8.4, 0.8],
                yawRadians: 0,
                seed: 7,
                size: 1,
            },
            {
                piece: SeasonPiece.Presents,
                at: [8.1, 2.6],
                yawRadians: 0.2,
                seed: 0,
                size: 1,
            },
            {
                piece: SeasonPiece.Presents,
                at: [9.6, 2.2],
                yawRadians: -0.7,
                seed: 0,
                size: 1,
            },
        ],
        scattered: 6,
        seed: 31,
    },
    [FarmMap.Glade]: {
        file: gladeFile,
        places: [gladePlaces, gladeDecor],
        built: [],
        solids: listCodeSolids(FarmMap.Glade),
        pieces: [
            //  At the camp, sized to read from the play camera: a pine on
            //  the meadow west of the path and a heap east of the bench.
            {
                piece: SeasonPiece.Pine,
                at: [-1.6, -5.0],
                yawRadians: 0,
                seed: 13,
                size: 2.6,
            },
            {
                piece: SeasonPiece.Presents,
                at: [6.9, -4.3],
                yawRadians: -0.3,
                seed: 0,
                size: 1.4,
            },
        ],
        scattered: 0,
        seed: 37,
    },
    [FarmMap.Harbour]: {
        file: harbourFile,
        places: [harbourPlaces],
        built: Object.values(HillHouse).map((house) =>
            readBuiltHouse(`house:${house}`, hillHouseRules[house]),
        ),
        solids: listCodeSolids(FarmMap.Harbour),
        pieces: [],
        scattered: 6,
        seed: 41,
    },
    [FarmMap.Mine]: {
        file: mineFile,
        places: [minePlaces],
        built: [],
        solids: listCodeSolids(FarmMap.Mine),
        pieces: [],
        scattered: 2,
        seed: 43,
    },
    town: {
        file: townFile,
        places: [townPlaces],
        built: [],
        solids: [],
        pieces: [],
        scattered: 4,
        seed: 47,
    },
};

/** Every point in `table`, however deep, as a spot on the ground: each
 *  run of three numbers read as [x, y, z]. */
export function collectPlaceSpots(table: unknown): GroundSpot[] {
    const spots: GroundSpot[] = [];
    const seen = new Set<unknown>();
    const walk = (value: unknown) => {
        if (typeof value !== "object" || value === null || seen.has(value))
            return;
        seen.add(value);
        if (
            Array.isArray(value) &&
            value.length === 3 &&
            value.every((each) => typeof each === "number")
        ) {
            spots.push([value[0], value[2]]);
            return;
        }
        for (const each of Object.values(value)) walk(each);
    };
    walk(table);
    return spots;
}

/** A map file's ground read cell by cell: the block name and the height
 *  of the cell under a point, null past the map's edge. */
export function readMapGround(file: MapFile) {
    const heights = decodeBlockHeights(file.cells, file.heights);
    const rows = file.cells.length;
    const columns = file.cells[0]?.length ?? 0;
    return ([x, z]: GroundSpot) => {
        const row = Math.floor(z + rows / 2);
        const column = Math.floor(x + columns / 2);
        const key = file.cells[row]?.[column];
        if (key === undefined) return null;
        const block = file.legend[key];
        return {
            block: typeof block === "string" ? block : "",
            //  A step is half a metre.
            height: (heights[row]?.[column] ?? 0) * 0.5,
        };
    };
}

/** The distance from `spot` to the segment from `start` to `end`. */
function measureToSegment(
    [x, z]: GroundSpot,
    [ax, az]: GroundSpot,
    [bx, bz]: GroundSpot,
) {
    const dx = bx - ax;
    const dz = bz - az;
    const length = dx * dx + dz * dz;
    const share =
        length === 0
            ? 0
            : MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / length, 0, 1);
    return Math.hypot(x - (ax + dx * share), z - (az + dz * share));
}

/** A spot of a map file's own position forms, [x, z] or [x, y, z]. */
const readFileSpot = ([x = 0, second = 0, third]: readonly number[]) =>
    (third === undefined ? [x, second] : [x, third]) as GroundSpot;

/** What a scattered pine keeps clear of on `map`: each a test that the
 *  spot stands clear of one thing. */
function listKeptClear(map: SeasonMap, plan: SeasonPlan) {
    const ground = readMapGround(plan.file);
    const places = plan.places.flatMap(collectPlaceSpots);
    const roadSpots = roads
        .filter(({ from }) => from === map)
        .flatMap(({ position, end }) => [position, end.position])
        .map(([x, , z]): GroundSpot => [x, z]);
    const props = Object.values(plan.file.props);
    const houses = [
        ...props.filter(({ kind }) => kind === "house").map(readFileHouse),
        ...plan.built.map(({ house }) => house),
    ];
    const near = (spot: GroundSpot, other: GroundSpot, metres: number) =>
        Math.hypot(spot[0] - other[0], spot[1] - other[1]) < metres;
    return (spot: GroundSpot) => {
        //  Open grass all round, the same height, so nothing stands on a
        //  path, a plot, a bank or a step's edge.
        const here = ground(spot);
        if (!here || !openGround.has(here.block)) return false;
        for (let angle = 0; angle < 8; angle += 1) {
            const around = ground([
                spot[0] + Math.cos((angle * Math.PI) / 4) * clearance.ground,
                spot[1] + Math.sin((angle * Math.PI) / 4) * clearance.ground,
            ]);
            if (
                !around ||
                !openGround.has(around.block) ||
                around.height !== here.height
            )
                return false;
        }
        if (places.some((place) => near(spot, place, clearance.place)))
            return false;
        if (roadSpots.some((road) => near(spot, road, clearance.road)))
            return false;
        for (const { kind, position, end } of props) {
            if (kind === "house") continue;
            const reach = clearance.prop + (propReach[kind] ?? 0);
            const at = readFileSpot(position);
            if (
                end
                    ? measureToSegment(spot, at, readFileSpot(end)) < reach
                    : near(spot, at, reach)
            )
                return false;
        }
        if (
            plan.solids.some(({ at, reach }) =>
                near(spot, at, reach + clearance.prop),
            )
        )
            return false;
        return !houses.some(({ at, fields }) =>
            near(
                spot,
                at,
                Math.hypot(fields.width, fields.depth) / 2 + clearance.house,
            ),
        );
    };
}

/** The pines the seeded rule scatters on `map`: open grass within a few
 *  metres of a path, so they line the walks, clear of everything the
 *  map keeps clear and of each other, the same on every page. */
export function scatterSeasonPines(map: SeasonMap): PlacedPiece[] {
    const plan = seasonPlans[map];
    if (!plan || plan.scattered === 0) return [];
    const isClear = listKeptClear(map, plan);
    const ground = readMapGround(plan.file);
    const rows = plan.file.cells.length;
    const columns = plan.file.cells[0]?.length ?? 0;
    const random = createSeededRandom(plan.seed);
    //  Each cell's middle, nudged by the seed, near a path.
    const candidates: GroundSpot[] = [];
    for (let row = 0; row < rows; row += 1)
        for (let column = 0; column < columns; column += 1) {
            const spot: GroundSpot = [
                column - columns / 2 + 0.25 + random() * 0.5,
                row - rows / 2 + 0.25 + random() * 0.5,
            ];
            const isByPath = [3, 4].some((metres) =>
                [0, 1, 2, 3].some((side) => {
                    const block = ground([
                        spot[0] + Math.cos((side * Math.PI) / 2) * metres,
                        spot[1] + Math.sin((side * Math.PI) / 2) * metres,
                    ])?.block;
                    return block === "cobblestone" || block === "dirt";
                }),
            );
            if (isByPath && isClear(spot)) candidates.push(spot);
        }
    const taken = plan.pieces.map(({ at }) => at);
    const pines: PlacedPiece[] = [];
    while (pines.length < plan.scattered && candidates.length > 0) {
        const [spot] = candidates.splice(
            Math.floor(random() * candidates.length),
            1,
        );
        if (
            taken.some(
                (other) =>
                    Math.hypot(spot[0] - other[0], spot[1] - other[1]) <
                    clearance.pine,
            )
        )
            continue;
        taken.push(spot);
        pines.push({
            piece: SeasonPiece.Pine,
            at: spot,
            yawRadians: random() * Math.PI * 2,
            seed: Math.floor(random() * 1000),
            size: 1.8,
        });
    }
    return pines;
}

/** Every house `map`'s file places, dressed. */
export function readSeasonHouses(map: SeasonMap): SeasonHouse[] {
    const plan = seasonPlans[map];
    if (!plan) return [];
    return Object.values(plan.file.props)
        .filter(({ kind }) => kind === "house")
        .map(readFileHouse);
}
