import { MathUtils } from "three";
import type { ModelCollider } from "@spawnite/engine";
import { hashNumbers, measureLength } from "@spawnite/engine/core";
import {
    oldGrowthFrom,
    oldGrowthWiden,
    type StandTree,
    WalkFeature,
} from "./biome";
import { forestEdge } from "../maps/forestEdgeBiome";
import models from "../models.json";
import { Burn, readBandBurn } from "../deep/burn";
import { isInsideLine, readBand } from "../gathering/bands";
import { NodeKind } from "../gathering/kinds";
import {
    designMapValley,
    designValley,
    gameValley,
    type Valley,
    valleySpawn,
} from "../lantern/valley";
import {
    livingBirchModel,
    livingBirchTrunk,
} from "../content/living-birch-shape";

//  Which model each of the stand's trees stands as, and how wide and how
//  deep it sits: the forest's dressing draws the stand's trees by it, and
//  the gathering its marked trees, so felling one turns no old giant into
//  a younger tree.

/** The old-growth spruces, 26, 23 and 29 m: crowns from 5 to 7.5 m over
 *  short grey dead stubs, each card a spruce spray at its real size. */
export const oldGrowth = [
    "spruce-old-a-v2",
    "spruce-old-b-v2",
    "spruce-old-c-v2",
] as const;
const oldGrowthHeights = [26, 23, 29];
/** Tree round twelve's lifted-crown old spruce (the map inputs'
 *  `handTrees`), 29 m, a bare dark trunk under a raised crown, as
 *  reference-2's left grove shows tall dark trunks. */
export const liftedCrown = "spruce-old-d-v2";
/** The stand's spruces below the old growth: two mature spruces, 24 m
 *  each, crowned from 2.5 m, dense enough to stand in cohorts. */
const youngStand = [
    { name: "spruce-valley-a-v2", height: 24 },
    { name: "spruce-valley-b-v2", height: 24 },
] as const;
/** A living kind a stand tree stands as. */
type StandKind =
    | typeof liftedCrown
    | typeof livingBirchModel
    | (typeof oldGrowth)[number]
    | (typeof youngStand)[number]["name"];
/** Every living kind a stand tree stands as: the full-grown trees, each
 *  of which a player fells. The planting's small growth, which a swing
 *  refuses, is `smallGrowth` in `forestPlanting.ts`. */
export const fullGrownTrees: readonly StandKind[] = [
    liftedCrown,
    ...oldGrowth,
    ...youngStand.map(({ name }) => name),
    livingBirchModel,
];
/** The leafed birch's height at scale 1, its file's top. */
const birchHeight = models[livingBirchModel].bounds.max[1];
/** A birch stands lower than the spruce whose place it takes, as a
 *  silver birch tops out under a spruce of its age: at `share.min` to
 *  `share.max` of the stand tree's height by its own draw, so a grove of
 *  one file reads as several trees and not as a row of one. A stand tree
 *  over `tallestStand` metres counts as one that tall, so the tallest
 *  birch stands about 22 m, a silver birch's height, under the 30 m
 *  spruces round it. */
export const birchHeights = {
    share: { min: 0.7, max: 0.92 },
    tallestStand: 24,
};
/** The first grove a player meets, grown from the tree nearest a point
 *  40 m ahead of the valley's spawn, on the way out from the Pine, its
 *  first tree within `radius` metres of it, so the first frame's walk
 *  passes birches beside the spruces. */
export const spawnBirchGrove = {
    x: valleySpawn.position[0] + Math.sin(valleySpawn.facing) * -40,
    z: valleySpawn.position[2] + Math.cos(valleySpawn.facing) * -40,
    radius: 22,
};
/** The Woods' birch groves: a silver birch is a pioneer, so it stands in
 *  groups where the light reaches, at a meadow's margin, round a glade,
 *  along a road out of the plaza, at the plaza's edge and at the line,
 *  rather than mixed one by one through the spruce. At most one grove
 *  stands in each `step` metre cell round the Pine, its middle anywhere
 *  in the cell's middle `spread`, on the glade the cell holds, or beside
 *  its road. It takes `trees.min` to `trees.max` full-grown trees, by its
 *  own draw, as `listBirchGroves` grows it, and stands nowhere that holds
 *  fewer. Each tree stands where the stand put it, so the stand keeps its
 *  density: only its kind changes. None stand past the line, and no
 *  old-growth spruce changes: it stands over the grove. */
