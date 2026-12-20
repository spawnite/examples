import { defineBlockSet, SurfaceType } from "@spawnite/engine";
import {
    fallowCover,
    forestFloorCover,
    grassCover,
    groveCover,
    meadowCover,
    pathCover,
    stonyCover,
} from "./painters/cover";
import {
    beachSand,
    cliffFace,
    cobblestone,
    dirtPath,
    farmland,
    forestFloor,
    grassLip,
    grassDark,
    grassTop,
} from "./painters/ground";
import { boardwalk, boardwalkLip, boardwalkPosts } from "./painters/furniture";
import {
    caveDeepTop,
    caveFloor,
    caveRockTop,
    caveWall,
    chasmLip,
    chasmWall,
    mineTimber,
} from "./painters/cave";
import {
    mountainRock,
    mountainRockLip,
    mountainRockTop,
} from "./painters/nature";

//  From memory: Stardew Valley and Eastward draw a grass and dirt border
//  as hand-drawn edge tiles, the grass's ragged lip over the dirt, and
//  Unity's rule tiles and Godot's terrain sets pick those tiles by the
//  neighbours. Octopath Traveler, and Unity's and Unreal's 3D terrains,
//  blend painted layers instead, which reads soft against pixels. The
//  reference ranks its dark grass over grass, 3 over 2, as the engine's
//  block page asks, so the dark ground spills the same ragged lip onto
//  grass and paths rather than meeting them on a straight cell edge.
/** The fringe rank of the dark grass a farm has not cleared. */
const darkGrassFringe = 3;

/** The village's ground: painted grass, meadow, cobbles, dirt, farmland
 *  stream beds and their banks, a harbour's sea, sand and stone edge,
 *  a boardwalk over water or sand and a pier's blocked edge, stairs, fallow land a farm clears, stony fallow strewn with pebbles,
 *  a grove's floor a
 *  farm keeps clear between the trees it plants, the forest's floor under
 *  a map's own trees, and the tree as a forest's massing where a map
 *  stands none.
 *  Dark grass ranks 3, grass 2 and the flowered meadow 1, so each spills
 *  onto the ranks under it and all onto paths and cobbles. */
