//  Where the island's working places stand, in metres on the island map,
//  north toward -z. Trees stand 4 m apart, the orchard
//  15 to 25 m from the presses, the presses 25 to 35 m from the dock.

/** A box on the ground: its centre and its full size along x and z. */
export interface Zone {
    centre: [x: number, z: number];
    size: [x: number, z: number];
}

/** What a plot grows today: a fruit, or bare earth waiting to be bought. */
export enum PlotCrop {
    Lime = "lime",
    Orange = "orange",
    Mango = "mango",
    Bare = "bare",
}

/** A crop the chain grows. */
export type Fruit = PlotCrop.Lime | PlotCrop.Orange | PlotCrop.Mango;

export interface Plot extends Zone {
    crop: Fruit | PlotCrop.Bare;
}

/** Metres between two trees of a plot, the trees a plot holds along x and
 *  along z, and a plot's size with a tree's reach to spare inside the
 *  fence: eight trees, four wide by two deep. */
export const treeSpacing = 4;
export const plotTrees: [x: number, z: number] = [4, 2];
export const plotSize: [x: number, z: number] = [
    plotTrees[0] * treeSpacing,
    plotTrees[1] * treeSpacing,
];

/** The west lime plot, the island's one orchard before every tree picked,
 *  and the one that grows the fruit a fresh island can plant. */
export const westLimes: Plot = {
    centre: [-16, 0],
    size: plotSize,
    crop: PlotCrop.Lime,
};

/** The west orange plot and the east side's three, which the island buys
 *  before they stand: until then each is scrub behind a For sale sign. */
export const westOranges: Plot = {
    centre: [-16, -11],
    size: plotSize,
    crop: PlotCrop.Orange,
};
export const northEastLimes: Plot = {
    centre: [16, -11],
    size: plotSize,
    crop: PlotCrop.Lime,
};
export const eastOranges: Plot = {
    centre: [16, 0],
    size: plotSize,
    crop: PlotCrop.Orange,
};
export const southEastPlot: Plot = {
    centre: [16, 11],
    size: plotSize,
    crop: PlotCrop.Bare,
};
/** The mango terrace: the lawn at the hill's foot behind the west orange
 *  plot, which the island buys from the level that opens the shore. */
export const mangoTerrace: Plot = {
    centre: [-17, -21],
    size: plotSize,
    crop: PlotCrop.Mango,
};
export const plotsForSale: readonly Plot[] = [
    westOranges,
    northEastLimes,
    eastOranges,
    southEastPlot,
    mangoTerrace,
];

/** The west bare plot, south of the west limes toward the beach, which
 *  takes limes once its island level opens it. */
export const westBare: Plot = {
    centre: [-16, 11],
    size: plotSize,
    crop: PlotCrop.Bare,
};

/** The first cove's six fenced plots, two columns either side of the
 *  main path, in three rows 3 m apart: the orchards, then the bare plots
 *  toward the beach; then the mango terrace, last so every plot and
 *  socket saved before it keeps its number. */
export const plots: Plot[] = [
    westOranges,
    northEastLimes,
    westLimes,
    eastOranges,
    westBare,
    southEastPlot,
    mangoTerrace,
];

/** Where a plot's trees stand: `plotTrees` of them, `treeSpacing` apart,
 *  round the plot's centre. */
export function listTreeSpots({ centre }: Zone): [x: number, z: number][] {
    const spots: [x: number, z: number][] = [];
    for (let row = 0; row < plotTrees[1]; row++)
        for (let column = 0; column < plotTrees[0]; column++)
            spots.push([
                centre[0] + (column - (plotTrees[0] - 1) / 2) * treeSpacing,
                centre[1] + (row - (plotTrees[1] - 1) / 2) * treeSpacing,
            ]);
    return spots;
}

/** The press huts: the two the island opens with, either side of the
 *  main path between the middle row's plots, and the third the Juicery
 *  sells, east of the path, on the way to the dock. */
export const presses: Zone[] = [
    { centre: [-5, -1], size: [5, 5] },
    { centre: [5, -1], size: [5, 5] },
    { centre: [5, 9], size: [5, 5] },
];

/** The dock's foot at the main path's foot on the south beach, the way it
 *  runs out to sea, 25° east of south, and its deck's length, out over the
 *  shelf to the boat. It stands where the path from the west press and its
 *  counter meets the beach, so the trade is a short walk from the press. */
