import { hashPair, measureRoad, pierDeck } from "../../arena/coast";
import { matchLight } from "../light/matchLight";
import type { VenuePiece } from "./venueGeometry";
import { VenueScreen } from "./venueScreens";

//  The seaside round the court: where each piece of the venue kit stands,
//  laid out for the 76 by 50 m court. Metres from the court's middle, x
//  along it and z across, the sea at -z. A turn is degrees about the
//  upright, counter-clockwise seen from above, and a piece's front looks
//  along its +z at turn 0. The layout stands in three depths, so the
//  world slides against itself as the camera moves: near, to about 30 m
//  past the walls, middle, to about 180 m, and far, out to the hills.

/** How far off a piece stands, which is also what Low leaves out first:
 *  it drops what is marked as detail. */
export interface VenuePlacement {
    piece: VenuePiece;
    x: number;
    z: number;
    /** Degrees counter-clockwise seen from above. */
    turn: number;
    /** Left out on Low. */
    isDetail?: boolean;
    /** Drawn from its full file at every level: it stands large behind
     *  the home's stage, where Low's coarse fronds would read. */
    isFull?: boolean;
    /** Floats: it bobs, and sails this many metres each way along x. */
    sail?: number;
    /** What its colours are multiplied by: 1 for its own. */
    tint?: readonly [number, number, number];
    /** Its lamps and windows are out. */
    isUnlit?: boolean;
    /** Its size against its file's. */
    size?: number;
    /** The piece it stands round, without which it is not drawn. */
    round?: VenuePlacement;
    /** The screens that show it, every one without it. */
    screens?: readonly VenueScreen[];
}

/** A broad soft light on the fair's pieces, baked into their corners: where it
 *  stands, metres it reaches and how strong it is. */
export interface LightPool {
    x: number;
    y: number;
    z: number;
    reach: number;
    gain: number;
    /** Metres its pool on the ground reaches, none without one. */
    ground?: number;
}

/** The few that give each place its warm side and its cool one: the club's, the
 *  bar's, the pier's head, the feet of the swing ride, the rides' gate and the
 *  lighthouse, and one alike at the front of each end's great house. */
export const pools: readonly LightPool[] = [
    { x: 36, y: 9, z: 27, reach: 38, gain: 2.6, ground: 19 },
    { x: -30, y: 8, z: 29, reach: 28, gain: 2.2, ground: 16 },
    { x: 128, y: 10, z: -104, reach: 54, gain: 2 },
    { x: -86, y: 5, z: 70, reach: 34, gain: 2, ground: 20 },
    { x: 46, y: 6, z: 66, reach: 34, gain: 2, ground: 20 },
    { x: -92, y: 14, z: -68, reach: 36, gain: 2 },
    { x: 112, y: 12, z: -44, reach: 48, gain: 1.7 },
    { x: -113, y: 12, z: 42, reach: 48, gain: 1.7 },
];

type Row = [VenuePiece, number, number, number, ("detail" | "full" | number)?];

function place(rows: readonly Row[]): VenuePlacement[] {
    return rows.map(([piece, x, z, turn, extra]) => ({
        piece,
        x,
        z,
        turn,
        ...(extra === "detail" ? { isDetail: true } : {}),
        ...(extra === "full" ? { isFull: true } : {}),
        ...(typeof extra === "number" ? { sail: extra } : {}),
    }));
}

/** Near, to about 30 m past the walls: the beach beside the court with its
 *  own volleyball courts, the club across from it, and a low row past each
 *  end's corners. */