export const birchGroves = {
    step: 60,
    spread: 0.6,
    trees: { min: 5, max: 12 },
    /** Metres round its middle a grove's first tree stands at most, and
     *  round that first tree its others. */
    reach: 24,
    /** Metres a grove's tree stands from another of its own at most, and
     *  from every other grove's trees at least. */
    link: 14,
    /** Metres a stand tree stands at least for a grove to take it: the
     *  smallest birch, 70% of it, then stands over 10 m, where its near
     *  and far trunks match to the height a body hides behind. */
    tallerThan: 15,
    /** Metres two groves' middles stand apart at least. */
    apart: 70,
    /** A meadow's margin: the ground at the middle closed below `grove`,
     *  and opened past `meadow` somewhere on a ring `rings` metres round
     *  it. */
    margin: { grove: 0.3, meadow: 0.4, rings: [20, 35] },
    /** Metres from a road's axis a cell's own point lies for the cell to
     *  hold the road, and metres off the axis its grove's middle stands,
     *  on the side its draw picks. */
    road: 30,
    roadSide: 14,
    /** Metres past the plaza's edge, and inside the line, a middle counts
     *  as beside each. */
    plaza: 45,
    line: 60,
    /** The share of edge cells that hold a grove: `near` within
     *  `nearWithin` metres of the Pine, so every first walk from the
     *  spawn and down each road passes one, and `far` beyond. */
    share: { near: 0.9, far: 0.35, nearWithin: 250 },
};

/** The draw key of the groves' lattice. */
const groveKey = 7411;

/** The point `aside` metres off the road nearest `x`, `z` that runs
 *  within `birchGroves.road` metres of it, level with it along the road;
 *  none where no road runs that near. */
function readRoadSide(x: number, z: number, aside: number) {
    const { pine, roadBearings } = designMapValley;
    for (const bearing of roadBearings) {
        const cosine = Math.cos(bearing);
        const sine = Math.sin(bearing);
        const along = cosine * (x - pine.x) + sine * (z - pine.z);
        const across = -sine * (x - pine.x) + cosine * (z - pine.z);
        if (along > 0 && Math.abs(across) < birchGroves.road)
            return {
                x: pine.x + cosine * along - sine * aside,
                z: pine.z + sine * along + cosine * aside,
            };
    }
    return undefined;
}

/** Whether the point at `x`, `z` is a meadow's margin, the plaza's edge
 *  or the line's, as `birchGroves` says. */
function isGroveEdge(x: number, z: number) {
    const { margin, plaza, line } = birchGroves;
    const { pine, plazaRadius } = designMapValley;
    const fromPine = measureLength(x - pine.x, z - pine.z);
    const lineRadius = designValley.lineRadius * designMapValley.scale;
    if (fromPine < plazaRadius + plaza || fromPine > lineRadius - line)
        return true;
    if (forestEdge.readOpen(x, z) >= margin.grove) return false;
    for (const ring of margin.rings)
        for (let side = 0; side < 12; side++) {
            const angle = (side / 12) * Math.PI * 2;
            if (
                forestEdge.readOpen(
                    x + Math.cos(angle) * ring,
                    z + Math.sin(angle) * ring,
                ) > margin.meadow
            )
                return true;
        }
    return false;
}

/** The middles of the Woods' birch groves, the spawn's first, then one an
 *  edge cell by its draw, as `birchGroves` says: on the cell's glade,
 *  beside the road it holds, or at its own point where that is an
 *  edge. */
