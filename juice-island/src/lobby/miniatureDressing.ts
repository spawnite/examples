import {
    BufferGeometry,
    Color,
    CylinderGeometry,
    Float32BufferAttribute,
    OctahedronGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
    bookShelfZone,
    fairStallZone,
    isInZone,
    plotSize,
    tastingStandZone,
    type Zone,
} from "../land/layout";
import { fallChannel } from "../views/hill";
import { southPalmCorner, southPalmLine } from "../views/IslandDressing";
import { hashPoint } from "../views/scatter";
import {
    addBox,
    addQuad,
    type Builder,
    finishGeometry,
    type Point,
    woodColour,
} from "../views/woodwork";
import {
    listShorePoints,
    readIslandHeight,
    readIslandMiddle,
} from "./miniatureGround";

//  What a miniature draws that no preview holds, laid from the island's own
//  layout, so a fresh island reads lived-in: the palm ring round its coast, scrub over the plots it has not
//  bought, a fence round each it has, the stalls every island stands, and
//  its islanders at work. Every size is in the island's own metres.

/** The most palms one miniature draws, its placed ones first, as the
 *  preview keeps them for the phone's triangle budget. */
export const mostMiniaturePalms = 64;

/** A plant the dressing lays: its spot, its turn and its size against
 *  the island's own. */
export interface MiniaturePlant {
    x: number;
    z: number;
    turn: number;
    scale: number;
}

/** The fall at miniature size, in the island's metres: a sheet of
 *  falling water down the hill's face in the fall's channel, from its lip
 *  to the flat at its foot, a little over the ground so the face never
 *  shows through, and the blue pool it lands in. */
const fallLip = fallChannel.centre[1] - 3.5;
const fallBase = fallChannel.centre[1] + 1.5;
const fallWidth = 5.6;
const fallLift = 0.3;
const fallSteps = 10;
const poolRadius = 3.6;

/** Where the fall lands in its pool, at the pool's surface, where its
 *  spray and mist rise. */
export const fallFoot: Point = [
    fallChannel.centre[0],
    readIslandHeight(fallChannel.centre[0], fallBase + poolRadius) + fallLift,
    fallBase + 0.6,
];
/** The pool's middle, past the foot, and the room round it the palm ring
 *  and the shore's rocks leave open: the island's coast search finds the
 *  pool's bank as a shore, so they would stand round it, in front of the
 *  fall. */
const poolCentre: [x: number, z: number] = [
    fallChannel.centre[0],
    fallBase + poolRadius * 0.6,
];
const poolClearing: Zone = {
    centre: [poolCentre[0], poolCentre[1] + 2],
    size: [poolRadius * 5.5, poolRadius * 5],
};

/** Whether a shore point stands clear of the fall's pool, where neither
 *  a ring palm nor a shore rock stands. */
export function isClearOfPool(x: number, z: number) {
    return !isInZone(poolClearing, x, z);
}

/** Spots round the coast the ring takes, before the south beach's. */
const ringSpots = 40;
/** Metres inland of the beach the ring's palms stand, the outer one and
 *  a second behind it, so the ring reads as a thick fringe. */
const ringInsets = [1.5, 5] as const;

/** The island's palm ring at miniature size at `level`: on the beach
 *  round the coast, two deep, each leaning out over the sand as
 *  the frame's palms do. The open south beach in front of the dock keeps
 *  none but at its corners, as the island's own ring leaves it. Taller than
 *  the island's own palms, so a palm reads from the lobby's camera. */
export function readRingPalms(level: number): readonly MiniaturePlant[] {
    let palms = ringPalms.get(level);
    if (!palms) {
        palms = layRingPalms(level);
        ringPalms.set(level, palms);
    }
    return palms;
}

const ringPalms = new Map<number, readonly MiniaturePlant[]>();

function layRingPalms(level: number): MiniaturePlant[] {
    return listShorePoints(ringSpots, level)
        .filter(([x, z]) => z < southPalmLine || Math.abs(x) > southPalmCorner)
        .filter(([x, z]) => isClearOfPool(x, z))
        .flatMap(([shoreX, shoreZ]) => {
            //  From the island's middle, so a palm steps inland.
            const [middleX, middleZ] = readIslandMiddle(level);
            const x = shoreX - middleX;
            const z = shoreZ - middleZ;
            const distance = Math.hypot(x, z);
            return ringInsets.map((inset, deep) => {
                const share = (distance - inset) / distance;
                //  The second palm steps along the coast, off the first's line.
                const along = deep === 0 ? 0 : 2.2;
                const palmX = x * share - (z / distance) * along;
                const palmZ = z * share + (x / distance) * along;
                return {
                    x: middleX + palmX,
                    z: middleZ + palmZ,
                    //  The palm model leans along its +x: turn it outward,
                    //  give or take a little.
                    turn:
                        Math.atan2(-palmZ, palmX) +
                        (hashPoint(palmX, palmZ, 3) - 0.5) * 0.9,
                    scale: 1.25 + hashPoint(palmX, palmZ, 4) * 0.45,
                };
            });
        });
}

