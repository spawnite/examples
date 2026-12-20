import {
    cosine,
    createGroundSurface,
    hashNumbers,
    sine,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine/core";
import {
    isUnderWater,
    type BiomeGround,
    type GranitePiece,
    type StandTree,
} from "../forest/biome";
import {
    canChopStandTree,
    listDressingFootprints,
} from "../forest/forestPlanting";
import {
    markBirchGroves,
    readNodeTrunk,
    readSeatHeight,
    readStandModel,
} from "../forest/standTrees";
import {
    designMapValley,
    gameValley,
    isClearOfRoundBorder,
    type Valley,
} from "../lantern/valley";
import {
    heart,
    isInLandmarkCut,
    landmarkSites,
    placeInYard,
} from "../landmarks/sites";
import { forestEdge } from "../maps/forestEdgeBiome";
import {
    Band,
    deepCell,
    isInsideLine,
    isValleyDeep,
    readValleyBand,
    listDeepSites,
    readSiteId,
    type NodeSite,
} from "./bands";
import {
    isChoppedTrunk,
    isStruckStone,
    pickReachPastFace,
    swingReachPastBark,
} from "./bite";
import {
    addFootprint,
    indexFootprints,
    indexGranite,
    isClearOfFootprints,
    isOutcropStone,
    listHomeStones,
    readStoneRadius,
} from "./homeStones";
import {
    deepPlainWoodYield,
    Material,
    materialUnits,
    NodeKind,
    readStandTreeYield,
} from "./kinds";
import {
    isMineralKind,
    poseMineralRock,
    readRockYaw,
    readStrikePose,
    readRockPose,
    type MineralRock,
} from "./rockPoses";
import {
    readHullPickRadius,
    readMeanFaceRadius,
    type StoneSite,
} from "./stoneFace";

export type ForestSitesWork = Pick<
    DeepReadonly<HeightfieldSurface>,
    "map" | "terrain"
>;

export type ForestSitesReply = { sites: PlacedSite[] } | { error: string };

type SiteSurface = Pick<
    HeightfieldSurface,
    "readHeightAt" | "readSlopeAt" | "readNormalAt" | "size" | "sea"
>;

/** The room and page use the same height, slope, and normal for each site. */
export function listForestSitesOn(surface: SiteSurface): PlacedSite[] {
    return listForestSites(
        {
            readHeight: (x, z) => surface.readHeightAt({ x, z }),
            readSlope: (x, z) => surface.readSlopeAt({ x, z }),
            readNormal: (x, z, out) => surface.readNormalAt({ x, z }, out),
            half: surface.size / 2,
        },
        surface.sea,
    );
}

export function listForestSitesForWork({
    map,
    terrain,
}: ForestSitesWork): PlacedSite[] {
    //  The message holds mutable clones of the page's read-only values.
    const surface = createGroundSurface(
        map as HeightfieldSurface["map"],
        terrain as HeightfieldSurface["terrain"],
    );
    return listForestSitesOn(surface);
}

/** Metres from a Deep trunk's axis to its bark, its solid's radius, or
 *  null for a node that is no Deep trunk: Heartwood a giant, Blackwood a
 *  thick trunk a little narrower. */
export function readDeepTrunkRadius(kind: NodeKind): number | null {
    switch (kind) {
        case NodeKind.Heartwood:
            return 0.9;
        case NodeKind.Blackwood:
            return 0.7;
        default:
            return null;
    }
}

/** Whether a node of `kind` stands a solid of its own, which a shot and a
 *  character meet to the far radius: a Deep trunk, or an ore or a sulfur
 *  rock. */
export function hasNodeSolid(kind: NodeKind) {
    return readDeepTrunkRadius(kind) !== null || isMineralKind(kind);
}

/** A node as a scene places it: its site, its ground height and its
 *  base reach, and for a marked tree of the
 *  stand, the tree's height, age and draw, which the gathering draws it
 *  by as the stand would. */
export interface PlacedSite extends NodeSite {
    y: number;
    reach: number;
    /** A landmark or trial node's plain yield when it sets its own payout. */
    baseYield?: number;
    tree?: Pick<StandTree, "height" | "age" | "pick" | "isBirch">;
    /** For an ore or a sulfur rock, its pose in each stage, which a page
     *  draws, the pick's contact reads and its node's solid stands. */
    rock?: MineralRock;
    /** For a Deep trunk, the height its trunk is seated at, below `y` on a
     *  slope, which its solid stands from as the drawn trunk does. */
    seat?: number;
    /** For a tree of the stand inside the line: it stands as a node only
     *  once struck, so the room holds no entity for a tree nobody touches,
     *  and it gives `yield` by its size in place of its kind's. */
    struckFirst?: { yield: number };
}

/** How far a premium trunk's drawn foot reaches from its axis. */
function readDeepTrunkFoot(site: Pick<NodeSite, "kind" | "x" | "z">) {
    const radius = readDeepTrunkRadius(site.kind);
    return radius === null ? null : readNodeTrunk({ ...site, radius }).radius;
}

/** The seat of a Deep trunk at `site` on ground that reads
 *  `readHeight`. The seat applies only to Deep trunks. */
function readTrunkSeat(
    site: Pick<NodeSite, "kind" | "x" | "z">,
    readHeight: (x: number, z: number) => number,
): Pick<PlacedSite, "seat"> {
    const foot = readDeepTrunkFoot(site);
    return foot === null
        ? {}
        : { seat: readSeatHeight(site, foot, readHeight) };
}

/** A hand-placed `site` on ground that reads `readHeight`: its ground
 *  height, its reach, for a Deep trunk the seat its trunk stands on, and
 *  for an ore or a sulfur rock its poses, as the map's own. */
export function placeSite(
    site: NodeSite & Pick<PlacedSite, "tree" | "struckFirst">,
    readHeight: (x: number, z: number) => number,
): PlacedSite {
    const y = readHeight(site.x, site.z);
    if (isMineralKind(site.kind))
        return {
            ...site,
            y,
            ...placeRockSite(
                (x, z) => readHeight(x, z),
                site,
                readRockYaw(site.x, site.z),
            ),
        };
    return {
        ...site,
        y,
        reach: readNodeReach(site),
        ...readTrunkSeat(site, readHeight),
    };
}

/** An ore or a sulfur rock at `site` on ground that reads `readHeight`,
 *  turned `yawRadians`: its poses and a reach from its
 *  whole face's mean, which a hit effect with no exact contact reads. */
function placeRockSite(
    readHeight: (x: number, z: number) => number,
    site: Pick<NodeSite, "kind" | "x" | "z">,
    yawRadians: number,
): Pick<PlacedSite, "rock" | "reach"> {
    if (!isMineralKind(site.kind))
        throw new Error(`${site.kind} stands no mineable rock.`);
    const rock = poseMineralRock(
        { readHeightAt: ({ x, z }) => readHeight(x, z) },
        site.kind,
        site.x,
        site.z,
        yawRadians,
    );
    const face = readMeanFaceRadius({
        x: site.x,
        y: readHeight(site.x, site.z),
        z: site.z,
        stone: rock.full,
    });
    return { rock, reach: face + rockReachPast };
}

/** Metres a body presses a node within, round its place: a sulfur vein's,
 *  at arm's length. */
const handReach = 2;
/** Metres past the Interact sphere's radius a standing body's feet stand,
 *  across the ground, where its prompt first shows: the body's capsule
 *  meets the sphere round the node's foot. Measured in a playtest on flat
 *  ground: a reach of 1.87 m showed its prompt out to 2.2 m and not 2.3. */
const promptBodyAllowance = 0.38;
/** The share of a marked spruce's drawn foot radius its bark keeps at the
 *  chop's height, above the root flare: rays at 1 m on five spruces read
 *  0.58 to 0.62 of it. */
const markedBarkShare = 0.6;
/** Metres to the bark of a marked tree with no stand tree behind it. An
 *  estimate, the stand's middle size. */
const defaultBarkRadius = 0.4;

/** What a node's reach is read from: its kind, and a marked tree's stand
 *  tree. */
type ReachSite = Pick<PlacedSite, "kind" | "x" | "z" | "tree">;

/** Metres a body presses `site` within: a chopped trunk's bark and a
 *  swing's reach past it, so its prompt shows where the blade meets the
 *  bark. Other nodes reach arm's length. `listForestSites` sets a rock's
 *  reach from the boulder's radius and the pick's reach past the face. */
export function readNodeReach(site: ReachSite) {
    if (!isChoppedTrunk(site.kind)) return handReach;
    const { tree, x, z } = site;
    const stand = tree ? readStandModel({ ...tree, x, z }) : null;
    const bark = stand
        ? stand.radius * markedBarkShare
        : (readDeepTrunkRadius(site.kind) ?? defaultBarkRadius);
    return bark + swingReachPastBark - promptBodyAllowance;
}

/** Metres from a chopped trunk's axis to its bark at the chop's height,
 *  read back from the reach `readNodeReach` gave it, so the room and every
 *  page read one value from the node they hold. */
export function readBarkRadius(node: { kind: NodeKind; reach: number }) {
    if (!isChoppedTrunk(node.kind)) return 0;
    return Math.max(
        node.reach - swingReachPastBark + promptBodyAllowance,
        0.05,
    );
}

/** Metres of open ground round an open-ground sulfur site that its trial
 *  takes it on: the trial's own acceptance, which its supply was measured
 *  with, kept apart from the rock's seat so the trial's sites stay. */
const trialClearRadius = 0.7;

/** Metres past a stone's face a body presses it within: the pick's reach
 *  past the face, less the body's allowance, so its prompt shows where the
 *  point meets the face, as a trunk's shows where the blade meets its
 *  bark. */
export const rockReachPast = pickReachPastFace - promptBodyAllowance;

/** Metres from a stone's axis to its face where the pick's point meets
 *  it, read back from its reach, so the room and every page read one value
 *  from the node they hold. Other nodes return 0. */
export function readStoneFaceRadius(node: { kind: NodeKind; reach: number }) {
    if (!isStruckStone(node.kind)) return 0;
    return Math.max(node.reach - rockReachPast, 0.05);
}

/** What `site`'s stone face is read from with `health` left: its rock in
 *  the stage that health stands it in, the last piece for a spent one,
 *  which its spending hit struck, or, for a site with no rock, a post at
 *  its face from its reach. */
export function readStoneSite(
    site: Pick<PlacedSite, "x" | "y" | "z" | "kind" | "reach" | "rock">,
    health: number,
): StoneSite {
    return {
        x: site.x,
        y: site.y,
        z: site.z,
        stone: site.rock
            ? readRockPose(site.rock, health)
            : {
                  radius: readStoneFaceRadius(site),
                  height: Number.POSITIVE_INFINITY,
              },
    };
}

/** What the pick's reach on `site` with `health` left is judged against:
 *  `readStoneSite`'s, with the rock whole, so each stage takes its strike
 *  from where the whole rock did. */
export function readStrikeSite(
    site: Pick<PlacedSite, "x" | "y" | "z" | "kind" | "reach" | "rock">,
    health: number,
): StoneSite {
    const drawn = readStoneSite(site, health);
    return site.rock ? { ...drawn, stone: readStrikePose(site.rock) } : drawn;
}

type InteractSite = Pick<PlacedSite, "x" | "y" | "z" | "reach" | "rock">;

// A placed site's hull stays fixed for the lifetime of its scatter.
const interactRadii = new WeakMap<InteractSite, number>();

/** The radius that admits a node to interaction. A mineable rock needs
 *  room for the full reach of its whole block's hull on every bearing,
 *  which holds every smaller stage. Its mean face in `reach` still
 *  supplies a fallback for the hit effects. */
export function readNodeInteractRadius(site: InteractSite): number {
    if (!site.rock) return site.reach;
    let radius = interactRadii.get(site);
    if (radius === undefined) {
        radius = readHullPickRadius(site.rock.full, site);
        interactRadii.set(site, radius);
    }
    return radius;
}

/** Every node of the forest-edge map on `ground`: a share of the trees the
 *  forest stands marked for felling, an ore outcrop on each ore stone of
 *  `listHomeStones`, and the Deep's by the bands' rule, each clear of a
 *  round map's border. The same list on the room and every page, from the
 *  map alone. */
export function listForestSites(
    ground: BiomeGround,
    sea: number,
    valley: Valley = gameValley,
): PlacedSite[] {
    const half = ground.half;
    const inMap = (x: number, z: number) =>
        Math.abs(x) < half - 1 && Math.abs(z) < half - 1;
    const sites: PlacedSite[] = [];
    //  None in the lake, where the dressing stands no tree or rock.
    const place = ({
        kind,
        x,
        z,
        ...placement
    }: Omit<PlacedSite, "id" | "y" | "seat">) => {
        const y = ground.readHeight(x, z);
        if (isUnderWater(y, sea)) return;
        sites.push({
            id: readSiteId(kind, x, z),
            kind,
            x,
            z,
            y,
            ...placement,
            ...readTrunkSeat({ kind, x, z }, (atX, atZ) =>
                ground.readHeight(atX, atZ),
            ),
        });
    };
    // Premiums and mineral sites keep the round map's border reserve.
    const inOpenMap = (x: number, z: number) =>
        inMap(x, z) &&
        isClearOfRoundBorder(valley, x, z) &&
        !isInLandmarkCut(x, z);
    const isDry = (x: number, z: number) =>
        !isUnderWater(ground.readHeight(x, z), sea) && !isInLandmarkCut(x, z);
    // The same dry stand the scene draws. Plain wood can reach into the
    // walkable smoke where a trunk still has a foothold.
    const stand = forestEdge.listStand(ground, half * Math.SQRT2, inMap);
    //  The birch groves marked as the planting marks them, on the same dry
    //  stand.
    const dryStand = markBirchGroves(
        stand.filter(({ x, z }) => inMap(x, z) && isDry(x, z)),
        valley,
    );
    for (const tree of dryStand) {
        if (!canChopStandTree(tree, ground, isDry, valley)) continue;
        const marked = {
            height: tree.height,
            age: tree.age,
            pick: tree.pick,
            ...(tree.isBirch && { isBirch: true }),
        };
        const struckFirst = isValleyDeep(tree.x, tree.z, valley)
            ? { yield: deepPlainWoodYield }
            : isInsideLine(tree.x, tree.z, valley)
              ? { yield: readStandTreeYield(tree.height) }
              : undefined;
        place({
            kind: NodeKind.MarkedTree,
            x: tree.x,
            z: tree.z,
            reach: readNodeReach({
                kind: NodeKind.MarkedTree,
                x: tree.x,
                z: tree.z,
                tree: marked,
            }),
            tree: marked,
            ...(struckFirst && { struckFirst }),
        });
    }
    //  An ore stone's rock where the home stones stand it, turned as its
    //  granite would have been.
    const readHeight = (x: number, z: number) => ground.readHeight(x, z);
    const placeRock = (piece: GranitePiece) =>
        place({
            kind: NodeKind.OreOutcrop,
            x: piece.x,
            z: piece.z,
            ...placeRockSite(
                readHeight,
                { kind: NodeKind.OreOutcrop, x: piece.x, z: piece.z },
                piece.pick * 983 * Math.PI * 2,
            ),
        });
    //  The forest's granite, a stone with no ore and one in a round map's
    //  border are scenery.
    const homeStones = listHomeStones(ground, sea, valley, stand);
    for (const stone of homeStones)
        if (isOutcropStone(stone, valley)) placeRock(stone);
    const deepSites = listDeepSites(half, inOpenMap, valley);
    if (valley === designMapValley) {
        const granite = indexGranite(ground);
        const occupied = indexFootprints(
            [
                ...dryStand.map((tree) => ({
                    ...tree,
                    radius: readStandModel(tree).radius,
                })),
                ...listDressingFootprints(ground, dryStand, isDry),
                ...homeStones.map((stone) => ({
                    ...stone,
                    radius: readStoneRadius(stone),
                })),
            ],
            deepCell.size,
        );
        const isOpen = (x: number, z: number, radius: number) =>
            !isInHeartGrove(x, z) &&
            isClearOfFootprints(granite, x, z, radius) &&
            isClearOfFootprints(occupied, x, z, radius);
        for (const site of deepSites) {
            const { x, z, kind } = site;
            const radius = readDeepTrunkFoot(site);
            const isNewHeartwood =
                kind === NodeKind.Heartwood &&
                readValleyBand(valley, x, z) === Band.Fourth;
            if (isNewHeartwood && radius !== null && !isOpen(x, z, radius))
                continue;
            place({ kind, x, z, reach: readNodeReach(site) });
            if (radius !== null) addFootprint(occupied, { x, z, radius });
        }
        for (const { x, z, baseYield } of listTrialSulfur(ground, valley)) {
            if (!inOpenMap(x, z) || !isOpen(x, z, trialClearRadius)) continue;
            place({
                kind: NodeKind.SulfurVein,
                x,
                z,
                ...placeRockSite(
                    readHeight,
                    { kind: NodeKind.SulfurVein, x, z },
                    readRockYaw(x, z),
                ),
                baseYield,
            });
        }
    } else {
        for (const site of deepSites)
            place({
                kind: site.kind,
                x: site.x,
                z: site.z,
                reach: readNodeReach(site),
            });
    }
    //  Each site's own nodes, in its yard inside its cut.
    for (const site of landmarkSites) {
        if (!("nodes" in site)) continue;
        for (const node of site.nodes) {
            const at = placeInYard(site, node.at);
            if (inMap(at.x, at.z))
                place({
                    kind: node.kind,
                    ...at,
                    ...(isMineralKind(node.kind)
                        ? placeRockSite(
                              readHeight,
                              { kind: node.kind, ...at },
                              readRockYaw(at.x, at.z),
                          )
                        : { reach: readNodeReach({ kind: node.kind, ...at }) }),
                    ...("yield" in node && { baseYield: node.yield }),
                });
        }
    }
    return sites;
}

/** One Valley terrain cell around the Heart's clearing and gate approach. */
export const heartGroveMargin = 4;

/** The Heart's yard and gate-side cut, with room around its approach. */
export function isInHeartGrove(x: number, z: number) {
    const dx = x - heart.middle.x;
    const dz = z - heart.middle.z;
    const ahead = dx * cosine(heart.gateBearing) + dz * sine(heart.gateBearing);
    const right =
        -dx * sine(heart.gateBearing) + dz * cosine(heart.gateBearing);
    const away = Math.hypot(dx, dz);
    const { radius, track, trackHalfWidth } = heart.clearing;
    return (
        away < heart.yardRadius + 3 + heartGroveMargin ||
        (ahead > -heartGroveMargin && away < radius + heartGroveMargin) ||
        (ahead >= -heartGroveMargin &&
            ahead <= track + heartGroveMargin &&
            Math.abs(right) < trackHalfWidth + heartGroveMargin)
    );
}

// Separate salts keep the trial independent of the premium tree rolls.
const sulfurShare = [0, 0.025, 0.05, 0.075, 0.1] as const;
const sulfurMaxSlope = 0.35;

function* listTrialSulfur(ground: BiomeGround, valley: Valley) {
    const { size } = deepCell;
    const cells = Math.ceil(ground.half / size);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const x =
                (column + 0.2 + hashNumbers(column, row, 101) * 0.6) * size;
            const z = (row + 0.2 + hashNumbers(column, row, 102) * 0.6) * size;
            const band = readValleyBand(valley, x, z);
            if (hashNumbers(column, row, 103) >= sulfurShare[band]) continue;
            if (ground.readSlope(x, z) > sulfurMaxSlope) continue;
            yield {
                x,
                z,
                baseYield: (band + 1) * materialUnits[Material.Sulfur],
            };
        }
}