const nearRows: Row[] = [
    ["club", 12, 42, 180],
    ["beach-bar", -18, 38, 180],
    ["lookout", -14, -38, 0],
    ["net-court", 14, -39, 2],
    ["boardrack", -4, -36, 14],
    ["umbrella", 2, -37.5, 10],
    ["umbrella", 43, -41, 30],
    ["umbrella", 38, -39, 8],
    ["umbrella", 33, -41, -18],
    ["umbrella", -52, -41, 24],
    ["umbrella", -47, -39, -8],
    ["umbrella", -81, -37, 121],
    ["umbrella", -76, -39, 83],
    ["umbrella", 87, -39, 108],
    ["umbrella", 93, -37, -32],
    ["net-court", 67, -38, -4],
    ["boardrack", 51, -37, -18],
    ["stalls", -44, 45, 165],
    ["planter", -41, 32, 0],
    ["planter", -51, 33, 0],
    ["bench-lamp", -46, 34, 2],
    ["planter", 43, 32, 0],
    ["bench-lamp", 50, 32, -8],
    ["palm-tall", -3, -33, 40, "full"],
    ["palm-lean", -24, -33.5, 100, "full"],
    ["palm-tall-low", 57, -39, 300],
    ["palm-tall-low", -60, -37, -120],
    ["palm-clump-low", 57, -33, 20],
    ["palm-clump-low", -57, -33, 160],
    ["palm-tall", 36, 37, 120],
    ["palm-tall", -34.5, 36, 60],
    ["palm-tall", -6.5, 33.5, 200],
    ["palm-lean-low", 47, 41, 10],
    ["palm-lean-low", -48, 43, 170],
    ["promenade-b", 62, -24, -90],
    ["promenade-b", -62, -24, 90],
    ["promenade-a", 66, 36, -90],
    ["promenade-a", -66, 36, 90],
    ["palm-royal", 54, -37, 20],
    ["palm-royal", -54, -37, 200],
    ["palm-royal", 55, 36, 150],
    ["palm-royal", -55, 36, 320],
];

/** Round the court's rim, so it sits in something before the beach and the
 *  fair start: at each corner a broad banner in its half's colour, and a dark
 *  screen, which stands behind a ball low in the corner. From either end's
 *  chase camera a banner shows between the stand and the landmarks,
 *  and crosses neither. */
const rim: VenuePlacement[] = [-1, 1].flatMap((side) =>
    [-1, 1].flatMap((end) => [
        {
            piece:
                end < 0
                    ? ("rim-banner-orange" as const)
                    : ("rim-banner-blue" as const),
            x: end * 34,
            z: side * 27.8,
            turn: side < 0 ? 0 : 180,
        },
        {
            piece: "corner-screen" as const,
            x: end * 47.7,
            z: side * 30.3,
            turn: end * (side < 0 ? -49 : -131),
        },
    ]),
);

/** The square behind each end's stand, under its top from the court: shop
 *  fronts round it, a market and trees. The stand hides it from the
 *  floor, and from the air it joins the fair to the town. */
const squareRows = [-1, 1].flatMap((side): Row[] => [
    [side > 0 ? "row-houses" : "row-arcade", side * 108, 4, side * -90],
    [side > 0 ? "row-arcade" : "row-houses", side * 108, 39.5, side * -90],
    ["stalls", side * 84, -14, side * -90],
    ["fountain", side > 0 ? 84 : -87, side > 0 ? 22 : 13, 0],
    ["grove", side > 0 ? 97 : -98, side > 0 ? 42 : 27, 40],
    ["planter", side * 77, 12, 0],
    ["planter", side * 75, -8, 200],
    ["bench-lamp", side * 92, 21, 90],
    ["bench-lamp", side * 84, 30, 0],
    ["bench-lamp", side * 75, 2, 90],
    ["planter", side * 67, 13, 12],
    ["bench-lamp", side * 67, 7, side * -90],
    [side > 0 ? "stalls" : "bench-lamp", side * 68, -5, side * 90],
    ["grove", side > 0 ? 82 : -79, side > 0 ? 44 : 34, side * 73],
    ["grove", side * 97, -24, 250],
    ["palm-tall-low", side * 78, -24, side * 60],
    ["palm-tall-low", side * 100, 14, side * 10, "detail"],
]);

/** Leave a gap at the fair entrance. The smaller groups mark the
 * crossing and each turn toward the end squares. */