export const dockFoot: [x: number, z: number] = [-1, 23.5];
export const dockHeading: [x: number, z: number] = [0.423, 0.906];
export const dockLength = 16.5;
/** The dock's heading as a turn about the vertical. */
export const dockTurn = Math.atan2(dockHeading[0], dockHeading[1]);
/** The deck: metres along the dock its planks run from and to, from just
 *  behind its foot to its end, half their length across it, and the height
 *  of their tops, where the map's dock props stood. */
export const deckStart = -0.65;
export const deckEnd = dockLength + 0.35;
export const deckHalfWidth = 1.3;
export const deckTop = 0.96;
/** The height of the boat's open deck: the sailboat's floor aft of its
 *  mast, 0.46 over its waterline at its scale of 2, floated 0.08. */
export const boatDeck = 1.0;

/** Metres along the dock from its foot, across it toward its east side,
 *  and a height. */
export interface DockSpot {
    along: number;
    across: number;
    height: number;
}

export function calculateDockPoint({ along, across, height }: DockSpot): Spot {
    return [
        dockFoot[0] + dockHeading[0] * along + dockHeading[1] * across,
        height,
        dockFoot[1] + dockHeading[1] * along - dockHeading[0] * across,
    ];
}

/** Metres along the dock to the moored boat's side, where a bottle is
 *  loaded onto it and the dock hand hands her crate over. */
export const boatAlong = 13.5;
/** Where the boat takes bottles: the dock's east edge beside its deck. */
export const boatLoadSpot: Spot = calculateDockPoint({
    along: boatAlong,
    across: 1.2,
    height: deckTop,
});

/** Where the deckhand stands on the moored boat's open deck, facing the
 *  dock. */
export const deckhandSpot: Spot = calculateDockPoint({
    along: boatAlong,
    across: 3.3,
    height: boatDeck,
});
export const deckhandFacingRadians = dockTurn + Math.PI / 2;

/** The gangplank the moored boat lays across the water to the dock's edge,
 *  which the deckhand walks ashore on: its dock end, on the planks, and
 *  metres across it from there to the deck. */
export const gangplankAcross: [dock: number, deck: number] = [0.9, 3.0];
export const gangplankDockSpot: Spot = calculateDockPoint({
    along: boatAlong,
    across: gangplankAcross[0],
    height: deckTop,
});

/** Where the deckhand stows a crate from the counter: at the hatch aft of
 *  his spot, where it goes below and out of sight. */
export const holdSpot: Spot = calculateDockPoint({
    along: boatAlong + 0.4,
    across: 4.4,
    height: boatDeck,
});

/** The deck's crate spots, two by two from the bow: metres along the dock
 *  and across it, where the deckhand lays the load's crates. */
export const deckCrateSpots: readonly (readonly [
    along: number,
    across: number,
])[] = [
    [12.9, 3.9],
    [12.9, 4.9],
    [11.7, 3.9],
    [11.7, 4.9],
];

/** The water the trading boat lies in, beside the dock's end, 1.5 m
 *  deep; the boat moors at its centre. */
const mooringPoint = calculateDockPoint({
    along: 14.3,
    across: 4.4,
    height: 0,
});
export const mooring: Zone = {
    centre: [mooringPoint[0], mooringPoint[2]],
    size: [8, 8],
};

/** The fall down the hill's face and its pool, on ground the map holds
 *  flat, which no plant or rock stands on. */
export const waterfall: Zone = { centre: [-4, -26], size: [8, 7] };

/** The lagoon's water, in the island's north-east bite behind its sand
 *  spit, which no rock stands in. */
export const lagoon: Zone = { centre: [25, -26.5], size: [12, 12] };

/** Where a player arrives: on the sand east of the main path below the
 *  bare plots, so the tycoon camera, which centres the character, holds
 *  the whole island and the moored boat at the dock's end, as the core
 *  frame does. */
export const spawn: [x: number, z: number] = [4, 19];

/** The dock's deck, as the box round its slant. */
export const dockZone: Zone = {
    centre: [
        dockFoot[0] + (dockHeading[0] * dockLength) / 2,
        dockFoot[1] + (dockHeading[1] * dockLength) / 2,
    ],
    size: [dockHeading[0] * dockLength + 4, dockHeading[1] * dockLength + 4],
};

/** A model laid at the dock: its model, where it stands, its turn in
 *  degrees, and the height it floats at, or the ground's where left out. */
export interface DockProp {
    model: "crate" | "crate-bottles" | "barrel";
    position: [x: number, z: number];
    yawDegrees: number;
    floatsAt?: number;
}

/** The crates and the barrel at the dock's foot, on the sand east of it,
 *  and a barrel adrift off the dock's end, which stand from the level
 *  that opens the dock. */