function listGroveMiddles() {
    const { step, spread, share, apart, roadSide } = birchGroves;
    const { pine, plazaRadius } = designMapValley;
    const lineRadius = designValley.lineRadius * designMapValley.scale;
    const glades = forestEdge
        .listWalkFeatures()
        .filter(({ kind }) => kind === WalkFeature.Glade);
    const middles: { x: number; z: number; trees: number; reach: number }[] = [
        {
            x: spawnBirchGrove.x,
            z: spawnBirchGrove.z,
            trees: birchGroves.trees.max,
            reach: spawnBirchGrove.radius,
        },
    ];
    const cells = Math.ceil(lineRadius / step);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const draw = (index: number) =>
                hashNumbers(column, row, groveKey + index);
            const left = pine.x + column * step;
            const top = pine.z + row * step;
            const glade = glades.find(
                ({ x, z }) =>
                    x >= left && x < left + step && z >= top && z < top + step,
            );
            const own = {
                x: left + (0.5 + spread * (draw(0) - 0.5)) * step,
                z: top + (0.5 + spread * (draw(1) - 0.5)) * step,
            };
            const road = readRoadSide(
                own.x,
                own.z,
                draw(4) < 0.5 ? -roadSide : roadSide,
            );
            const middle =
                glade ?? road ?? (isGroveEdge(own.x, own.z) ? own : undefined);
            if (!middle) continue;
            const fromPine = measureLength(
                middle.x - pine.x,
                middle.z - pine.z,
            );
            if (fromPine < plazaRadius || fromPine > lineRadius) continue;
            const near = fromPine < share.nearWithin;
            if (draw(2) >= (near ? share.near : share.far)) continue;
            if (
                middles.some(
                    (other) =>
                        measureLength(other.x - middle.x, other.z - middle.z) <
                        apart,
                )
            )
                continue;
            const { min, max } = birchGroves.trees;
            middles.push({
                x: middle.x,
                z: middle.z,
                trees: min + Math.floor(draw(3) * (max - min + 1)),
                reach: birchGroves.reach + (glade?.radius ?? 0),
            });
        }
    return middles;
}

/** The stand trees a birch grove may take: full-grown inside the line,
 *  `birchGroves.tallerThan` metres or more, and not old growth. */
const isBirchGroveTree = (tree: StandTree) =>
    tree.age < oldGrowthFrom &&
    tree.height >= birchGroves.tallerThan &&
    isInsideLine(tree.x, tree.z, designMapValley);

/** The Woods' birch groves among `stand` on `valley`, as `birchGroves`
 *  says: each grows from the tree nearest its middle, taking the untaken
 *  tree nearest that first one that stands within `link` metres of the
 *  grove, and keeps clear of every other grove by `link`, so each reads
 *  as one group. Only the design's valley holds groves: the forest edge's
 *  old slice keeps its spruce. */
export function listBirchGroves(
    stand: readonly StandTree[],
    valley: Valley,
): StandTree[][] {
    if (valley !== designMapValley) return [];
    const { step: bucket, link, reach, trees } = birchGroves;
    const cells = new Map<string, StandTree[]>();
    const cellKey = (column: number, row: number) => `${column},${row}`;
    const listNear = (x: number, z: number, within: number) => {
        const near: StandTree[] = [];
        const out = Math.ceil(within / bucket);
        const column = Math.floor(x / bucket);
        const row = Math.floor(z / bucket);
        for (let dx = -out; dx <= out; dx++)
            for (let dz = -out; dz <= out; dz++)
                for (const tree of cells.get(cellKey(column + dx, row + dz)) ??
                    [])
                    if (measureLength(tree.x - x, tree.z - z) < within)
                        near.push(tree);
        return near;
    };
    for (const tree of stand) {
        if (!isBirchGroveTree(tree)) continue;
        const key = cellKey(
            Math.floor(tree.x / bucket),
            Math.floor(tree.z / bucket),
        );
        cells.set(key, [...(cells.get(key) ?? []), tree]);
    }
    const taken = new Set<StandTree>();
    /** Whether `tree` is free for a grove: untaken, and clear of every
     *  other grove's trees by `link`. */
    const isFree = (tree: StandTree) =>
        !taken.has(tree) &&
        listNear(tree.x, tree.z, link).every((other) => !taken.has(other));
    const groves: StandTree[][] = [];
    for (const middle of listGroveMiddles()) {
        const own = new Set<StandTree>();
        const byMiddle = (tree: StandTree) =>
            measureLength(tree.x - middle.x, tree.z - middle.z);
        const first = listNear(middle.x, middle.z, middle.reach)
            .filter(isFree)
            .sort((one, other) => byMiddle(one) - byMiddle(other))[0];
        if (!first) continue;
        const bySeed = (tree: StandTree) =>
            measureLength(tree.x - first.x, tree.z - first.z);
        const grove = [first];
        own.add(first);
        const around = listNear(first.x, first.z, reach).sort(
            (one, other) => bySeed(one) - bySeed(other),
        );
        while (grove.length < middle.trees) {
            const next = around.find(
                (tree) =>
                    !own.has(tree) &&
                    isFree(tree) &&
                    grove.some(
                        (member) =>
                            measureLength(
                                tree.x - member.x,
                                tree.z - member.z,
                            ) < link,
                    ),
            );
            if (!next) break;
            grove.push(next);
            own.add(next);
        }
        if (grove.length < trees.min) continue;
        grove.forEach((tree) => taken.add(tree));
        groves.push(grove);
    }
    return groves;
}