export const village = defineBlockSet("village", {
    blocks: {
        grass: {
            top: grassTop,
            side: cliffFace,
            lip: grassLip,
            fringe: 2,
            cover: grassCover,
            surface: SurfaceType.Grass,
        },
        meadow: {
            top: grassTop,
            side: cliffFace,
            lip: grassLip,
            fringe: 1,
            cover: meadowCover,
            surface: SurfaceType.Grass,
        },
        cobblestone: {
            top: cobblestone,
            side: cliffFace,
            surface: SurfaceType.Rock,
        },
        dirt: {
            top: dirtPath,
            side: cliffFace,
            cover: pathCover,
            surface: SurfaceType.Dirt,
        },
        //  Ploughed rows with their crop painted in, and nothing standing
        //  on them, as the reference's farm field is.
        farmland: { top: farmland, side: cliffFace, surface: SurfaceType.Dirt },
        //  A stream's bank: the grass and its reeds, with a wall no one
        //  walks through, since water is never solid. A map lines its
        //  stream with it, leaving the cells under each bridge, so a
        //  character and the navmesh cross only there.
        bank: {
            top: grassTop,
            side: cliffFace,
            lip: grassLip,
            fringe: 2,
            cover: grassCover,
            surface: SurfaceType.Grass,
            blocked: true,
        },
        riverbed: {
            top: "#6b6250",
            side: "#5a5048",
            water: { flowSpeed: 2.4 },
            surface: SurfaceType.Sand,
        },
        //  A harbour's still sea over its sandy bed, its surface where a
        //  water block's stands, and the beach above it.
        seabed: {
            top: "#8a7b5c",
            side: "#6f6248",
            water: true,
            surface: SurfaceType.Sand,
        },
        sand: {
            top: beachSand,
            side: "#a8956a",
            surface: SurfaceType.Sand,
        },
        //  A beach's edge at the sea: the sand under a wall no one walks
        //  through, since water is never solid, as the bank lines a
        //  stream. A map lines its sea's dry cells with it, or with the
        //  seawall where the edge is paved.
        shore: {
            top: beachSand,
            side: "#a8956a",
            surface: SurfaceType.Sand,
            blocked: true,
        },
        //  A quay's or a promenade's stone edge over the sea: cobbles with
        //  a wall no one walks through, as the bank lines a stream.
        seawall: {
            top: cobblestone,
            side: cliffFace,
            surface: SurfaceType.Rock,
            blocked: true,
        },
        //  Boards over posts a character walks: a pier, a jetty, or a
        //  boardwalk over sand. Its faces show a fascia board over the
        //  posts, down to the water or the ground.
        boardwalk: {
            top: boardwalk,
            side: boardwalkPosts,
            lip: boardwalkLip,
            surface: SurfaceType.Wood,
        },
        //  A pier's outer boards, under a wall no one walks through, so a
        //  character keeps to the deck and a mooring post stands clear.
        boardwalkEdge: {
            top: boardwalk,
            side: boardwalkPosts,
            lip: boardwalkLip,
            surface: SurfaceType.Wood,
            blocked: true,
        },
        //  A mountain's bare rock, bedded in strata on its faces with moss
        //  on its tops and its lips, as a mine's faces and a quarry's cut
        //  steps stand, under a wall no one walks through, so a map closes
        //  its sides with it. The engine's ground library and Minecraft walk
        //  on their stone; here the walked rocky ground is `stony`, and a
        //  ledge's top is `dirt` behind a `stone` lip.
        stone: {
            top: mountainRockTop,
            side: mountainRock,
            lip: mountainRockLip,
            surface: SurfaceType.Rock,
            blocked: true,
        },
        stairs: {
            top: "#9a9384",
            side: "#5a5650",
            riser: "#4a463f",
            stairs: true,
            surface: SurfaceType.Rock,
        },
        //  Land a farm has not cleared: dark grass, unflowered, under its
        //  weeds, rocks and stumps.
        fallow: {
            top: grassDark,
            side: cliffFace,
            lip: grassLip,
            fringe: darkGrassFringe,
            cover: fallowCover,
            surface: SurfaceType.Grass,
        },
        //  Fallow land strewn with stones, which a farm clears of its rocks.
        stony: {
            top: grassDark,
            side: cliffFace,
            lip: grassLip,
            fringe: darkGrassFringe,
            cover: stonyCover,
            surface: SurfaceType.Grass,
        },
        //  Earth and leaf litter under the forest's own cover, so the
        //  ground the cover parts round a trunk reads as earth.
        forestFloor: {
            top: forestFloor,
            side: cliffFace,
            lip: grassLip,
            cover: forestFloorCover,
            surface: SurfaceType.Dirt,
        },
        //  A grove a farm keeps clear between the trees it plants.
        grove: {
            top: grassDark,
            side: cliffFace,
            lip: grassLip,
            fringe: darkGrassFringe,
            cover: groveCover,
            surface: SurfaceType.Grass,
        },
        tree: { top: "#2f5a2c", side: "#5a4632", surface: SurfaceType.Foliage },
        //  A cave's ground, for an interior map: bare earth with no cover,
        //  its faces the cave's rock where it drops to water or a chasm.
        caveFloor: {
            top: caveFloor,
            side: caveWall,
            surface: SurfaceType.Dirt,
        },
        //  The same floor under a wall no one walks through, as the `bank`
        //  lines a stream: a map lines a cave's stream with it, leaving
        //  the cells under its bridge open.
        caveEdge: {
            top: caveFloor,
            side: caveWall,
            surface: SurfaceType.Dirt,
            blocked: true,
        },
        //  A cave's floor along a chasm's edge: the same earth, its faces a
        //  course of lit capstones over columns of rock that the chasm's
        //  shade fades into black, so a pit reads as a pit. A map lays it
        //  round a chasm, on each height.
        caveRim: {
            top: caveFloor,
            side: chasmWall,
            lip: chasmLip,
            surface: SurfaceType.Dirt,
        },
        //  A cave's rock round its floor: bare violet stone, no moss or
        //  grass on its top, under a wall no one walks through.
        caveRock: {
            top: caveRockTop,
            side: caveWall,
            surface: SurfaceType.Rock,
            blocked: true,
        },
        //  A mine's timber stair, plank treads over plank risers, between
        //  a cave's floors, as Stardew Valley's and Forager's mines climb.
        caveStairs: {
            top: mineTimber,
            side: mineTimber,
            riser: mineTimber,
            stairs: true,
            surface: SurfaceType.Wood,
        },
        //  The rock deep past a cave's walls, its top the same rough stone
        //  in its darkest tones: a map lays it a cell or two past the
        //  `caveRock` round its floor, so the rock falls off toward the
        //  black past the room.
        caveDeep: {
            top: caveDeepTop,
            side: caveWall,
            surface: SurfaceType.Rock,
            blocked: true,
        },
        //  An underground stream over a dark stony bed, flowing slowly.
        caveStream: {
            top: "#2a2634",
            side: caveWall,
            water: { flowSpeed: 1.2 },
            surface: SurfaceType.Sand,
        },
        //  A chasm's black floor under a wall no one walks through, set
        //  deep under the floor round it, so the cave's rock faces drop
        //  into the dark. Its wall stands the set's 4 m over its top, so
        //  a chasm deeper than 3 m under the floor leaves its rim open.
        chasm: {
            top: "#050408",
            side: caveWall,
            surface: SurfaceType.Rock,
            blocked: true,
        },
    },
});
