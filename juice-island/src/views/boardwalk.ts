import { Color } from "three";
import type { GroundSurface } from "@spawnite/engine";
import { listBoardwalkLegs } from "../trail/boardwalk";
import {
    boardwalkHalfWidth,
    hidingPlaceSpots,
    type Spot,
    trailBoardCentre,
    trailBoardFoot,
    trailheadZone,
} from "../land/layout";
import { hashPoint } from "./scatter";
import {
    addBox,
    addLathe,
    addPost,
    type Builder,
    ropeColour,
} from "./woodwork";

//  The mangrove trail's boardwalk in the island's woodwork: planks laid
//  across each stretch, a pile under each edge every few metres that
//  rises on as a rail post, and a rail between the posts. Its planks are
//  paler than the dock's, the lightest value in the frame's lower left,
//  so the trail reads as a line threading the shallows.

const plankPitch = 0.34;
const plankWidth = 0.28;
const plankThickness = 0.08;
const plankShades = ["#d2a878", "#c69a6a", "#dab485", "#bd8f60"].map(
    (hex) => new Color(hex),
);
/** Metres between two posts along a stretch, at most. */
const postSpacing = 2.4;
const postRadius = 0.11;
/** Metres a post stands into the bed, so no gap shows at its foot. */
const postSunk = 0.3;
/** The rail's top over the deck, and its thickness. */
const railHeight = 0.72;
const railThickness = 0.09;
const railColour = new Color("#9a6e45");

/** A point `share` of the way from `from` to `to`. */
function lerpSpot(from: Spot, to: Spot, share: number): Spot {
    return [
        from[0] + (to[0] - from[0]) * share,
        from[1] + (to[1] - from[1]) * share,
        from[2] + (to[2] - from[2]) * share,
    ];
}

interface Stretch {
    from: Spot;
    to: Spot;
}

function addStretch(
    builder: Builder,
    ground: GroundSurface,
    { from, to }: Stretch,
) {
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const turn = Math.atan2(to[0] - from[0], to[2] - from[2]);
    //  The unit across the stretch, toward its right.
    const across: [x: number, z: number] = [Math.cos(turn), -Math.sin(turn)];
    const planks = Math.floor(length / plankPitch);
    for (let plank = 0; plank < planks; plank++) {
        const share = (plank + 0.5) / planks;
        const [x, y, z] = lerpSpot(from, to, share);
        const jitter = hashPoint(x, z, 5) - 0.5;
        addBox(builder, {
            foot: [x, y - plankThickness + jitter * 0.02, z],
            size: [
                boardwalkHalfWidth * 2 + jitter * 0.1,
                plankThickness,
                plankWidth,
            ],
            turn: turn + jitter * 0.04,
            colour: plankShades[plank % plankShades.length],
        });
    }
    const posts = Math.max(1, Math.ceil(length / postSpacing));
    const tops: Spot[][] = [[], []];
    for (let post = 0; post <= posts; post++) {
        const [x, y, z] = lerpSpot(from, to, post / posts);
        [-1, 1].forEach((side, sideIndex) => {
            const postX = x + across[0] * side * (boardwalkHalfWidth - 0.05);
            const postZ = z + across[1] * side * (boardwalkHalfWidth - 0.05);
            const foot =
                Math.min(ground.readHeightAt({ x: postX, z: postZ }), y) -
                postSunk;
            const top = y + railHeight;
            addPost(builder, {
                foot: [postX, foot, postZ],
                height: top + 0.06 - foot,
                radius: postRadius,
            });
            tops[sideIndex].push([postX, top, postZ]);
        });
    }
    //  A rail between each two posts, and a turn of rope at each post's
    //  head.
    for (const side of tops)
        for (let post = 0; post + 1 < side.length; post++) {
            const [fromX, fromY, fromZ] = side[post];
            const [toX, toY, toZ] = side[post + 1];
            addBox(builder, {
                foot: [
                    (fromX + toX) / 2,
                    (fromY + toY) / 2 - railThickness,
                    (fromZ + toZ) / 2,
                ],
                size: [
                    railThickness,
                    railThickness,
                    Math.hypot(toX - fromX, toZ - fromZ),
                ],
                turn,
                colour: railColour,
            });
        }
    for (const side of tops)
        for (const [x, y, z] of side)
            addLathe(builder, {
                outline: [
                    [postRadius + 0.02, y - 0.22],
                    [postRadius + 0.04, y - 0.16],
                    [postRadius + 0.02, y - 0.1],
                ],
                segments: 6,
                at: [x, 0, z],
                colourAt: () => ropeColour,
            });
}