/** `stand` with each tree of a birch grove on `valley` marked, as
 *  `listBirchGroves` grows them: the gathering's sites and the planting's
 *  canopy both mark the same dry stand inside the map, so the room and
 *  every page stand the same birches and shade by them. */
export function markBirchGroves<Tree extends StandTree>(
    stand: readonly Tree[],
    valley: Valley,
): Tree[] {
    const birches = new Set<StandTree>(listBirchGroves(stand, valley).flat());
    return stand.map((tree) =>
        birches.has(tree) ? { ...tree, isBirch: true } : tree,
    );
}

/** Metres from a stand tree's foot to the top it draws at: a grove's
 *  birch at its own height, every other tree at the stand's. The canopy
 *  and the lake's reflection read it. */
export const readDrawnHeight = (tree: StandTree) =>
    tree.isBirch ? readStandModel(tree).scale[1] * birchHeight : tree.height;

/** The birch's crown radius at scale 1: the mean of its file's four half
 *  widths. */
const birchCrownRadius = (() => {
    const { min, max } = models[livingBirchModel].bounds;
    return (max[0] - min[0] + max[2] - min[2]) / 4;
})();

/** Metres a grove's birch's crown reaches from its axis as it draws, its
 *  file's crown at the copy's width, which the canopy reads in place of
 *  the stand's spruce crown. */
export const readBirchCrownRadius = (tree: StandTree) =>
    birchCrownRadius * readStandModel(tree).scale[0];

/** The kinds no fire reaches: the birch stands only inside the line. */
const unburntKinds: readonly string[] = [livingBirchModel];
/** Whether no fire reaches the kind `name`, so it has no burnt models. */
export const isUnburntKind = (name: string) => unburntKinds.includes(name);

/** Whether the stand model `name`, living or as the fire left it, is a
 *  full-grown tree's. */
export const isFullGrownTree = (name: string) =>
    (fullGrownTrees as readonly string[]).includes(readLivingKind(name));

/** How the fire left a tree of the Deep: living, its crown scorched rust
 *  with every needle dead on the tree, thinned to a few masses of brown
 *  needles over bare limbs, or a snag, a bare black trunk with broken limbs
 *  and a tuft or two, some with broken tops. A thinned tree and a snag are
 *  each their kind's own trunk, built by the trees' script
 *  (`scripts/trees/painted_spruce_variants.py`'s `THIN` and `SNAG`) and
 *  charred whole; a scorched tree is its kind's own file in
 *  `readScorchedSpruce`'s paint. */
export enum TreeBurn {
    Living = "living",
    Scorch = "scorch",
    Thin = "thin",
    Snag = "snag",
}

/** The share of each burn's trees that stand as snags, the share thinned
 *  and the share scorched: band 2's crown fire left half its stand bare and
 *  half thinned, and the fire's heart a stand of snags with a few thinned
 *  crowns, as the burnt stands of 7 Days to Die's Burnt Forest and Ghost of
 *  Tsushima's Kin stand bare trunks among a few ragged crowns. Band 1's
 *  read by depth in `scorchedBelt`. */