export const dockProps: readonly DockProp[] = [
    { model: "crate", position: [6.66, 23.03], yawDegrees: 38 },
    { model: "crate-bottles", position: [7.02, 21.55], yawDegrees: 3 },
    { model: "barrel", position: [5.46, 22.58], yawDegrees: 0 },
    {
        model: "barrel",
        position: [15.92, 30.92],
        yawDegrees: 0,
        floatsAt: 0.96,
    },
];

/** The beach pavilion's site, on the sand south-west of the main path's
 *  foot, the dock's mirror across the path from the opening view. */
export const pavilion: Zone = { centre: [-7.5, 21.8], size: [7, 5] };
/** The pavilion deck's height over the sand at the site's centre. */
export const pavilionDeckRise = 0.5;
/** Where the juice bar's keeper stands behind its counter, from the
 *  site's centre, x then z. */
export const barkeeperAt: [x: number, z: number] = [0.75, 1.3];

/** The bottle book's shelf: on the open sand between the main path's
 *  foot and the crates at the dock's foot, south of the counter, its steps
 *  rising north from the camera, with the sand a character reads it from
 *  in front. */
export const bookShelfZone: Zone = { centre: [3.6, 25.6], size: [3, 4.4] };

/** The dock's task board: a noticeboard at the dock's foot, west of it
 *  between the deck and the pavilion, with the sand a character reads it
 *  from in front. */
export const dockBoardZone: Zone = { centre: [-3.4, 25.6], size: [1.8, 1.2] };

/** The tool rack: beside the main path's west edge, between the presses
 *  and the beach, where a player walking up from the dock passes it,
 *  clear of the pickers' routes and the west press's bottler's walk to
 *  the counter. Its zone reaches the sand in front, where a body takes a
 *  tool, which the path's bush clumps keep off. */
export const toolRackZone: Zone = { centre: [-2.9, 9.2], size: [2.2, 2.8] };

/** The mangrove trail's boardwalk, its points out from the beach west of
 *  the pavilion to the sandbar, and back from the sandbar to the beach,
 *  threading between the shallows' rocks. Each leg's beach end stands on
 *  dry sand, so its ramp meets the beach. */
export const boardwalkLegs: readonly (readonly [x: number, z: number][])[] = [
    [
        [-18, 24],
        [-18, 30],
        [-19.2, 34.6],
        [-24.6, 35.3],
        [-27.2, 33.2],
    ],
    [
        [-27.8, 31.2],
        [-25.2, 28.4],
        [-21.6, 23],
    ],
];
/** Half the boardwalk's width, and the height of its deck over the water;
 *  each leg's ends come down to the ground they rest on. */
export const boardwalkHalfWidth = 0.8;
export const boardwalkDeck = 0.75;

/** The sandbar at the loop's far end, an oval of sand the map raises from
 *  the shallows, which holds the two wild trees. */
export const sandbar: Zone = { centre: [-28.6, 32.2], size: [6, 5] };

/** The trailhead on the sand between the boardwalk's two ends: its posts,
 *  its board and its pennant. */
export const trailheadZone: Zone = { centre: [-19.6, 22.2], size: [2, 1.4] };

/** The trailhead's board, east of its posts, where the finds come home
 *  are pinned, and its face's foot over the ground. */
export const trailBoardCentre: [x: number, z: number] = [
    trailheadZone.centre[0] + 1.5,
    trailheadZone.centre[1] + 0.2,
];
export const trailBoardFoot = 0.5;

/** Where the trail's wild trees stand on the sandbar. */
export const wildTreeSpots: Record<"lime" | "orange", [x: number, z: number]> =
    {
        lime: [-29.8, 31.6],
        orange: [-28.6, 33.1],
    };

/** Each hiding place on the trail, beside the boardwalk within a search's
 *  reach of it, or on the sandbar. */
export const hidingPlaceSpots = {
    "crab-pot": [-16.9, 28.2],
    "hollow-root": [-20.1, 32.2],
    "heron-nest": [-22.2, 36.6],
    crate: [-27.3, 30.9],
    rowboat: [-31.2, 33],
    bottle: [-22.6, 28.2],
} as const satisfies Record<string, [x: number, z: number]>;

/** The boxes round each stretch of the boardwalk and the sandbar, which
 *  no rock, coral, plant or decoration stands in; the trailhead is a work
 *  zone of its own. */