const streetRows: Row[] = [
    -128, -96, -84, -45, -37, -12, 3, 12, 34, 41, 67, 76, 95, 135,
].map((x, index) => [
    index % 3 ? "palm-lean" : "palm-tall",
    x,
    57.6 + hashPair(x, 31) * 1.8,
    x * 7,
    [0, 2, 3, 6, 9, 10, 12].includes(index) ? undefined : "detail",
]);

/** The villages past both ends: houses along the coast road, their fronts to
 *  it, with trees behind. */
const villageRows = [-1, 1].flatMap((side) =>
    Array.from({ length: 22 }, (_, i): Row => {
        //  The land's side starts past the rows of shops.
        const isSeaward = i % 2 === 0;
        const x = side * ((isSeaward ? 134 : 206) + Math.floor(i / 2) * 17);
        const back = (isSeaward ? -1 : 1) * (15 + ((i * 7) % 5));
        const piece = i % 7 === 3 ? "grove" : i % 3 ? "villa-a" : "villa-b";
        return [
            piece,
            x,
            measureRoad(x) + back,
            (isSeaward ? 0 : 180) + (((i * 37) % 40) - 20),
            i % 4 === 1 ? "detail" : undefined,
        ];
    }),
);

/** Middle and far, past the road and a wide green that stays open, or out
 *  on the water: the pier with its wheel, the lighthouse on its rock, boats,
 *  the coaster, the fair and the town, each a shape against the hills. */
const farRows: Row[] = [
    ["pier", pierDeck.x, pierDeck.z, pierDeck.turn],
    ["lighthouse", -103, -78, 150],
    //  Few, at uneven distances, so most of the sea stays open.
    ["boat-sail", 82, -87, 110, 0],
    ["boat-yacht", -62, -158, 20, 14],
    ["boat-fish", 46, -262, 190, 22],
    ["ferry", -70, -350, 0, 110],
    ["buoy", -40, -84, 0, 0],
    ["mole", 206, -84, 20],
    //  Out past the pier courses' rings, where the rock reads as a
    //  shape on the water and not a close, faceted prop.
    ["sea-rock", 268, -258, 30],
    ["sea-rock", -232, -236, 110],
    ["coaster", 104, 114, 172],
    ["swing-ride", -98, 82, 0],
    ["stalls", -34, 94, 180],
    ["stalls", -74, 96, 150],
    ["row-houses", 130, 84, 180],
    ["row-arcade", 167, 84, 180],
    ["row-arcade", -140, 84, 180],
    ["row-houses", -177, 84, 180],
    ["park-gate", 52, 78, 180],
    ["grove", -8, 84, 10],
    ["grove", 18, 78, 200, "detail"],
    ["pine", 2, 90, 0],
    ["grove", -112, 108, 60],
    ["pine", -104, 116, 30, "detail"],
    ["grove", -92, 140, 300],
    ["grove", -4, 136, 120, "detail"],
    ["grove", -52, 105, 13],
    ["grove", -22, 121, 94],
    ["grove", -66, 131, 32],
    ["grove", -122, 124, 180],
    ["grove", 31, 94, 130],
    ["grove", 101, 81, 70],
    ["grove", 72, 78, 100],
    ["bench-lamp", -48, 81, 0],
    ["planter", -18, 80, 0],
    ["bench-lamp", 62, 91, -9],
    ["planter", 43, 96, 91],
    ["stalls", 78, 95, -6],
    ["palm-tall-low", -24, 80, 40],
    ["palm-tall-low", -44, 80, 160],
    ["palm-tall-low", -64, 80, 280],
    ["hotel-slab", -24, 152, 184],
    ["beach-huts", 88, -36, -3],
    ["beach-huts", -96, -36, 3],
    ...streetRows,
    ...villageRows,
];

/** Lamps set in the sand beside the home's stage, each shining up at the
 *  lifeguard tower or a palm, on the screens `shownOn` lists. The blue end's
 *  camera sees the tower at its edge, so the match leaves them off. Each
 *  lights the matte faces within `reach` metres of its lens, at `y`, by
 *  the kit's shader, and its housing stands at `x`, `z`, its lens tipped
 *  along `turn`. */