const burnShares: Readonly<
    Record<Burn, { snag: number; thin: number; scorch: number }>
> = {
    [Burn.None]: { snag: 0, thin: 0, scorch: 0 },
    [Burn.Foot]: { snag: 0, thin: 0.2, scorch: 0.4 },
    [Burn.Whole]: { snag: 0.5, thin: 0.5, scorch: 0 },
    [Burn.Heart]: { snag: 0.93, thin: 0.07, scorch: 0 },
};

/** Band 1, the scorched belt, by design metres past the line: a fire's
 *  edge reads from afar by its dead crowns before any bare pole. A fifth
 *  of its trees stand thinned throughout. From the line the scorched
 *  crowns rise from `scorch[0]` of the stand to `scorch[1]` at `deepest`
 *  metres, strongest nearest the Deep, and from `snagsFrom` metres a fifth
 *  stand as snags, so the first look into the Deep meets dead crowns and
 *  bare poles on its skyline, and only the wood's side of the line stays
 *  green. */
const scorchedBelt = {
    scorch: [0.4, 0.6] as const,
    deepest: 60,
    snagsFrom: 30,
    snag: 0.2,
};

/** How the fire left `tree`, by its band's burn, its depth past the line
 *  in band 1, and its own pick. */
export function readTreeBurn(tree: Pick<StandTree, "x" | "z" | "pick">) {
    const burn = readBandBurn(readBand(tree.x, tree.z));
    const { thin } = burnShares[burn];
    let { snag, scorch } = burnShares[burn];
    if (burn === Burn.Foot) {
        const depth =
            (measureLength(
                tree.x - gameValley.pine.x,
                tree.z - gameValley.pine.z,
            ) -
                designValley.lineRadius * gameValley.scale) /
            gameValley.scale;
        const [near, deep] = scorchedBelt.scorch;
        scorch = MathUtils.lerp(
            near,
            deep,
            MathUtils.clamp(depth / scorchedBelt.deepest, 0, 1),
        );
        if (depth >= scorchedBelt.snagsFrom) snag = scorchedBelt.snag;
    }
    const draw = (tree.pick * 61) % 1;
    if (draw < snag) return TreeBurn.Snag;
    if (draw < snag + thin) return TreeBurn.Thin;
    return draw < snag + thin + scorch ? TreeBurn.Scorch : TreeBurn.Living;
}

/** The model of the living kind `name` as `burn` left it: a kind no
 *  fire reaches stays living. */
export const readBurntModel = (name: string, burn: TreeBurn) =>
    burn === TreeBurn.Living || isUnburntKind(name) ? name : `${name}-${burn}`;

/** The file a stand model draws: a scorched tree is its living kind's own
 *  file in the scorched paint, and every other model its own. */
export const readStandFile = (name: string) =>
    name.endsWith(`-${TreeBurn.Scorch}`) ? readLivingKind(name) : name;

/** The living kind a model was built from: itself, or a burnt model's. */
export const readLivingKind = (name: string) =>
    name.replace(/-(scorch|thin|snag)$/, "");

/** The Deep's premium trunks, each a family's model over one authored
 *  thick trunk (`models/premium_trunk_kit.py`): Blackwood glossy black
 *  with embers round its foot, Heartwood pale with red veins. */
export enum PremiumTrunk {
    Blackwood = "blackwood-trunk",
    Heartwood = "heartwood-trunk",
}

/** An upright cylinder round a trunk, as a model's solid. */
export interface TrunkCylinder {
    shape: { type: "cylinder"; radius: number; height: number };
    offset: [number, number, number];
}

/** Metres from a premium trunk's axis to its bark at a person's height,
 *  at scale 1: its fissures' rims and flutes included, as the bake's trunk
 *  read measured the authored bole, 1.001 m.
 *  ponytail: the bake reads a trunk only where its buttresses stay inside a
 *  quarter of its width, so it hulls these; a bake setting that fits a
 *  model's trunk lifts the copy. */
const premiumBole = 1;