export const trailFootprint: Zone[] = [
    ...boardwalkLegs.flatMap((leg) =>
        leg.slice(1).map(([toX, toZ], index): Zone => {
            const [fromX, fromZ] = leg[index];
            return {
                centre: [(fromX + toX) / 2, (fromZ + toZ) / 2],
                size: [
                    Math.abs(toX - fromX) + boardwalkHalfWidth * 2,
                    Math.abs(toZ - fromZ) + boardwalkHalfWidth * 2,
                ],
            };
        }),
    ),
    sandbar,
];

/** A hiding place's ground, which the tycoon camera closes in at. */
const hidingPlaceZones: Zone[] = Object.values(hidingPlaceSpots).map(
    (centre) => ({ centre, size: [1.6, 1.6] }),
);

/** The festival's stall: beside the main path's west edge between the
 *  tool rack and the pavilion, its front to the south, where the core
 *  camera looks from, with the ground a character reads it from in front. */
export const fairStallZone: Zone = { centre: [-4.2, 15], size: [3.8, 2.6] };

/** The tasting stand: on the open sand east of the dock's noticeboard,
 *  between it and the shore's boulders, its front to the south, where
 *  the core camera looks from. Its zone reaches the sand in front, where
 *  its customers stand. */
export const tastingStandZone: Zone = { centre: [18.6, 22.2], size: [5, 4] };

/** The sell counter's stall and the sand round it: on the sand south of
 *  the west press, a few steps from its spout and from the west lime
 *  plot's trees, clear of the island crate, where the main path leads on
 *  down to the dock. */
export const counterZone: Zone = { centre: [-4, 6.2], size: [2.2, 2.2] };
/** Metres from the counter a body walks bottles in. */
export const counterReach = 1.4;

/** The fruit stand's ground, which buys a level 1 island's raw fruit: the
 *  counter's, which rises in its place at level 2. */
export const fruitStandZone: Zone = counterZone;
/** Metres from the fruit stand a body walks fruit in. */
export const fruitStandReach = 1.4;

/** The places where the crew works: the plots, the presses, the dock, the
 *  pavilion, the bottle book's shelf, the tool rack, the fair's stall, the
 *  tasting stand, the counter and the mangrove trail's trailhead and hiding
 *  places. */
export const workZones: Zone[] = [
    ...plots,
    ...presses,
    dockZone,
    pavilion,
    bookShelfZone,
    dockBoardZone,
    toolRackZone,
    fairStallZone,
    tastingStandZone,
    counterZone,
    trailheadZone,
    ...hidingPlaceZones,
];

/** The fountain's plaza under the hill, the fountain at its centre and
 *  the string lights round it. */
export const plaza: Zone = { centre: [0, -19], size: [9, 8] };

/** The open ground no dressing stands on: the main path from the
 *  fountain's plaza to the beach, the cross path between the orchard
 *  rows, the beach at the main path's foot and the dock's foot. */
export const paths: Zone[] = [
    { centre: [0, 3.5], size: [3, 45] },
    { centre: [0, -5.5], size: [52, 3] },
    plaza,
    { centre: [0, 24], size: [8, 5] },
    { centre: [9.5, 24], size: [5, 5] },
];

/** The land the island keeps for growing: strips on the plateau's east
 *  and west edges, between the plots' hedges and the palms. A palm grove
 *  and boulders dress each until a purchase makes plots of it; nothing is
 *  built on it and the scatter lays nothing on it, so its dressing stands
 *  where the island's dressing lays it. */
export const expansionLand: Zone[] = [
    { centre: [-28, 0], size: [4, 8] },
    { centre: [-28, 9], size: [4, 8] },
    { centre: [28, 0], size: [4, 8] },
    { centre: [28, 9], size: [4, 8] },
];

/** A spot on a strip of expansion land, from its middle in metres:
 *  across, toward the sea, then along, toward the south shore on the
 *  south strips and away from it on the north ones, so no two strips
 *  dress alike. */
export type LandOffset = [across: number, along: number];

/** The point `offset` names on `zone`, a strip of expansion land. */
export function readLandSpot(
    zone: Zone,
    [across, along]: LandOffset,
): [x: number, z: number] {
    const [x, z] = zone.centre;
    const isSouth = zone.centre[1] > 4;
    return [x + Math.sign(x) * across, z + (isSouth ? along : -along)];
}

/** A boulder on the expansion land: its middle and its metres across. A
 *  character stops at it, and the navmesh walls it off. */
export interface LandBoulder {
    x: number;
    z: number;
    size: number;
}

/** Each strip's boulders: a large one in its middle, a smaller one
 *  leaning on it, and one at its end clear of the palms, each well inside
 *  the strip. */