/** Metres between two of the hill's shrubs, and the height above which
 *  the hill's crown stands. */
const crownStep = 3;
const crownFoot = 7;

/** The bushes on the hill's crown, round crowns clear of the fall's
 *  channel, so a miniature's hill reads green round its fall, not as bare
 *  rock. A crown costs a tenth of the island's
 *  own tree fern, so the hill holds twice the plants for a fifth of the
 *  triangles. Each `scale` is the crown's radius. */
export const hillCrowns: readonly MiniaturePlant[] = layHillCrowns();

function layHillCrowns() {
    const shrubs: MiniaturePlant[] = [];
    for (let x = -44; x <= 44; x += crownStep)
        for (let z = -44; z <= 44; z += crownStep)
            if (
                readIslandHeight(x, z) > crownFoot &&
                !isInZone(fallChannel, x, z, 1.5)
            )
                shrubs.push({
                    x: x + (hashPoint(x, z, 7) - 0.5) * 1.5,
                    z: z + (hashPoint(x, z, 8) - 0.5) * 1.5,
                    turn: hashPoint(x, z, 5) * Math.PI * 2,
                    scale: 1.3 + hashPoint(x, z, 6) * 0.6,
                });
    return shrubs;
}

/** What a plant of a plot's scrub is: a round crown the lobby draws in
 *  code, or a library model. */
export enum ScrubModel {
    Crown = "crown",
    Palm = "palm",
    FlowerBush = "flower-bush",
}

/** One plant of a plot's scrub, by its model: a crown's `scale` is its
 *  radius, a model's its size against the island's own. */
export interface ScrubPlant {
    model: ScrubModel;
    x: number;
    z: number;
    scale: number;
}

/** Metres between two of a scrub's plants, jittered inside the cell. */
const scrubCell = 2.8;
/** The palms over a plot's scrub, as the island's land for sale grows
 *  them, at its corners. */
const scrubPalmCorners = [
    [-0.36, -0.3],
    [0.4, 0.28],
] as const;

/** The scrub over a plot the island has not bought, as its land for sale
 *  draws it, grown thick enough to read from the lobby's camera as a
 *  grove: round crowns and flowering bushes, a palm at two
 *  corners. A berry bush has no far form, at four times a crown's
 *  triangles, so none stands here. */
export function layScrub({ centre: [centreX, centreZ] }: Zone) {
    const plants: ScrubPlant[] = [];
    const [width, depth] = plotSize;
    for (let x = -width / 2 + 1; x < width / 2; x += scrubCell)
        for (let z = -depth / 2 + 1; z < depth / 2; z += scrubCell) {
            const spotX = centreX + x + (hashPoint(x, z, 31) - 0.5) * 1.6;
            const spotZ = centreZ + z + (hashPoint(x, z, 32) - 0.5) * 1.6;
            const roll = hashPoint(spotX, spotZ, 33);
            const size = hashPoint(spotX, spotZ, 34);
            plants.push(
                roll < 0.75
                    ? {
                          model: ScrubModel.Crown,
                          x: spotX,
                          z: spotZ,
                          scale: 1.4 + size * 0.6,
                      }
                    : {
                          model: ScrubModel.FlowerBush,
                          x: spotX,
                          z: spotZ,
                          scale: 2.6 + size * 1.1,
                      },
            );
        }
    for (const [shareX, shareZ] of scrubPalmCorners)
        plants.push({
            model: ScrubModel.Palm,
            x: centreX + shareX * width,
            z: centreZ + shareZ * depth,
            scale: 1.1,
        });
    return plants;
}

/** The grass a plot's scrub grows on, over its soil. */
export const scrubGrass = new Color("#5f9a36");

/** Metres a miniature's fence stands, and its rails' and posts' thickness:
 *  half again the island's, so it reads from the lobby's camera. */