/** Each premium trunk's solid at scale 1: an upright cylinder round its
 *  bole on its axis, from its foot to its snapped top. */
export const premiumTrunkColliders = Object.fromEntries(
    Object.values(PremiumTrunk).map((name) => {
        const height = models[name].bounds.max[1];
        return [
            name,
            {
                shape: { type: "cylinder", radius: premiumBole, height },
                offset: [0, height / 2, 0],
            } satisfies TrunkCylinder & ModelCollider,
        ];
    }),
) as Readonly<Record<PremiumTrunk, TrunkCylinder>>;

/** The premium trunk each Deep trunk node stands as, by its kind. */
const nodeTrunks: Readonly<Partial<Record<NodeKind, PremiumTrunk>>> = {
    [NodeKind.Blackwood]: PremiumTrunk.Blackwood,
    [NodeKind.Heartwood]: PremiumTrunk.Heartwood,
};

/** Every model a stand tree stands as: each kind living, scorched,
 *  thinned and as a snag, a kind no fire reaches living alone. */
export const standModels: string[] = [
    ...new Set(
        fullGrownTrees.flatMap((name) =>
            Object.values(TreeBurn).map((burn) => readBurntModel(name, burn)),
        ),
    ),
];

/** A stand model's trunk cylinder: the manifest's, or a premium trunk's
 *  or the birch's own. */
function readCylinder(name: string): TrunkCylinder {
    if (name === livingBirchModel) return livingBirchTrunk;
    return name in premiumTrunkColliders
        ? premiumTrunkColliders[name as PremiumTrunk]
        : ((models[name as keyof typeof models] as { collider?: unknown })
              .collider as TrunkCylinder);
}

/** Each stand kind's trunk collider at scale 1, the manifest's cylinder:
 *  its radius and its axis's offset across the ground, which the engine
 *  stands each copy's solid by and a marked tree's blaze is cut in. A
 *  burnt model keeps its kind's, as it keeps its kind's trunk. */
const trunkColliders = Object.fromEntries(
    [...fullGrownTrees, ...Object.values(PremiumTrunk)].map((name) => {
        const { shape, offset } = readCylinder(name);
        return [name, { radius: shape.radius, x: offset[0], z: offset[2] }];
    }),
);

/** Each stand spruce's drawn foot at scale 1, in metres from its axis: the
 *  rebaked hull's points at the ground, flare and root lobes included, so
 *  the roots' dressing and the litter stand outside the trunk the page
 *  draws.
 *  ponytail: copied from the rebaked hulls; the bake writing each tree's
 *  foot radius into the manifest lifts the copy. */
export const footRadius: Record<string, number> = {
    "spruce-old-a-v2": 0.78,
    "spruce-old-b-v2": 0.74,
    "spruce-old-c-v2": 0.84,
    "spruce-old-d-v2": 0.84,
    "spruce-valley-a-v2": 0.67,
    "spruce-valley-b-v2": 0.64,
    //  The hand trees' feet, from their hulls' points at
    //  the ground in `models.json`.
    "hero-pine": 0.8,
    "spruce-framing-left-v2": 0.67,
    "spruce-framing-right-v2": 0.71,
    //  The birch's flare round its axis (`models/birch_kit.py`), whose
    //  `markedBarkShare` is its bark at the chop's height, 0.228 m.
    "living-birch-leafed": 0.38,
    //  The premium trunks' buttresses, from their hulls' points at the
    //  ground in `models.json`.
    "blackwood-trunk": 2,
    "heartwood-trunk": 2,
};
/** A tree's seat on a slope: it stands on the lowest ground under its
 *  drawn foot, read at the middle and on two rings round it, then
 *  `sink` metres lower, so no side of its flare stands over the ground
 *  and its uphill side dives into the slope. Unreal's foliage tool takes
 *  a Z offset range for this, and Unity's terrain trees stand on their
 *  pivot's height and leave the sink to the prefab; a tree at its
 *  middle's height floated on its downhill side by the slope times its
 *  foot, about 0.75 m for a 1.5 m foot on a 1 in 2 slope. `sink` keeps
 *  the 5 cm every tree took on flat ground. */