const landBoulders: [...LandOffset, size: number][] = [
    [0.3, -0.5, 2.6],
    [-0.9, 0.9, 1.5],
    [0.9, -3, 1.5],
];

/** Metres a land boulder is sunk below the lowest ground under it, as
 *  the shore's are, so it reads as bedrock. */
export const landBoulderSink = 0.2;

/** Every boulder on the expansion land, which the island draws and the
 *  room walls. */
export function listLandBoulders(): LandBoulder[] {
    return expansionLand.flatMap((zone) =>
        landBoulders.map(([across, along, size]) => {
            const [x, z] = readLandSpot(zone, [across, along]);
            return { x, z, size };
        }),
    );
}

/** Whether the point lies inside the zone, grown by `margin` metres. */
export function isInZone(zone: Zone, x: number, z: number, margin = 0) {
    return (
        Math.abs(x - zone.centre[0]) <= zone.size[0] / 2 + margin &&
        Math.abs(z - zone.centre[1]) <= zone.size[1] / 2 + margin
    );
}

/** The height the plateau stands at, where the plots and the paths lie. */
export const plateau = 0.8;

/** A point on the island in metres, the height included. */
export type Spot = [x: number, y: number, z: number];

/** Where the pavilion's crate stands, and its bar once built: the site's
 *  front corner toward the main path. */
export const pavilionCrateSpot: Spot = [
    pavilion.centre[0] + 3.5,
    plateau,
    pavilion.centre[1] + 2.4,
];

/** A tree spot of a plot: the fruit its tree bears, and whether its plot
 *  is an orchard, whose trees version 2 of the socket save planted. */
export interface TreeSocket {
    spot: [x: number, z: number];
    fruit: Fruit;
    isOrchard: boolean;
    /** The plot it stands in. */
    plot: Plot;
}

/** The fruit a bare plot's tree bears. */
const boughtFruit = PlotCrop.Lime;

/** Every plot's tree spots as sockets: each orchard's eight, then the bare
 *  plots'. A fresh island opens with every socket empty and the first
 *  tree's price in its treasury, so the first tree is the player's first
 *  purchase, and the treasury buys every tree after it. The west lime plot
 *  comes first, so its spots keep the numbers its records were saved under
 *  when it was the island's only orchard. */
export const sockets: TreeSocket[] = [
    westLimes,
    ...plots.filter((plot) => plot !== westLimes),
].flatMap((plot) =>
    listTreeSpots(plot).map((spot) =>
        plot.crop === PlotCrop.Bare
            ? { spot, fruit: boughtFruit, isOrchard: false, plot }
            : { spot, fruit: plot.crop, isOrchard: true, plot },
    ),
);

/** A press's places, from its stall's centre: its two hoppers are the
 *  crates west and east of the press, the spout crate stands in front of
 *  the counter its jugs fill on, and the handle is behind the vat, north
 *  of it. */
export function westHopperSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x - 1.55, plateau, z + 1.3];
}

export function eastHopperSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x + 1.62, plateau, z + 1.3];
}

/** The hopper crates' turns about the vertical. */
export const westHopperTurn = 0.2;
export const eastHopperTurn = -0.12;

export function spoutSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x + 0.9, plateau, z + 2.9];
}

/** How far south of the press's centre its vat stands, under the hut's
 *  ridge. */
export const vatSouth = 0.4;
/** The middle of a press's counter in front of its vat, from the press's
 *  centre, and its top: the kit's bench is 0.225 m tall, stood twice that. */
export const counterCentre: [x: number, z: number] = [0.35, 1.55];
export const counterTop = 0.45;

export function vatSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x, plateau, z + vatSouth];
}

/** Where a body stands to work the handle: behind the press frame's back
 *  rails, which stand 0.45 to 0.55 m north of the centre, by a body's
 *  width, so the rails pass in front of its legs. */
export function handleSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x, plateau, z - 0.95];
}

/** Where a press files a mangrove trail's page: the front of its hut,
 *  between its two hoppers. */
export function pageSlotSpot(press: number): Spot {
    const [x, z] = presses[press].centre;
    return [x, plateau, z + 2];
}

/** The counter, where bottles sell: on the plateau's sand south of the
 *  west press. */
export const counterSpot: Spot = [
    counterZone.centre[0],
    plateau,
    counterZone.centre[1],
];

/** The fruit stand, where a level 1 island's fruit sells. */
export const fruitStandSpot: Spot = [
    fruitStandZone.centre[0],
    plateau,
    fruitStandZone.centre[1],
];