export const uplights: {
    shownOn: readonly VenueScreen[];
    lights: readonly {
        x: number;
        y: number;
        z: number;
        turn: number;
        reach: number;
        color: readonly [number, number, number];
    }[];
} = {
    shownOn: [VenueScreen.Home, VenueScreen.Course],
    lights: [
        //  Under the lifeguard tower, on the stage's side.
        {
            x: -17.4,
            y: 0.6,
            z: -36.2,
            turn: 90,
            reach: 11,
            color: [6, 3.6, 1.8],
        },
        {
            x: -17.4,
            y: 0.6,
            z: -40.2,
            turn: 90,
            reach: 11,
            color: [6, 3.6, 1.8],
        },
        //  The leaning palm and the tall one beside the tower.
        {
            x: -25.8,
            y: 0.6,
            z: -33.2,
            turn: 90,
            reach: 10,
            color: [5, 3, 1.6],
        },
        {
            x: -4.6,
            y: 0.6,
            z: -33.6,
            turn: 90,
            reach: 12,
            color: [5, 3, 1.6],
        },
    ],
};

/** The flight course passes the moored boats and the liner. Home has
 *  its own launch and sloop. Keep the horizon clear behind a low ball. */
const bayDressing: VenuePlacement[] = [
    { piece: "boat-fish", x: 133.3, z: -111.1, turn: 64, sail: 0 },
    { piece: "boat-sail", x: 155.2, z: -156.1, turn: 244, sail: 0 },
    {
        piece: "liner",
        x: 420,
        z: -560,
        turn: 20,
        sail: 40,
        screens: [VenueScreen.Home, VenueScreen.Course],
    },
];

/** What the colours of the far hotels and the villages are multiplied
 *  by: a step darker and bluer than the fair before them. */
const dusk = [0.46, 0.5, 0.76] as const;

/** Pale walls a ball crosses as the far end sees it: never as bright as it. */
const quiet = [0.56, 0.54, 0.7] as const;
/** The squares' fronts and stalls, which a lob crosses from over a stand. */
const evening = [0.74, 0.72, 0.84] as const;
/** The two great houses', whose walls their own lamps reach. */
const warmed = [1.3, 1.04, 0.92] as const;

/** One great house over the roofs past each end, off its middle: a grand hotel
 *  behind blue's and a dance hall behind orange's. */
const landmarks: VenuePlacement[] = [
    { piece: "grand", x: 136, z: -23, turn: -90, tint: warmed },
    { piece: "palace", x: -137, z: 21, turn: 90, tint: warmed },
];

/** The club's, whose pale walls the court's floodlights reach. */
const lampless = [0.52, 0.53, 0.62] as const;

/** A palm as tall and as green as its own place made it, so no two in a row
 *  are alike. */
function grown(row: VenuePlacement): VenuePlacement {
    const green = 0.82 + hashPair(row.z, row.x) * 0.3;
    return {
        ...row,
        size: 0.84 + hashPair(row.x, row.z) * 0.32,
        tint: [green * 1.04, green, green * 0.94],
    };
}

/** A ring of stone round each near palm that stands on boards or paving. */
const palmRings = place(nearRows)
    .filter(({ piece, z }) => piece.startsWith("palm") && z > 0)
    .map((palm, i): VenuePlacement => ({
        piece: "palm-ring",
        x: palm.x,
        z: palm.z,
        turn: i * 77,
        round: grown(palm),
    }));

/** Every piece of the world outside the walls, where it stands. What shows
 *  past an end's stand at a low ball's height is unlit, so no light stands
 *  behind the ball there. The promenades past each end are lit on the
 *  screens with no ball in play. */