export const seat = { rings: [0.5, 1] as const, sink: 0.05 };

/** The height a tree with a drawn foot of `footRadius` metres at `at` is
 *  seated at, on ground that reads `readHeight`, as `seat` says. */
export function readSeatHeight(
    at: { x: number; z: number },
    footRadius: number,
    readHeight: (x: number, z: number) => number,
) {
    let lowest = readHeight(at.x, at.z);
    for (const share of seat.rings)
        for (let index = 0; index < 8; index++) {
            const angle = (index / 8) * Math.PI * 2;
            lowest = Math.min(
                lowest,
                readHeight(
                    at.x + Math.cos(angle) * footRadius * share,
                    at.z + Math.sin(angle) * footRadius * share,
                ),
            );
        }
    return lowest - seat.sink;
}

/** Each stand tree's width as a share of its height's, from its own
 *  draw, so two neighbours of one file and height are not one tree
 *  stamped twice. */
const standWidth = { min: 0.85, max: 1.15 };
/** The lifted-crown old spruce's height at scale 1, 29 m. */
const liftedHeight = models[liftedCrown].capsule.height;
/** Old spruces in a closed stand shed their shaded lower boughs: a share
 *  of the stand's trees of `from` metres and over stand as the
 *  lifted-crown spruce, a bare trunk under a crown from about 9 m, so a
 *  walk passes between columns and not only through skirts to the floor.
 *  None within `clearOfSpawn` metres of the spot or in the cut, which the
 *  spawn frame holds. */
const liftedInStand = { share: 0.35, from: 20, clearOfSpawn: 70 };
const isLiftedInStand = (tree: StandTree) =>
    tree.height >= liftedInStand.from &&
    (tree.pick * 41) % 1 < liftedInStand.share &&
    measureLength(tree.x, tree.z) > liftedInStand.clearOfSpawn &&
    forestEdge.readCut(tree.x, tree.z) < 0.2;

/** A stand tree as it stands: its model, its turn, its scale across, up
 *  and across, and its drawn foot, metres from its axis to the edge of
 *  its flare and root lobes, which its seat reads and the roots' dressing
 *  and the floor's litter gather outside. */
export interface StandModelResult {
    name: string;
    yawRadians: number;
    scale: [number, number, number];
    radius: number;
    /** Its trunk's collider: metres from its axis round the bark, and
     *  where its axis stands from the tree's place, in metres along the
     *  world's x and z, turned and scaled as the copy is. */
    collider: { radius: number; x: number; z: number };
}

/** The model, turn, scale and foot `tree` stands as: the lifted crown, an
 *  old-growth spruce widened by `oldGrowthWiden`, or a valley spruce, as
 *  its band's fire left it, on its kind's trunk. */
export function readStandModel(tree: StandTree): StandModelResult {
    const yawRadians = tree.pick * 997 * Math.PI * 2;
    const width = MathUtils.lerp(
        standWidth.min,
        standWidth.max,
        (tree.pick * 53) % 1,
    );
    const stand = (
        name: string,
        height: number,
        widen = 1,
    ): StandModelResult => {
        const size = tree.height / height;
        const across = widen * width * size;
        return {
            name: readBurntModel(name, readTreeBurn(tree)),
            yawRadians,
            scale: [across, size, across],
            radius: footRadius[name] * across,
            collider: readTrunkCollider(name, across, yawRadians),
        };
    };
    if (tree.isBirch)
        return stand(
            livingBirchModel,
            (birchHeight * tree.height) /
                (Math.min(tree.height, birchHeights.tallestStand) *
                    MathUtils.lerp(
                        birchHeights.share.min,
                        birchHeights.share.max,
                        (tree.pick * 29) % 1,
                    )),
        );
    if (isLiftedInStand(tree)) return stand(liftedCrown, liftedHeight);
    if (tree.age >= oldGrowthFrom) {
        const kind = Math.floor(tree.pick * oldGrowth.length);
        return stand(oldGrowth[kind], oldGrowthHeights[kind], oldGrowthWiden);
    }
    const { name, height } =
        youngStand[Math.floor(tree.pick * youngStand.length)];
    return stand(name, height);
}