/** Both stalls use the same canopy. The counter turns to face the boat. */
export const stallScale = 1.8;
export const stallTurn = Math.atan2(
    mooring.centre[0] - counterSpot[0],
    mooring.centre[1] - counterSpot[2],
);

/** Where a worker sells fruit: on the stand's plot side, in its reach. */
export const fruitStandStand: Spot = [
    fruitStandSpot[0] - 1,
    fruitStandSpot[1],
    fruitStandSpot[2] - 0.3,
];

/** Where a bottler sells: on the counter's island side, in its reach. */
export const counterStand: Spot = [
    counterSpot[0] - 0.3,
    counterSpot[1],
    counterSpot[2] - 1,
];

/** Where "nearest" is read from with no character: the plots' middle, on
 *  the main path. */
export const plotsMiddle = { x: 0, z: 0 };

/** The crates of sold bottles by the counter, on the sand at its east side
 *  toward the dock: two side by side, and a third the view stacks on the
 *  first. */
export const counterCrateSpots: readonly Spot[] = [
    [counterSpot[0] + 1.6, counterSpot[1], counterSpot[2] + 0.4],
    [counterSpot[0] + 1.6, counterSpot[1], counterSpot[2] - 0.35],
];

/** Where the deckhand stands to take a crate up from the counter's pile,
 *  east of it by the hands' reach, and the pile's middle he faces. */
export const counterPickSpot: Spot = [
    counterSpot[0] + 2.25,
    counterSpot[1],
    counterSpot[2] + 0.02,
];
export const counterPileCentre: [x: number, z: number] = [
    counterSpot[0] + 1.6,
    counterSpot[2] + 0.02,
];
/** The dock's foot on the sand, at the sand's height there, which the
 *  deckhand walks by between the planks and the counter's pile, so his way
 *  keeps to the dock. */
export const dockFootSpot: Spot = [dockFoot[0], 0.4, dockFoot[1]];

/** The counter's lamp post, behind its north-west corner, where it hides
 *  nothing from the map camera, its lantern hung over the counter. */
export const counterLampFoot: [x: number, z: number] = [
    counterSpot[0] - 1.2,
    counterSpot[2] - 1.2,
];

/** The bottle book's shelf, at its footprint's middle. */
export const bookShelfSpot: Spot = [
    bookShelfZone.centre[0],
    plateau,
    bookShelfZone.centre[1],
];

/** The dock's task board, at its footprint's middle. */
export const dockBoardSpot: Spot = [
    dockBoardZone.centre[0],
    plateau,
    dockBoardZone.centre[1],
];

/** The fair's stall, at its footprint's middle. */
export const fairStallSpot: Spot = [
    fairStallZone.centre[0],
    plateau,
    fairStallZone.centre[1],
];

/** The tasting stand's cart, at the back of its zone. */
export const tastingStandSpot: Spot = [
    tastingStandZone.centre[0],
    plateau,
    tastingStandZone.centre[1] - 0.8,
];

/** Where each of the stand's three customers waits, in an arc round the
 *  front of the cart, x then z: far enough apart that the asks over them,
 *  which scale with the camera's distance alone, never cover each other
 *  on a phone's 393-pixel-high page, and the outer two nearer the cart, so
 *  the east one stands short of the waterline. */
export const customerPlaces: readonly [x: number, z: number][] = [
    [-2.3, 0.5],
    [0, 1.5],
    [2.3, 0.5],
].map(([across, out]) => [
    tastingStandSpot[0] + across,
    tastingStandSpot[2] + out,
]);

/** The beach hut the customers change in, behind the cart's west end, its
 *  door to the south: a customer sets off from its middle, which its walls
 *  and roof hide from every camera, steps out of its door and walks back
 *  in when it leaves. */
export const beachHutZone: Zone = { centre: [16.6, 18.8], size: [1.5, 1.4] };

/** The brand's sign at the dock's foot, its pennant on its post. */
export const brandSignSpot: Spot = [
    dockFoot[0] - 1.6,
    plateau,
    dockFoot[1] - 1.3,
];

/** The island crate, beside the main path south of the plaza, where goods
 *  a player lost wait for anyone to take. */
export const crateSpot: Spot = [-4.5, plateau, 3];

/** A plot's fence: a post every `fenceSpan` metres along each side, and
 *  the span in the middle of the side toward the main path left open. */
export const fenceSpan = 2;
export const fencePost = { width: 0.24, height: 1.05 };

/** The side of `plot`'s fence left open, clockwise from the north as
 *  `listFenceCorners` lists them: the one toward the main path. */
