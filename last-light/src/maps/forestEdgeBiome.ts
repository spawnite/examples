import {
    BiomeDraw,
    type BiomeOptions,
    BiomeNoise,
    type CanopyCrown,
    createBiome,
} from "../forest/biome";
import models from "../models.json";

//  The forest edge's biome inputs: what makes this map's forest its own,
//  beside `forest-edge.json`, which cannot hold them yet. The map's seed
//  shapes its hills; this one shapes its forest.

/** The spawn view's turn, 20 degrees left of the map's +z, which the
 *  clearing, the cut and the track are laid out in. */
const spawnTurnRadians = (20 * Math.PI) / 180;

export const forestEdgeBiome: BiomeOptions = {
    //  The woodsman's spot at the map's middle, the player first looking
    //  20 degrees left of the map's +z, down the slope to the lake.
    spawn: { anchor: [0, 0], yawRadians: spawnTurnRadians },
    //  The bowl's colonnade: tall old trunks on the slope below the spawn,
    //  so the spawn frame stands about a dozen bare trunks across it as
    //  pick-b draws them. Their feet lie 8 to 20 m under the spawn camera's
    //  eye, so their crowns, from half their height, sit at the frame's top
    //  and the lake shows between the trunks. Off the track and outside the
    //  clearing, each 8 m or more from the stand's own trunks.
    handStand: [
        { right: -10, ahead: 18, height: 27, pick: 0.11 },
        { right: -5, ahead: 19, height: 25, pick: 0.45 },
        { right: 9, ahead: 17, height: 28, pick: 0.78 },
    ],
    //  Picked from 31 seeds on tree round nine's stand: the valley's far
    //  third holds about 29 spires from the spawn camera, as reference-2's
    //  does, and the near valley 8.
    seed: 21,
    //  The groves' offset picked from eight: it opens a seventh of the
    //  spawn view's valley and a sixth of the map.
    noise: {
        [BiomeNoise.Groves]: [2900, 2900],
        [BiomeNoise.Glades]: [-170, 260],
        [BiomeNoise.Edges]: [40, 90],
        [BiomeNoise.Knobs]: [-530, 70],
        [BiomeNoise.Ages]: [77, -911],
        [BiomeNoise.ClearingEdge]: [0, 0],
        [BiomeNoise.CutEdge]: [61, -13],
        [BiomeNoise.ClosedEdge]: [-410, 230],
        [BiomeNoise.Margin]: [11, -7],
        [BiomeNoise.TrackEdge]: [0, 0],
        [BiomeNoise.Drip]: [-3, 5],
        [BiomeNoise.TallMeadow]: [900, -300],
        [BiomeNoise.GroundPatches]: [-640, 380],
        [BiomeNoise.Colonies]: [1310, -470],
        [BiomeNoise.ColonyEdges]: [-220, 1740],
        [BiomeNoise.Landmarks]: [470, -1290],
        [BiomeNoise.Understory]: [-820, 610],
        [BiomeNoise.UnderstoryEdges]: [1530, 240],
    },
    draws: {
        [BiomeDraw.Stand]: 7001,
        [BiomeDraw.DeadWood]: 8101,
        [BiomeDraw.Granite]: 9101,
        [BiomeDraw.Landmarks]: 9301,
        [BiomeDraw.Regeneration]: 9401,
        [BiomeDraw.Understory]: 9501,
    },
    //  The hero clearing round the woodsman's spot, its axes the spawn
    //  view's, turned 20 degrees; the glade behind the hero pine, one
    //  tree thinned so the sky and the far spires show past it; and the
    //  openings a walk into the stand crosses, map points: a clearing on
    //  the way down from the cut, two sun pools a crown or two across
    //  where a tree fell, and a clearing on walk three's way east.
    clearing: {
        anchor: [2.1368, 2.9469],
        yawRadians: spawnTurnRadians,
        across: 15,
        along: 13.5,
        ragged: 2,
        glades: [
            {
                anchor: [14.851, 16.519],
                yawRadians: spawnTurnRadians,
                across: 2,
                along: 2,
            },
            { anchor: [-50, 73], yawRadians: 0.6, across: 9, along: 12 },
            { anchor: [-44, 112], yawRadians: 0, across: 6, along: 7 },
            { anchor: [2, 117], yawRadians: 1.1, across: 6.5, along: 6 },
            { anchor: [42, 124], yawRadians: 0.3, across: 8, along: 10 },
        ],
    },
    //  The land below the clearing he felled, toward the lake.
    cut: {
        anchor: [0, 0],
        yawRadians: spawnTurnRadians,
        left: -14,
        right: 50,
        reach: 55,
        bare: 30,
        regrowth: 0.75,
        ragged: 6,
        //  Six spruces he left standing as seed trees, as a seed-tree cut
        //  leaves its best, each old growth, their bases below the lip from
        //  the spawn camera: four in the cut's far half, whose spires cross
        //  the valley and the lake's left shore below the woodsman, and two
        //  nearer, 30 and 33 m ahead, whose crowns leave the frame's top
        //  edge, so the view is seen through old spruces as reference-2's
        //  is. Nearer, such crowns hid the valley's floor behind him.
        seedTrees: [
            [-6, 31, 1.25],
            [2, 39, 1.2],
            //  More than 5 m clear of the woodcutter's lot at about (3.5,
            //  31), so the lot reads as a cut in the stand.
            [9, 39, 1.2],
            [-13, 42, 1.3],
            [-2.5, 30, 1.3],
            [-11, 33, 1.25],
        ],
    },
    closedViews: [
        //  The valley behind his shoulder, past the cut to the lake: the
        //  openness field opened meadows there, 140 to 270 m out at bearings
        //  of 4 to 24 degrees, which read as a tan meadow with brown
        //  blotches where reference-2 has unbroken spruce to the water.
        {
            anchor: [0, 0],
            yawRadians: spawnTurnRadians,
            left: -30,
            right: 45,
            from: 60,
            to: 420,
            ragged: 8,
        },
        //  The Deep's far slope, right of the valley, which the spawn and
        //  the far-stand view look across: past 160 m the openness field
        //  left meadow between the far trees, an orchard from the spawn.
        //  Closed, it reads as one stand, as set E's lock asks.
        {
            anchor: [0, 0],
            yawRadians: spawnTurnRadians,
            left: 40,
            right: 95,
            from: 160,
            to: 620,
            ragged: 15,
            //  Its crowns close, so no lit floor shows between its trees
            //  from the spawn and the far-stand view. The valley's
            //  view keeps the stand's spacing, so the lake shows past it.
            isCanopyClosed: true,
        },
        //  The far bank of the lake's bend, the spawn frame's right third
        //  above the water, from 210 m, past the island and the water in
        //  front of it, so closing its crowns hides no lake. Closed, it
        //  reads as a wood to the water's edge, as pick-b's far banks do,
        //  rather than sparse pines on lit sand.
        {
            anchor: [0, 0],
            yawRadians: spawnTurnRadians,
            left: 5,
            right: 40,
            from: 210,
            to: 420,
            ragged: 6,
            isCanopyClosed: true,
        },
    ],
    //  From the hills behind the clearing past his boots and down the slope
    //  toward the lake. Behind him it bends to his left, so from the spawn
    //  camera it enters the frame's bottom left of his boots and runs to
    //  them, as reference-2's does, rather than hiding under his legs.
    track: {
        anchor: [0, 0],
        yawRadians: spawnTurnRadians,
        points: [
            [-30, -150],
            [-22, -100],
            [-10, -55],
            [-1, -24],
            [-2.5, -10],
            [-1.8, -4],
            [-0.9, -1.6],
            [-0.25, -0.5],
            [1.2, 3],
            [2.6, 9],
            [3.5, 17],
            [2, 30],
            [-1, 46],
            [1, 62],
            [6, 80],
        ],
    },
    //  The Great Fire's light holds 200 m round the map's middle (world
    //  draft 3); the ramp is 4 m, the light mask boundary's own sample's.
    //  Not drawn until the world, the map and the spawn are settled: the
    //  forest is judged against reference-2, which has no dark.
    line: { centre: [0, 0], radius: 200, rampWidth: 4, drawn: false },
    crowns: {
        //  Pinned at the share the stand was laid out with: tree round
        //  ten's broader valley spruces read about 0.21 from their bounds,
        //  which thinned the valley from 926 trees to 763; at 0.155 the far
        //  third keeps its count. The canopy reads the same share, about a
        //  quarter under the broad crowns.
        young: 0.155,
        //  Pinned the same way: tree round eleven's denser old growth reads
        //  0.174 from its bounds, which would space the old trees wider.
        old: 0.1555,
    },
};