/** Every model a Deep gathering node stands as. */
export const nodeTrunkModels: readonly string[] = Object.values(PremiumTrunk);

/** The least height a premium trunk stands at, as a share of its file's:
 *  a narrow node's trunk keeps a giant's height, so Blackwood stands among
 *  the burnt stand's snags rather than under them. */
const premiumLeastHeight = 0.85;

/** What a Deep gathering node of `kind` stands as, `radius` metres round
 *  its trunk's axis at `x`, `z`: its kind's premium trunk, turned by its
 *  place, as wide as its trunk's solid makes the node's radius, and as
 *  tall as its width keeps the file's proportions, never under
 *  `premiumLeastHeight` of it. */
export function readNodeTrunk(node: {
    kind: NodeKind;
    x: number;
    z: number;
    radius: number;
}): StandModelResult {
    const name = nodeTrunks[node.kind];
    if (!name)
        throw new Error(
            `A ${node.kind} node stands no trunk: only Blackwood and Heartwood do.`,
        );
    const pick = hashNumbers(node.x, node.z);
    const yawRadians = ((pick * 997) % 1) * Math.PI * 2;
    const across = node.radius / trunkColliders[name].radius;
    const up = Math.max(premiumLeastHeight, across);
    return {
        name,
        yawRadians,
        scale: [across, up, across],
        radius: footRadius[name] * across,
        collider: readTrunkCollider(name, across, yawRadians),
    };
}

/** `name`'s trunk collider on a copy `across` times as wide, turned by
 *  `yawRadians` about the up axis, as three turns an object. */
function readTrunkCollider(name: string, across: number, yawRadians: number) {
    const { radius, x, z } = trunkColliders[name];
    const cosine = Math.cos(yawRadians);
    const sine = Math.sin(yawRadians);
    return {
        radius: radius * across,
        x: (x * cosine + z * sine) * across,
        z: (z * cosine - x * sine) * across,
    };
}

/** The solid a burnt model stands by: its own height, from its foot to
 *  its broken top, round its living kind's trunk, the radius and the axis
 *  across the ground the manifest bakes for the kind, so it hides and stops
 *  what its kind's trunk does. A burnt model's own bake reads its dead
 *  limbs near the foot, a pole's 7% wider. A leaning snag keeps the
 *  kind's plumb cylinder: its axis leans by the square of its height, about
 *  a centimetre at 2 m, so the solid stands where the drawn trunk does at a
 *  player's height and parts from it only high up the trunk. */
export function readStandCollider(name: string): ModelCollider {
    const own = readCylinder(readStandFile(name));
    const living = readLivingKind(name);
    if (living === readStandFile(name)) return own;
    let made = burntColliders.get(name);
    if (made) return made;
    const kind = readCylinder(living);
    burntColliders.set(
        name,
        (made = {
            ...own,
            shape: { ...own.shape, radius: kind.shape.radius },
            offset: [kind.offset[0], own.offset[1], kind.offset[2]],
        } as ModelCollider),
    );
    return made;
}
/** Metres from a stand model's foot to its drawn top at scale 1, its
 *  solid's height. */
export const readStandHeight = (name: string) =>
    readCylinder(readStandFile(name)).shape.height;

/** Each burnt model's solid, made once, so a batch keeps one collider. */
const burntColliders = new Map<string, ModelCollider>();

/** The paint a stand model wears under `burn`, which is its copy's variant
 *  in its file's set (`readStandFileLook`): the living stand's inside the
 *  line, the Deep's past it, and band 1's scorched crowns, which only a
 *  living kind's file wears. */
export enum StandPaint {
    Living = 0,
    Deep = 1,
    Scorched = 2,
}

/** The paint the stand model `name` wears under `burn`. */
export const readStandPaint = (name: string, burn: Burn): StandPaint =>
    readStandFile(name) !== name
        ? StandPaint.Scorched
        : burn === Burn.None
          ? StandPaint.Living
          : StandPaint.Deep;

/** Every file a stand model draws. */
export const standFiles = [...new Set(standModels.map(readStandFile))];