export function readOpenSide({ centre }: Zone) {
    return centre[0] > 0 ? 3 : 1;
}

/** The corners of a plot's fence, clockwise seen from above from the
 *  north-west: the north, east, south and west sides each run from one
 *  to the next. */
export function listFenceCorners({ centre, size }: Zone): [number, number][] {
    const [x, z] = centre;
    const halfX = size[0] / 2;
    const halfZ = size[1] / 2;
    return [
        [x - halfX, z - halfZ],
        [x + halfX, z - halfZ],
        [x + halfX, z + halfZ],
        [x - halfX, z + halfZ],
    ];
}

/** The span of a fence side's `spans` left open: the middle one. */
export function readGateSpan(spans: number) {
    return Math.floor(spans / 2);
}

/** The share of a fence side its open span runs from and to, post to
 *  post. */
export function readGateShares(spans: number): [from: number, to: number] {
    const gate = readGateSpan(spans);
    return [gate / spans, (gate + 1) / spans];
}

/** Where `plot`'s gate posts stand on its open side, post to post. */
export function readGateEnds(
    plot: Zone,
): [from: [x: number, z: number], to: [x: number, z: number]] {
    const corners = listFenceCorners(plot);
    const side = readOpenSide(plot);
    const [fromX, fromZ] = corners[side];
    const [toX, toZ] = corners[(side + 1) % corners.length];
    const [shareFrom, shareTo] = readGateShares(
        Math.round(Math.hypot(toX - fromX, toZ - fromZ) / fenceSpan),
    );
    const at = (share: number): [x: number, z: number] => [
        fromX + (toX - fromX) * share,
        fromZ + (toZ - fromZ) * share,
    ];
    return [at(shareFrom), at(shareTo)];
}

/** What a clump of bushes is: berry bushes at a bare plot's fence,
 *  flowering shrubs beside the main path above the cross path, or shrubs
 *  at an orchard's fence. */
export enum BedKind {
    Berry = "berry",
    Path = "path",
    Fence = "fence",
}

/** A clump of bushes: its kind and the spots its plants stand on. */
export interface BedClump {
    kind: BedKind;
    spots: [x: number, z: number][];
}

/** Metres a clump's three plants stand from its middle. */
const clumpRadius = 0.7;
/** Metres outside a plot's corner, along x and along z, its clump stands. */
const cornerClumpOffset = 1.2;
/** Metres outside a plot's fence the clump midway along a side stands. */
const sideClumpOffset = 1.3;
/** Metres two clumps' middles stand apart at least, so the corners of two
 *  plots facing each other share one clump. */
const clumpSpacing = 2.5;
/** Metres a plant stands off a gate's approach: its reach and a walker's
 *  width. */
const gateClearance = 1.2;

/** The clumps beside the main path north of the presses, on both sides:
 *  each its metres from x = 0, its z and its kind. South of them the path
 *  runs open, and the bushes stand by the plots' fences. */
const pathClumps: [x: number, z: number, kind: BedKind][] = [
    [3, -9.5, BedKind.Path],
    [3, -15, BedKind.Path],
    [5.6, -21.5, BedKind.Path],
];

/** The ground in front of each plot's gate, from the gate out to the main
 *  path, which a clump keeps off. */
export function listGateApproaches(): Zone[] {
    const pathEdge = paths[0].size[0] / 2;
    return plots.map((plot) => {
        const [[gateX, fromZ], [, toZ]] = readGateEnds(plot);
        const outerX = Math.sign(gateX) * pathEdge;
        return {
            centre: [(gateX + outerX) / 2, (fromZ + toZ) / 2],
            size: [Math.abs(gateX - outerX), Math.abs(toZ - fromZ)],
        };
    });
}

const gateApproaches = listGateApproaches();

/** The ground no palm, rock or bush stands on, each gate's approach
 *  included. */
export const keptClear: Zone[] = [
    ...plots,
    ...expansionLand,
    ...presses,
    ...paths,
    dockZone,
    pavilion,
    bookShelfZone,
    toolRackZone,
    fairStallZone,
    tastingStandZone,
    beachHutZone,
    counterZone,
    mooring,
    lagoon,
    waterfall,
    ...gateApproaches,
    ...trailFootprint,
    trailheadZone,
];

/** Whether a plant at `x`, `z` stands on ground the scatter keeps clear,
 *  or within `gateClearance` of a gate's approach. */
export function isKeptClear(x: number, z: number) {
    return (
        keptClear.some((zone) => isInZone(zone, x, z, 0.4)) ||
        gateApproaches.some((zone) => isInZone(zone, x, z, gateClearance))
    );
}