const fenceHeight = 1.6;
const fenceThickness = 0.3;
/** Metres between two of the fence's posts. */
const fencePostGap = 4;

/** A bought plot's fence round its soil, centred on the plot. */
export function buildFenceGeometry(): BufferGeometry {
    const builder: Builder = { positions: [], colours: [] };
    const [width, depth] = plotSize.map((side) => side + 1);
    const rail = woodColour.clone().multiplyScalar(1.3);
    for (const [along, across, length, turn] of [
        [0, -depth / 2, width, Math.PI / 2],
        [0, depth / 2, width, Math.PI / 2],
        [-width / 2, 0, depth, 0],
        [width / 2, 0, depth, 0],
    ] as const) {
        addBox(builder, {
            foot: [along, fenceHeight * 0.55, across],
            size: [fenceThickness, fenceThickness, length],
            turn,
            colour: rail,
        });
        const posts = Math.round(length / fencePostGap);
        for (let post = 0; post <= posts; post++) {
            const share = post / posts - 0.5;
            const foot: Point =
                turn === 0
                    ? [along, 0, share * length]
                    : [share * length, 0, across];
            addBox(builder, {
                foot,
                size: [fenceThickness, fenceHeight, fenceThickness],
                turn: 0,
                colour: woodColour,
            });
        }
    }
    return finishGeometry(builder);
}

/** The stalls every island stands, the bottle book's shelf, the fair's
 *  stall and the tasting stand, by their zones in the layout. */
export const stallZones: readonly Zone[] = [
    bookShelfZone,
    fairStallZone,
    tastingStandZone,
];

/** A stall's awning stripes, as the island's awnings are striped. */
const awningColours = [new Color("#e8486a"), new Color("#fff1de")];
const stallWidth = 4.2;
const stallDepth = 3;
const postHeight = 3.2;

/** A stall at miniature size: a wooden counter, four posts and a striped
 *  awning sloping down to the front, which faces +z, the lobby's camera. */
export function buildStallGeometry(): BufferGeometry {
    const builder: Builder = { positions: [], colours: [] };
    addBox(builder, {
        foot: [0, 0, stallDepth * 0.3],
        size: [stallWidth, 1.1, 0.8],
        turn: 0,
        colour: woodColour.clone().multiplyScalar(1.25),
    });
    for (const x of [-stallWidth / 2, stallWidth / 2])
        for (const z of [-stallDepth / 2, stallDepth / 2])
            addBox(builder, {
                foot: [x, 0, z],
                size: [0.22, postHeight + (z < 0 ? 0.6 : 0), 0.22],
                turn: 0,
                colour: woodColour,
            });
    const stripes = 6;
    const eave = stallDepth / 2 + 0.5;
    for (let stripe = 0; stripe < stripes; stripe++) {
        const left =
            -stallWidth / 2 - 0.3 + (stripe * (stallWidth + 0.6)) / stripes;
        const right = left + (stallWidth + 0.6) / stripes;
        addQuad(builder, {
            corners: [
                [left, postHeight + 0.7, -eave],
                [left, postHeight - 0.1, eave],
                [right, postHeight - 0.1, eave],
                [right, postHeight + 0.7, -eave],
            ],
            colour: awningColours[stripe % awningColours.length],
        });
    }
    return finishGeometry(builder);
}

/** Where an islander stands at work, as the island's own stand: the
 *  farmer at the west press, the dock hand at the dock's foot, a picker in
 *  the west limes, and a keeper at the fair stall and the tasting stand.
 *  Then the visitors and workers about the plaza, the main path, the fall's
 *  pool, the beach and the margins past the plots, so each island reads
 *  as busy as a crowded island. Six workers stroll the paths
 *  besides. */
export const workingIslanders: readonly [x: number, z: number][] = [
    [-3.2, 1.8],
    [11.4, 25.6],
    [-14, 3],
    [-4.2, 17],
    [18.6, 24.4],
    [2.4, -5],
    [-1.8, -9.5],
    [1.2, -18],
    [-7, -21],
    [-0.5, -23],
    [6.5, 5],
    [-7, 6.5],
    [25, -4],
    [-27, 6],
    [3, 20.5],
    [-10, 20],
    [14, 17.5],
];
export const strollingWorkers = 6;

/** A walker's head colour, which its shirt's instance colour darkens
 *  further: hair, seen from the lobby's camera above. */
const hairColour = new Color(0.22, 0.15, 0.1);