export const venueLayout: readonly VenuePlacement[] = [
    ...place([...nearRows, ...squareRows]).flatMap((row) => {
        if (row.piece === "club") return { ...row, tint: lampless };
        if (row.piece.startsWith("palm")) return grown(row);
        if (row.piece.startsWith("promenade"))
            return [
                {
                    ...row,
                    tint: quiet,
                    isUnlit: true,
                    screens: [VenueScreen.Match, VenueScreen.Practice],
                },
                {
                    ...row,
                    tint: quiet,
                    screens: [VenueScreen.Home, VenueScreen.Course],
                },
            ];
        if (row.piece === "bench-lamp" || row.piece === "fountain")
            return { ...row, isUnlit: true };
        return /^(row-|stalls)/.test(row.piece)
            ? { ...row, tint: evening }
            : row;
    }),
    ...place(farRows).map((row) => {
        if (row.piece.startsWith("palm")) return grown(row);
        return row.piece.startsWith("hotel") || row.piece.startsWith("villa")
            ? { ...row, tint: dusk }
            : row;
    }),
    ...palmRings,
    ...rim,
    ...landmarks,
    ...bayDressing,
    ...uplights.lights.map(({ x, z, turn }): VenuePlacement => ({
        piece: "uplight",
        x,
        z,
        turn,
        screens: uplights.shownOn,
    })),
];

/** The hill town: its streets by their distance from the court, metres a row
 *  of houses takes along one, the chapels by their street and their place on
 *  it, how many tries of a tree, and the farther town's bare lights. */
export const hillside = {
    streets: [180, 203, 227, 252, 280],
    row: 24.3,
    chapels: [
        [2, 12],
        [4, 19],
    ],
    /** How much of each colour a street takes from the one before: the higher
     *  ones stand darker and bluer. */
    fade: [0.8, 0.85, 0.95],
    trees: 420,
    /** Metres out to which they stand. */
    treesTo: 245,
    /** Metres out past which a tree stands in its plain form. */
    leaves: 190,
    lights: 90,
} as const;

/** The cars on the coast road, what their coral paint is multiplied by in
 *  turn, and half the stretch they keep to. */
export const traffic = {
    cars: 4,
    paints: [
        [1, 1, 1],
        [0.9, 4.6, 6],
        [0.12, 1.5, 3],
        [1, 2.9, 1.1],
        [0.2, 0.5, 2],
    ],
    halfRun: 134,
} as const;

/** The wheel turns about its hub, a turn in this many seconds, and each
 *  cabin turns back by the wheel's angle, so it hangs level. */
export const wheelTurnSeconds = 150;
/** The lower rim dims beside the wall. Heights where the lamps start
 *  to brighten and reach full light, in metres. */
export const wheelLitFrom = [14.5, 28.5] as const;
/** The same for its bulbs' glows, which are whole only near its top, over most of
 *  the ball's flight. */
export const wheelHalosFrom = [14.5, 48] as const;
/** The screens that light the fairground kit and the hill town's
 * evening windows. The shared pier has its own steady bulbs on every
 * screen. At the court its lowest rim lights fade behind a low ball. */
export const rides: { litOn: readonly VenueScreen[] } = {
    litOn: [VenueScreen.Home, VenueScreen.Course],
};
/** Only the night comparison puts a moon over the flight course. */
export const moon: { shownOn: readonly VenueScreen[] } = {
    shownOn: matchLight.sunlit ? [] : [VenueScreen.Course],
};
/** The screens on which the lighthouse's two beams sweep the bay, a turn in
 *  `turnSeconds`: the light of a piece's node "beam", which its file holds at
 *  `1 / stretch` of its size, so the piece's bounds stay its body's. A sweep
 *  moving at the edge of a rally's view draws the eye, so the match leaves
 *  them out. */
export const beamSweep: {
    shownOn: readonly VenueScreen[];
    turnSeconds: number;
    stretch: number;
} = {
    shownOn: [VenueScreen.Home, VenueScreen.Course],
    turnSeconds: 16,
    stretch: 10,
};
/** The swing ride's, about its upright. */
export const swingTurnSeconds = 14;