/** The forest edge's rules over its inputs. */
export const forestEdge = createBiome(forestEdgeBiome);

/** The clearing's trees set by hand, metres right of the spot and ahead of
 *  it in the spawn view, with their models and scales: the hero pine on
 *  the frame's left edge, the framing spruce behind it, tree round seven's
 *  broad valley spruce on the right edge, and two of tree round twelve's
 *  lifted-crown old spruces on the lip behind the grove boulder, one whose
 *  bare trunk shows between the hero pine and the boulder. The dressing
 *  places them; the canopy reads their crowns. */
export const handTrees = {
    hero: { model: "hero-pine", right: -5, ahead: 6, scale: 0.85 },
    left: {
        model: "spruce-framing-left-v2",
        right: -13.5,
        ahead: 11,
        scale: 0.95,
    },
    right: {
        model: "spruce-framing-right-v2",
        right: 9.2,
        ahead: 10,
        scale: 0.75,
    },
    liftedNear: { model: "spruce-old-d-v2", right: -7, ahead: 14, scale: 0.85 },
    liftedFar: { model: "spruce-old-d-v2", right: -11, ahead: 13, scale: 0.9 },
} as const;

/** The hand trees' crowns: each model's capsule radius at its scale. */
export const handCrowns: CanopyCrown[] = Object.values(handTrees).map(
    ({ model, right, ahead, scale }) => {
        const [x, z] = forestEdge.fromView(right, ahead);
        return { x, z, radius: models[model].capsule.radius * scale };
    },
);