/** The boardwalk's planks, piles and rails, the trailhead and the
 *  heron's nest, on the island's ground. */
export function addBoardwalk(builder: Builder, ground: GroundSurface) {
    const legs = listBoardwalkLegs((x, z) => ground.readHeightAt({ x, z }));
    for (const leg of legs)
        for (let point = 0; point + 1 < leg.length; point++)
            addStretch(builder, ground, {
                from: leg[point],
                to: leg[point + 1],
            });
    addTrailhead(builder, ground);
    addHidingPlaces(builder, ground);
}

const signColour = new Color("#c9a26e");
const boardColour = new Color("#8a5e3a");
const twigShades = ["#7a5a3a", "#5e4630", "#8c6a46"].map(
    (hex) => new Color(hex),
);

/** The trailhead: two posts with the trail's sign across them, and the
 *  board beside them where finds are pinned and returned. */
function addTrailhead(builder: Builder, ground: GroundSurface) {
    const [x, z] = trailheadZone.centre;
    const foot = ground.readHeightAt({ x, z });
    for (const side of [-0.7, 0.7])
        addPost(builder, {
            foot: [x + side, foot, z],
            height: 1.9,
            radius: 0.09,
        });
    addBox(builder, {
        foot: [x, foot + 1.45, z],
        size: [1.7, 0.36, 0.08],
        turn: 0,
        colour: signColour,
    });
    //  The board, its face to the camera in the south, with a shelf at its
    //  foot for Mangrove Cooler's first bottle.
    const [boardX, boardZ] = trailBoardCentre;
    //  The board's own ground, which its pins read too.
    const boardFoot = ground.readHeightAt({ x: boardX, z: boardZ });
    addBox(builder, {
        foot: [boardX, boardFoot + trailBoardFoot, boardZ],
        size: [1.2, 0.9, 0.07],
        turn: 0,
        colour: boardColour,
    });
    addBox(builder, {
        foot: [boardX, boardFoot + trailBoardFoot - 0.04, boardZ + 0.1],
        size: [1.24, 0.04, 0.16],
        turn: 0,
        colour: signColour,
    });
    for (const side of [-0.52, 0.52])
        addPost(builder, {
            foot: [boardX + side, boardFoot, boardZ],
            height: 1.5,
            radius: 0.05,
        });
}

/** Where the pennant's flag stands while a tide waits, west of the posts,
 *  tall enough to read from the core camera. */
export function pennantFoot(ground: GroundSurface): Spot {
    const [x, z] = trailheadZone.centre;
    const at: [number, number] = [x - 1.2, z - 0.2];
    return [at[0], ground.readHeightAt({ x: at[0], z: at[1] }), at[1]];
}

/** The heron's nest on its stump among the mangroves; the crab pot is a
 *  model of its own, which a search moves. */
function addHidingPlaces(builder: Builder, ground: GroundSurface) {
    const [nestX, nestZ] = hidingPlaceSpots["heron-nest"];
    const bed = ground.readHeightAt({ x: nestX, z: nestZ });
    addPost(builder, {
        foot: [nestX, bed - 0.3, nestZ],
        height: 1.35 - bed,
        radius: 0.16,
    });
    addLathe(builder, {
        outline: [
            [0.2, 0],
            [0.42, 0.08],
            [0.4, 0.2],
            [0.26, 0.16],
        ],
        segments: 9,
        at: [nestX, 1.05, nestZ],
        colourAt: (height) =>
            twigShades[Math.floor(height * 20) % twigShades.length],
    });
}