/** A walker in the island's metres, its feet at its origin: a five-sided
 *  body coloured white, so its instance colour is its shirt, and a dark
 *  head over it. */
export function buildWalkerGeometry(): BufferGeometry {
    const body = new CylinderGeometry(0.5, 0.72, 2, 5)
        .translate(0, 1, 0)
        .toNonIndexed();
    const head = new OctahedronGeometry(0.62).translate(0, 2.5, 0);
    const paint = (geometry: BufferGeometry, colour: Color) => {
        const count = geometry.getAttribute("position").count;
        geometry.setAttribute(
            "color",
            new Float32BufferAttribute(
                Array.from({ length: count }, () => colour.toArray()).flat(),
                3,
            ),
        );
        return geometry;
    };
    const walker = mergeGeometries([
        paint(body, new Color(1, 1, 1)),
        paint(head, hairColour),
    ]);
    walker.computeVertexNormals();
    return walker;
}

/** The fall's sheet, with the UVs the engine's `WaterfallMaterial` reads:
 *  u across, and v from 1 at the lip to 0 at the foot. */
export function buildFallGeometry(): BufferGeometry {
    const [x] = fallChannel.centre;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let step = 0; step <= fallSteps; step++) {
        const z = fallLip + ((fallBase - fallLip) * step) / fallSteps;
        //  The highest ground down the channel's middle and a sample either
        //  side along it, since the miniature's ground spans two metres a
        //  cell and the face falls fast, so no stretch sinks into it; the
        //  sheet's sides run into the channel's walls. Its last row lands
        //  on the pool.
        const y =
            step === fallSteps
                ? fallFoot[1]
                : Math.max(
                      ...[-0.25, 0, 0.25].flatMap((share) =>
                          [-1, 0, 1].map((along) =>
                              readIslandHeight(
                                  x + share * fallWidth,
                                  z + along,
                              ),
                          ),
                      ),
                  ) + fallLift;
        positions.push(x - fallWidth / 2, y, z, x + fallWidth / 2, y, z);
        const v = 1 - step / fallSteps;
        uvs.push(0, v, 1, v);
        if (step > 0) {
            const at = step * 2;
            indices.push(at - 2, at, at - 1, at - 1, at, at + 1);
        }
    }
    const strip = new BufferGeometry();
    strip.setAttribute("position", new Float32BufferAttribute(positions, 3));
    strip.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    strip.setIndex(indices);
    strip.computeVertexNormals();
    return strip;
}

/** The pool's colours: white water where the fall lands, the pool's
 *  blue, and its pale rim. */
const poolFoam = new Color("#f4fbff");
const poolBlue = new Color("#2aa8e0");
const poolRim = new Color("#a6ecf6");
/** Sides round the pool, and the share of its radius the blue starts at. */
const poolSides = 12;
const poolBody = 0.55;

/** The pool the fall lands in, a disc of vertex colours: white at the
 *  foot, blue across it and pale at its rim. */
export function buildPoolGeometry(): BufferGeometry {
    const [centreX, centreZ] = poolCentre;
    const y = fallFoot[1];
    const positions: number[] = [];
    const colours: number[] = [];
    const add = (x: number, z: number, colour: Color) => {
        positions.push(x, y, z);
        colours.push(colour.r, colour.g, colour.b);
    };
    const ring = (side: number, share: number) => {
        const angle = (side / poolSides) * Math.PI * 2;
        return [
            centreX + Math.cos(angle) * poolRadius * share,
            centreZ + Math.sin(angle) * poolRadius * share,
        ] as const;
    };
    for (let side = 0; side < poolSides; side++) {
        const [inner, nextInner] = [side, side + 1].map((at) =>
            ring(at, poolBody),
        );
        const [outer, nextOuter] = [side, side + 1].map((at) => ring(at, 1));
        //  The foam's middle lies at the foot, toward the fall.
        add(fallFoot[0], fallFoot[2], poolFoam);
        add(...nextInner, poolBlue);
        add(...inner, poolBlue);
        add(...inner, poolBlue);
        add(...nextInner, poolBlue);
        add(...nextOuter, poolRim);
        add(...inner, poolBlue);
        add(...nextOuter, poolRim);
        add(...outer, poolRim);
    }
    const pool = new BufferGeometry();
    pool.setAttribute("position", new Float32BufferAttribute(positions, 3));
    pool.setAttribute("color", new Float32BufferAttribute(colours, 3));
    return pool;
}