/** The middles of each plot's clumps: its four corners, three along each
 *  of its north and south sides, and midway along its outer side. */
function listFenceClumpMiddles(plot: Plot): [x: number, z: number][] {
    const [x, z] = plot.centre;
    const halfX = plot.size[0] / 2;
    const halfZ = plot.size[1] / 2;
    const middles: [number, number][] = [];
    for (const sideX of [-1, 1])
        for (const sideZ of [-1, 1])
            middles.push([
                x + sideX * (halfX + cornerClumpOffset),
                z + sideZ * (halfZ + cornerClumpOffset),
            ]);
    for (const along of [-0.5, 0, 0.5])
        middles.push(
            [x + along * halfX, z - halfZ - sideClumpOffset],
            [x + along * halfX, z + halfZ + sideClumpOffset],
        );
    //  The side away from the gate, the outer one.
    const outward = readOpenSide(plot) === 1 ? -1 : 1;
    middles.push([x + outward * (halfX + sideClumpOffset), z]);
    return middles;
}

/** Every clump of bushes, in the order the dressing lays them: the main
 *  path's, then each plot's. A plant on ground kept clear or in a gate's
 *  approach is left out, and a clump too near one laid before it. */
export function listBedClumps(): BedClump[] {
    const middles: { kind: BedKind; at: [number, number] }[] = [];
    for (const [row, z, kind] of pathClumps)
        for (const side of [-1, 1]) middles.push({ kind, at: [side * row, z] });
    //  A bare plot's fence wears berry bushes, an orchard's low shrubs.
    for (const plot of plots)
        for (const at of listFenceClumpMiddles(plot))
            middles.push({
                kind:
                    plot.crop === PlotCrop.Bare ? BedKind.Berry : BedKind.Fence,
                at,
            });
    const clumps: BedClump[] = [];
    const laid: [number, number][] = [];
    for (const { kind, at } of middles) {
        if (
            laid.some(
                ([x, z]) => Math.hypot(x - at[0], z - at[1]) < clumpSpacing,
            )
        )
            continue;
        laid.push(at);
        const spots: [number, number][] = [];
        for (let plant = 0; plant < 3; plant++) {
            const turnRadians = (plant / 3) * Math.PI * 2 + at[0] + at[1];
            const x = at[0] + Math.cos(turnRadians) * clumpRadius;
            const z = at[1] + Math.sin(turnRadians) * clumpRadius;
            if (!isKeptClear(x, z)) spots.push([x, z]);
        }
        if (spots.length > 0) clumps.push({ kind, spots });
    }
    return clumps;
}

/** `plot`'s fence as walls a body stops at and a route goes round: each
 *  side whole, and the open side as its two pieces either side of its
 *  gate, out to their posts' outer faces. A bare plot's fence is its
 *  posts alone, so it walls each post. */
export function listFenceWalls(plot: Plot): Zone[] {
    const zones: Zone[] = [];
    const corners = listFenceCorners(plot);
    corners.forEach(([fromX, fromZ], side) => {
        const [toX, toZ] = corners[(side + 1) % corners.length];
        const length = Math.hypot(toX - fromX, toZ - fromZ);
        const spans = Math.round(length / fenceSpan);
        if (plot.crop === PlotCrop.Bare) {
            for (let span = 0; span < spans; span++)
                zones.push({
                    centre: [
                        fromX + ((toX - fromX) * span) / spans,
                        fromZ + ((toZ - fromZ) * span) / spans,
                    ],
                    size: [fencePost.width, fencePost.width],
                });
            return;
        }
        const [gateFrom, gateTo] = readGateShares(spans);
        //  The shares of the side each piece runs, out to its posts'
        //  outer faces.
        const post = fencePost.width / 2 / length;
        const pieces: [number, number][] =
            side === readOpenSide(plot)
                ? [
                      [0, gateFrom + post],
                      [gateTo - post, 1],
                  ]
                : [[0, 1]];
        for (const [from, to] of pieces) {
            const at = (share: number) => [
                fromX + (toX - fromX) * share,
                fromZ + (toZ - fromZ) * share,
            ];
            const [startX, startZ] = at(from);
            const [endX, endZ] = at(to);
            zones.push({
                centre: [(startX + endX) / 2, (startZ + endZ) / 2],
                size: [
                    Math.abs(endX - startX) || fencePost.width,
                    Math.abs(endZ - startZ) || fencePost.width,
                ],
            });
        }
    });
    return zones;
}
