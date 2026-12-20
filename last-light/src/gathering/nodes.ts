import { scaleStoredCount } from "./unitScale";
import { z } from "@spawnite/schema";
import {
    addOrSetTrait,
    createQuery,
    convexHull,
    cylinder,
    defineSave,
    defineTrait,
    destroy,
    editList,
    list,
    maximumListLength,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
    readEach,
    readUnixSeconds,
    Reach,
    SurfaceType,
    setCollider,
    setTrait,
    spawn,
    type Authority,
    type ColliderDeclaration,
    type Entity,
    type SetupWriter,
    type World,
} from "@spawnite/engine/core";
import {
    NightPhase,
    readNextDawnSeconds,
    readNightClock,
} from "../night/clock";
import { readNodeTrunk, readStandHeight } from "../forest/standTrees";
import {
    hasNodeSolid,
    readDeepTrunkRadius,
    type PlacedSite,
} from "./forestSites";
import {
    isClearedSite,
    isInClearing,
    isEachHomeClearing,
    readHomeClearings,
    type Clearing,
} from "./clearing";
import {
    isMineralKind,
    readRockColliderPoints,
    readRockPose,
} from "./rockPoses";
import { readWorldScatter } from "./scatter";
import {
    isStruckWholeAtDawn,
    nodeHealth,
    NodeKind,
    nodeGathers,
    readBandYield,
    scaleStoredHealth,
} from "./kinds";
import { pvpYieldScale } from "../pvp/yields";
import { readMostYield, richYieldTimes } from "./rich";
import { readBand, readSitePlace } from "./bands";

//  The gathering nodes: where each stands, what a struck one has left, and
//  the dawn that makes a spent one whole again. The forest's own rules
//  place the woods' nodes, so a marked tree is a spruce the forest stands
//  and a rock is its granite; the bands' rule places the Deep's. A node is
//  data until a player comes near or strikes it: the scatter lists every
//  site, `NodeStatesTrait` holds what each struck one has left, and a node
//  entity is a view of the two that `nodeEntities.ts` spawns and destroys.

/** A node entity: its site's id, its kind, the health it has left, the
 *  dawns until it is whole again while spent, and its reach. A view of its
 *  site and its state in `NodeStatesTrait`, which every rule writes
 *  through `writeNodeState`. */
export const GatherNodeTrait = defineTrait(
    "gatherNode",
    {
        /** Its site's id in the scatter, `readSiteId`'s. */
        siteId: "",
        kind: NodeKind.MarkedTree,
        /** Parts of a whole node's work it has left, as Valheim's and
         *  Rust's nodes keep health: 24 whole, 0 while spent. A hit takes
         *  its tool tier's share, `readHitDamage`. */
        health: nodeHealth,
        /** Dawns until a spent node is whole again, counted down at each
         *  dawn, so a room closed for a while keeps the count it left;
         *  0 while it has health left. */
        dawnsLeft: 0,
        /** Metres from its place a player's body presses it within. */
        reach: 2,
        /** The yield its harvest's first stroke read, which each later
         *  stroke pays from until it is spent, so a page reads a stroke's
         *  pay as the room will. 0 while whole or spent. */
        keptYield: 0,
        /** What its harvest's strokes have paid so far, so the stroke that
         *  spends it pays the rest of its take. 0 while whole or spent. */
        paidYield: 0,
    },
    {
        types: {
            health: "uint8",
            dawnsLeft: "uint8",
            reach: "float32",
            keptYield: "uint16",
            paidYield: "uint16",
        },
    },
);

/** What a struck node has left: its kind, its health and its dawns, for
 *  a kind renewed by the clock the Unix second it was spent, and for a
 *  swing node struck short of spent the yield its harvest started with. */
export interface NodeState {
    kind: NodeKind;
    health: number;
    dawnsLeft: number;
    spentAtSeconds?: number;
    /** The yield the first stroke read, rich or plain at its dawn, which
     *  every later stroke pays from until the node is spent, so a dawn that
     *  changes its richness changes no total. */
    keptYield?: number;
    /** What the harvest's strokes have paid so far; present with
     *  `keptYield` alone, and 0 where absent. */
    paidYield?: number;
    /** Whether that first stroke found the node rich; present with
     *  `keptYield` alone, and absent from a record that kept the yield
     *  without it. */
    isKeptRich?: boolean;
}

/** On the world, the room's alone: every node that differs from whole, by
 *  its site's id. A node missing from it is whole. The truth of every
 *  node's state, whether or not it stands as an entity. */
export const NodeStatesTrait = defineTrait(
    "gatherNodeStates",
    {
        /** The scatter's key the states were last checked against, empty
         *  after a restore, so the next step drops what matches no site. */
        checkedKey: "",
        nodes: (): Map<string, NodeState> => new Map(),
    },
    //  The room's bookkeeping: a page reads a node's state from its entity.
    { reach: Reach.Authority },
);

/** A ledger of sites on an entity with no pose, which every page holds
 *  whatever the distance, in no order: the sites whose state `isListed`
 *  holds. A page draws each listed site past the node entities its
 *  interest holds; the room keeps it to `NodeStatesTrait`. */
function defineLedger(
    name: string,
    isListed: (state: NodeState | undefined) => boolean,
    partitionSize = maximumListLength,
) {
    const trait = defineTrait(name, { sites: list("", maximumListLength) });
    return { trait, query: createQuery(trait), isListed, partitionSize };
}

type Ledger = ReturnType<typeof defineLedger>;

/** Whether `state` is a felled tree, which every page draws as a stump. */
function isFelledTree(state: NodeState | undefined) {
    return state !== undefined && isFelled(state.kind, state.health);
}

/** Whether `state` is a spent ore or sulfur rock, whose rubble every page
 *  draws. */
function isMinedRock(state: NodeState | undefined) {
    return (
        state !== undefined && isMineralKind(state.kind) && state.health === 0
    );
}

/** The operating size of a replicated felled-tree ledger partition. */
export const felledTreePartitionSize = 8_000;

const felledTrees = defineLedger(
    "gatherFelledTrees",
    isFelledTree,
    felledTreePartitionSize,
);
export const FelledTreeLedgerTrait = felledTrees.trait;
/** Each spent ore and sulfur rock's site. Every rock a map places fits its
 *  length, as the nodes test pins. */
const minedRocks = defineLedger("gatherMinedRocks", isMinedRock);
const ledgers: readonly Ledger[] = [felledTrees, minedRocks];

function readPartition(entity: Entity, ledger: Ledger): readonly string[] {
    return entity.get(ledger.trait)?.sites ?? [];
}

/** The union for views that draw every stump, with a set for single-site reads. */
interface FelledIndex {
    sites: string[];
    bySite: Set<string>;
}

const felledIndexes = new WeakMap<World, FelledIndex>();

function readFelledIndex(world: World): FelledIndex {
    const kept = felledIndexes.get(world);
    if (kept) return kept;
    const sites = world
        .query(felledTrees.query)
        .flatMap((entity) => readPartition(entity, felledTrees));
    const index = { sites, bySite: new Set(sites) };
    felledIndexes.set(world, index);
    return index;
}

/** Invalidates the page's index when a replicated partition arrives, changes or leaves. */
export function watchFelledTreeLedger(world: World, writer: SetupWriter) {
    const invalidate = () => felledIndexes.delete(world);
    invalidate();
    const stopAdd = onTraitAdd(writer, FelledTreeLedgerTrait, invalidate);
    const stopChange = onTraitChange(world, FelledTreeLedgerTrait, invalidate);
    const stopRemove = onTraitRemove(world, FelledTreeLedgerTrait, invalidate);
    return () => {
        stopAdd();
        stopChange();
        stopRemove();
        invalidate();
    };
}

/** The sites of every felled tree in the world. */
export function readFelledTrees(world: World): readonly string[] {
    return readFelledIndex(world).sites;
}

/** Whether the stump ledger lists one tree without scanning its partitions. */
export function isListedFelledTree(world: World, siteId: string): boolean {
    return readFelledIndex(world).bySite.has(siteId);
}

/** The sites of every spent ore and sulfur rock in the world. */
export function readMinedRocks(world: World): readonly string[] {
    const parts = world.query(minedRocks.query);
    if (parts.length === 0) return [];
    if (parts.length === 1) return readPartition(parts[0], minedRocks);
    return parts.flatMap((entity) => readPartition(entity, minedRocks));
}

/** Whether the ledger names a felled tree or mined rock outside the page's interest. */
export function isListedSpent(world: World, siteId: string): boolean {
    return (
        isListedFelledTree(world, siteId) ||
        readMinedRocks(world).includes(siteId)
    );
}

/** The health of the node at `siteId` as `world` holds it: on a world that
 *  runs the rules, its state; on a page, its entity's where the room sent
 *  it, else none while the ledger lists it spent, else whole. */
export function readSiteHealth(world: World, siteId: string): number {
    const states = world.get(NodeStatesTrait);
    if (states) return states.nodes.get(siteId)?.health ?? nodeHealth;
    const node = findNodeEntity(world, siteId)?.get(GatherNodeTrait);
    if (node) return node.health;
    return readMinedRocks(world).includes(siteId) ? 0 : nodeHealth;
}

/** Preserves existing slots where possible, then fills the space left in each list. */
function settleLedgers(writer: Authority, world: World) {
    for (const ledger of ledgers) {
        if (settleLedger(writer, world, ledger) && ledger === felledTrees)
            felledIndexes.delete(world);
    }
}

function settleLedger(
    writer: Authority,
    world: World,
    ledger: Ledger,
): boolean {
    const due = new Set<string>();
    for (const [site, state] of world.get(NodeStatesTrait)?.nodes ?? [])
        if (ledger.isListed(state)) due.add(site);

    const partitions = [...world.query(ledger.query)];
    if (due.size === 0) {
        for (const entity of partitions) destroy(writer, entity);
        return partitions.length > 0;
    }

    let changed = false;
    for (const entity of partitions) {
        const listed = readPartition(entity, ledger);
        if (listed.every((site) => due.has(site))) {
            for (const site of listed) due.delete(site);
            continue;
        }
        changed = true;
        const sites = editList(writer, entity, ledger.trait.fields.sites);
        if (!listed.some((site) => due.has(site))) {
            sites.clear();
            continue;
        }
        // From the end, so the item moved into a freed slot was read already.
        for (let index = sites.length - 1; index >= 0; index--) {
            if (due.delete(sites.items[index])) continue;
            const last = sites.length - 1;
            if (index < last) sites.set(index, sites.items[last]);
            sites.remove(last);
        }
    }

    const additions = [...due];
    let added = 0;
    for (const entity of partitions) {
        const size = readPartition(entity, ledger).length;
        const count = Math.min(
            ledger.partitionSize - size,
            additions.length - added,
        );
        if (count > 0) {
            const sites = editList(writer, entity, ledger.trait.fields.sites);
            const end = added + count;
            for (; added < end; added++) sites.push(additions[added]);
        } else if (size === 0) {
            destroy(writer, entity);
            changed = true;
        }
    }
    for (; added < additions.length; added += ledger.partitionSize) {
        const sites = additions.slice(added, added + ledger.partitionSize);
        spawn(writer, { traits: [ledger.trait({ sites })] });
    }
    return changed || additions.length > 0;
}

/** Whether `state` is whole: all its health and no dawn to wait. */
export function isWhole(state: NodeState) {
    return state.health >= nodeHealth && state.dawnsLeft === 0;
}

/** The state of the node at `site` of `kind`: its record where it was
 *  struck, else whole. */
export function readNodeState(
    world: World,
    site: string,
    kind: NodeKind,
): NodeState {
    return (
        world.get(NodeStatesTrait)?.nodes.get(site) ?? {
            kind,
            health: nodeHealth,
            dawnsLeft: 0,
        }
    );
}

/** Whether a node of `health` is part harvested: struck, and not spent. */
function isUnderWay(health: number) {
    return health > 0 && health < nodeHealth;
}

/** `state` within what its kind gives now, so a record kept before a
 *  change of the balance, such as fewer swings to a tree, or an edited
 *  one, holds no more than a node can. */
function clampState(state: NodeState): NodeState {
    const gather = nodeGathers[state.kind];
    const health = Math.min(state.health, nodeHealth);
    return {
        kind: state.kind,
        health,
        //  A spent node alone waits for dawns, so one at full health is
        //  whole.
        dawnsLeft:
            health > 0 ? 0 : Math.min(state.dawnsLeft, gather.renewDawns),
        //  A spent node of a kind the clock renews alone keeps its second.
        ...(state.spentAtSeconds !== undefined &&
            health === 0 &&
            gather.isRenewedByClock === true && {
                spentAtSeconds: state.spentAtSeconds,
            }),
        //  A swing node's under way alone, and its richness with its yield
        //  alone; a yield of 0, which no harvest keeps, is none. A plain
        //  harvest holds to its kind's plain most, each in the PvP zone,
        //  where a harvest is the most it can be.
        ...(state.keptYield !== undefined &&
            state.keptYield > 0 &&
            isUnderWay(health) && {
                keptYield: Math.min(
                    state.keptYield,
                    Math.ceil(
                        (state.isKeptRich === false
                            ? readMostYield(state.kind) / richYieldTimes
                            : readMostYield(state.kind)) * pvpYieldScale,
                    ),
                ),
                ...(state.paidYield !== undefined &&
                    state.paidYield > 0 && { paidYield: state.paidYield }),
                ...(state.isKeptRich !== undefined && {
                    isKeptRich: state.isKeptRich,
                }),
            }),
    };
}

const savedNode = z.object({
    siteId: z.string(),
    kind: z.enum(NodeKind),
    health: z.int().check(z.gte(0), z.lte(nodeHealth)),
    dawnsLeft: z.int().check(z.nonnegative()),
    //  A kind renewed by the clock's: absent from a record kept before it.
    spentAtSeconds: z.optional(z.number()),
    //  A part-harvested swing node's: absent from a record kept before it,
    //  whose next stroke reads its dawn's yield, as before.
    keptYield: z.optional(z.int().check(z.nonnegative())),
    //  What its strokes paid: absent from a record kept before it, read
    //  as 0.
    paidYield: z.optional(z.int().check(z.nonnegative())),
    isKeptRich: z.optional(z.boolean()),
});

/** What the strokes of a node of `kind` saved before the 8 swings had
 *  paid of `total`, in its old count, at `twelfths` of health left: a
 *  marked tree paid half its yield over its strokes by the work done, and
 *  every other kind all at its last. */
function readOldPaidYield(kind: NodeKind, total: number, twelfths: number) {
    const share = kind === NodeKind.MarkedTree ? 0.5 : 0;
    return Math.floor((total * share * (12 - twelfths)) / 12 + 0.5);
}

/** The struck nodes in the world's record, so a spent tree stays spent
 *  across a room's close; a whole node is absent from it. The plugin lists
 *  it among its saves. */
export const nodeStateSave = defineSave({
    scopes: ["world"],
    version: 8,
    migrations: {
        //  Version 1 kept first-tier swings left, 0 to 4; a node keeps
        //  twelfths of its work now, so a tool tier's hit is exact. A pluck,
        //  one swing whole, was kept only spent, at 0.
        //  It also kept the scatter's key the states were made on, which a
        //  map edit no longer reads, since it keeps each state whose site
        //  stayed.
        2: ({
            nodes,
            scatterKey: _scatterKey,
            ...fields
        }: {
            nodes: { swingsLeft: number }[];
            scatterKey?: string;
        }) => ({
            ...fields,
            nodes: nodes.map(({ swingsLeft, ...node }) => ({
                ...node,
                health: swingsLeft * 3,
            })),
        }),
        //  Version 2 could keep a plucked resin sheen, a kind no tree
        //  carries now: its record goes, as its site went from the scatter.
        3: ({ nodes, ...fields }: { nodes: { kind: string }[] }) => ({
            ...fields,
            nodes: nodes.filter(({ kind }) => kind !== "resin-sheen"),
        }),
        //  Version 4 adds a part-harvested node's kept yield and richness,
        //  which a version-3 node lacks: its next stroke reads its dawn's.
        4: (state: { nodes: unknown[] }) => state,
        //  Version 4 could keep a rock, which gave stone: stone left the
        //  economy, and its record goes, as its site went from the scatter.
        5: ({ nodes, ...fields }: { nodes: { kind: string }[] }) => ({
            ...fields,
            nodes: nodes.filter(({ kind }) => kind !== "rock"),
        }),
        //  Version 5 could keep a relit cold lantern, a kind no site holds
        //  now: its record goes, as its site went from the scatter.
        6: ({ nodes, ...fields }: { nodes: { kind: string }[] }) => ({
            ...fields,
            nodes: nodes.filter(({ kind }) => kind !== "cold-lantern"),
        }),
        //  Version 6 could keep a glowing run, which left with resin: its
        //  record goes, as its site went from the scatter.
        7: ({ nodes, ...fields }: { nodes: { kind: string }[] }) => ({
            ...fields,
            nodes: nodes.filter(({ kind }) => kind !== "glowing-run"),
        }),
        //  Version 7 kept a part-harvested node's yield before its
        //  material took its unit, and its health in twelfths, from
        //  before a first tier took 8 swings. Its strokes had paid
        //  `readOldPaidYield`, which it keeps, so the rest of its take
        //  still comes.
        8: ({
            nodes,
            ...fields
        }: {
            nodes: { kind: NodeKind; health: number; keptYield?: number }[];
        }) => ({
            ...fields,
            nodes: nodes.map((node) => {
                const item = nodeGathers[node.kind].item;
                return {
                    ...node,
                    health: scaleStoredHealth(node.health),
                    ...(node.keptYield !== undefined && {
                        keptYield: scaleStoredCount(item, node.keptYield),
                        paidYield: scaleStoredCount(
                            item,
                            readOldPaidYield(
                                node.kind,
                                node.keptYield,
                                node.health,
                            ),
                        ),
                    }),
                };
            }),
        }),
    },
    schema: z.object({ nodes: z.array(savedNode) }),
    read: ({ world }) => {
        const states = world.get(NodeStatesTrait);
        const nodes: z.infer<typeof savedNode>[] = [];
        for (const [siteId, state] of states?.nodes ?? [])
            nodes.push({ siteId, ...state });
        return { nodes };
    },
    restore: ({ world, writer }, saved) => {
        const nodes = new Map<string, NodeState>();
        const seen = new Set<string>();
        for (const { siteId, ...kept } of saved.nodes) {
            //  A second record of one site is dropped, whatever the first
            //  holds: the first stands, even where it is whole.
            if (seen.has(siteId)) continue;
            seen.add(siteId);
            const state = clampState(kept);
            if (!isWhole(state)) nodes.set(siteId, state);
        }
        //  Checked against the scatter at the next step, which then writes
        //  each standing node's state from what passed.
        addOrSetTrait(writer, world, NodeStatesTrait, {
            checkedKey: "",
            nodes,
        });
    },
});

/** The kinds that fall when felled, the one list of them: the marked
 *  trees and the Deep's blackwood and heartwood, each the stand's own model
 *  that falls and leaves a stump. */
export const fellable: ReadonlySet<NodeKind> = new Set([
    NodeKind.MarkedTree,
    NodeKind.Blackwood,
    NodeKind.Heartwood,
]);

/** Whether a node of `kind` with `health` lies felled. */
export function isFelled(kind: NodeKind, health: number) {
    return fellable.has(kind) && health === 0;
}

/** Whether a node of `kind` with `health` has lost its solid: a felled
 *  trunk, or an ore or a sulfur rock broken down to its rubble. */
export function isSolidGone(kind: NodeKind, health: number) {
    return isFelled(kind, health) || (isMineralKind(kind) && health === 0);
}

/** A node's solid, as wide as its drawn trunk and as tall as its look, so
 *  the follow camera's sweep, a character and a shot stop at it rather
 *  than pass into it: a Deep trunk's, the solid of the premium trunk it
 *  stands as (`readNodeTrunk`), round the trunk's axis at the node's radius
 *  up to its top, or an ore or a sulfur rock's in the stage `health`
 *  stands it in (`readRockCollider`). A trigger once `isGone`, which stops
 *  nobody. None for a node with no body of its own, such as a marked tree,
 *  which the stand's own solid carries. */
export function readNodeCollider(
    site: Pick<PlacedSite, "kind" | "x" | "z" | "y" | "seat" | "rock">,
    isGone: boolean,
    health = isGone ? 0 : nodeHealth,
): ColliderDeclaration | undefined {
    if (isMineralKind(site.kind)) return readRockCollider(site, health, isGone);
    const radius = readDeepTrunkRadius(site.kind);
    if (radius === null) return undefined;
    const trunk = readNodeTrunk({
        kind: site.kind,
        x: site.x,
        z: site.z,
        radius,
    });
    const height = readStandHeight(trunk.name) * trunk.scale[1];
    //  From the trunk's seat, under the node's foot on a slope. A development
    //  error rather than a type: `PlacedSite` serves every kind, and only a
    //  Deep trunk has a seat, which `placeSite` and `listForestSites` set.
    if (site.seat === undefined)
        throw new Error(
            `The Deep trunk at ${site.x}, ${site.z} has no seat: place it with placeSite or listForestSites, which seat its trunk.`,
        );
    const drop = site.seat - site.y;
    return {
        shape: cylinder({ radius, height }),
        offset: [trunk.collider.x, drop + height / 2, trunk.collider.z],
        trigger: isGone,
    };
}

/** An ore or a sulfur rock's solid in the stage `health` stands it in: its
 *  stage's baked collision hull as the page draws the rock, about the
 *  node's foot, so a character, a shot and the camera meet the rock they
 *  see. A walk never steps up onto it: the last piece, about 0.43 m, and
 *  on a slope's high side the half-mined block, stand under the 0.6 m
 *  step a body walks up, and a pick strikes the stone only from beside it
 *  (`test/gathering/strikeStance.test.ts`). A spent rock's is its last
 *  piece's, a trigger that stops nobody, under rubble that hides nobody.
 *  `trigger` makes any stage one, as a renewed rock waits while a
 *  character stands in it. None for a site with no rock. */
export function readRockCollider(
    site: Pick<PlacedSite, "x" | "y" | "z" | "rock">,
    health: number,
    trigger: boolean,
): ColliderDeclaration | undefined {
    if (!site.rock) return undefined;
    const pose = readRockPose(site.rock, health);
    return {
        shape: convexHull({ points: readRockColliderPoints(pose, site) }),
        trigger: trigger || health === 0,
        //  A shot at it strikes stone, as the granite's did.
        surface: SurfaceType.Rock,
        characterStepUp: false,
    };
}

//  Each world's node entities by site, and each one's site by the entity,
//  kept by the spawn and the release in `nodeEntities.ts`, and by each
//  node's arrival and departure on a page, which spawns none of its own,
//  and read again from the world where a world has none yet, such as one
//  a checkpoint restored. By world, which goes with its world.
interface NodeIndex {
    bySite: Map<string, Entity>;
    sites: Map<Entity, string>;
}
const indexes = new WeakMap<World, NodeIndex>();
const nodes = createQuery(GatherNodeTrait);

/** `world`'s index, read from the world the first time. */
function readIndex(world: World): NodeIndex {
    const index = indexes.get(world);
    if (index) return index;
    const made: NodeIndex = { bySite: new Map(), sites: new Map() };
    readEach(world, nodes, ([node], entity) => {
        putNode(made, node.siteId, entity);
    });
    indexes.set(world, made);
    return made;
}

/** Puts `node` in `index` at `siteId`, out of the site it stood for
 *  before and in place of any other entity at `siteId`. */
function putNode(index: NodeIndex, siteId: string, node: Entity) {
    const was = index.sites.get(node);
    if (was !== undefined && was !== siteId && index.bySite.get(was) === node)
        index.bySite.delete(was);
    const last = index.bySite.get(siteId);
    if (last !== undefined && last !== node) index.sites.delete(last);
    index.bySite.set(siteId, node);
    index.sites.set(node, siteId);
}

/** `world`'s node entities by site, read from the world the first time. */
export function readNodeIndex(world: World): ReadonlyMap<string, Entity> {
    return readIndex(world).bySite;
}

/** Puts `node` in `world`'s index as the entity that stands for `siteId`,
 *  out of any site it stood for before and in place of any other. */
export function indexNode(world: World, siteId: string, node: Entity) {
    putNode(readIndex(world), siteId, node);
}

/** Reads `world`'s index from the world again at its next read: for a
 *  room's dawn and its restore's settle, after a checkpoint's restore or
 *  a transaction's undo may have brought back nodes with no listener. */
export function invalidateNodeIndex(world: World) {
    indexes.delete(world);
}

/** Takes `node` out of `world`'s index, leaving its site to another
 *  entity that has taken it since. */
export function unindexNode(world: World, node: Entity) {
    const index = indexes.get(world);
    const siteId = index?.sites.get(node);
    if (!index || siteId === undefined) return;
    index.sites.delete(node);
    if (index.bySite.get(siteId) === node) index.bySite.delete(siteId);
}

/** Puts `node`, a node entity that arrived in `world`, such as one the
 *  room's stream brings a page, in the world's index where it keeps one. */
export function indexArrivedNode(world: World, node: Entity) {
    const siteId = node.get(GatherNodeTrait)?.siteId;
    if (siteId && indexes.has(world)) indexNode(world, siteId, node);
}

/** The entity that stands for the node at `site` in `world`, read from
 *  the world itself where the index holds none, and indexed then: for the
 *  room's spawn, which must never stand a second entity for a site. A
 *  checkpoint's restore into a world that keeps its index adds its nodes
 *  with no listener, so the index can miss one. */
export function findStandingNode(
    world: World,
    site: string,
): Entity | undefined {
    const indexed = findNodeEntity(world, site);
    if (indexed) return indexed;
    let found: Entity | undefined;
    readEach(world, nodes, ([node], entity) => {
        if (node.siteId === site) found = entity;
    });
    if (found) indexNode(world, site, found);
    return found;
}

/** The entity that stands for the node at `site` in `world`, or undefined
 *  where it stands as data alone. */
export function findNodeEntity(world: World, site: string): Entity | undefined {
    const entity = readIndex(world).bySite.get(site);
    if (!entity) return undefined;
    if (entity.isAlive() && entity.get(GatherNodeTrait)?.siteId === site)
        return entity;
    unindexNode(world, entity);
    return undefined;
}

/** Writes `state` on a node's entity, and turns a Deep trunk's solid to a
 *  trigger as it falls and back as it stands. */
function writeNodeEntity(writer: Authority, entity: Entity, state: NodeState) {
    const record = entity.get(GatherNodeTrait);
    if (!record) return;
    const keptYield = state.keptYield ?? 0;
    const paidYield = state.paidYield ?? 0;
    if (
        record.health === state.health &&
        record.dawnsLeft === state.dawnsLeft &&
        record.keptYield === keptYield &&
        record.paidYield === paidYield
    )
        return;
    const wasDown = isSolidGone(record.kind, record.health);
    setTrait(writer, entity, GatherNodeTrait, {
        ...record,
        health: state.health,
        dawnsLeft: state.dawnsLeft,
        keptYield,
        paidYield,
    });
    const isDown = isSolidGone(record.kind, state.health);
    //  A rock's solid follows its stage, which `settleRockSolids` sets.
    if (
        wasDown !== isDown &&
        hasNodeSolid(record.kind) &&
        !isMineralKind(record.kind)
    )
        setCollider(writer, entity, { trigger: isDown });
}

/** Sets what the node `node` stands for has left: in the world's states,
 *  where a whole one leaves them, and on the entity. The one writer of a
 *  node's state. */
export function writeNodeState(
    writer: Authority,
    world: World,
    node: Entity,
    left: Pick<
        NodeState,
        "health" | "dawnsLeft" | "keptYield" | "paidYield" | "isKeptRich"
    >,
) {
    const record = node.get(GatherNodeTrait);
    if (!record) return;
    if (record.siteId === "")
        throw new Error(
            "A gathering node holds no site: make node entities through the scatter, which `GatheringNodes` and `GatherSitesTrait` place, so a struck node's state outlives its entity.",
        );
    const state: NodeState = {
        kind: record.kind,
        health: left.health,
        dawnsLeft: left.dawnsLeft,
    };
    //  Kept while the harvest is under way; a spent node starts afresh.
    if (
        left.keptYield !== undefined &&
        left.keptYield > 0 &&
        isUnderWay(left.health)
    ) {
        state.keptYield = left.keptYield;
        if (left.paidYield) state.paidYield = left.paidYield;
        if (left.isKeptRich !== undefined) state.isKeptRich = left.isKeptRich;
    }
    //  A kind the clock renews keeps the second it was spent, its first.
    if (nodeGathers[record.kind].isRenewedByClock && left.health === 0)
        state.spentAtSeconds =
            world.get(NodeStatesTrait)?.nodes.get(record.siteId)
                ?.spentAtSeconds ?? readUnixSeconds(world);
    if (writeSiteState(writer, world, record.siteId, state))
        settleLedgers(writer, world);
    writeNodeEntity(writer, node, state);
}

//  Each world's struck nodes as this module holds them, the same map the
//  world's `NodeStatesTrait` holds, written in place: a copy a hit would
//  cost a copy of every struck node. By world, which goes with its world.
const ownedStates = new WeakMap<World, Map<string, NodeState>>();

/** The map of `world`'s struck nodes this module writes in place: the
 *  trait's own, or, where the trait holds another, such as one a
 *  checkpoint or a save restored, a copy set on the trait in its place. */
function requireOwnedStates(
    writer: Authority,
    world: World,
): Map<string, NodeState> {
    const states = world.get(NodeStatesTrait);
    const owned = ownedStates.get(world);
    if (owned && owned === states?.nodes) return owned;
    const made = new Map(states?.nodes ?? []);
    ownedStates.set(world, made);
    addOrSetTrait(writer, world, NodeStatesTrait, {
        checkedKey: states?.checkedKey ?? "",
        nodes: made,
    });
    return made;
}

/** Settles `world`'s node states on the scatter keyed `scatterKey`, once
 *  each time the states or the scatter change: each state whose site
 *  `findSiteKind` does not know, or knows as another kind, is dropped, so
 *  a map edit keeps every node whose site stayed, and no node inherits
 *  another's state. Answers whether anything was settled. */
export function settleNodeStates(
    writer: Authority,
    world: World,
    scatterKey: string,
    findSiteKind: (siteId: string) => NodeKind | undefined,
): boolean {
    const held = world.get(NodeStatesTrait);
    if (held?.checkedKey === scatterKey) return false;
    const states = requireOwnedStates(writer, world);
    for (const [siteId, state] of states)
        if (findSiteKind(siteId) !== state.kind) states.delete(siteId);
    setTrait(writer, world, NodeStatesTrait, {
        checkedKey: scatterKey,
        nodes: states,
    });
    //  Each node standing takes the state that passed, or whole, read
    //  from the world rather than the index, which a restore into the same
    //  world leaves short of the nodes it brought back.
    const standing: [Entity, string, NodeKind][] = [];
    readEach(world, nodes, ([node], entity) => {
        standing.push([entity, node.siteId, node.kind]);
    });
    for (const [entity, siteId, kind] of standing)
        writeNodeEntity(writer, entity, readNodeState(world, siteId, kind));
    //  A record a restart restored may hold a node a dawn renewed while the
    //  room was closed.
    invalidateNodeIndex(world);
    renewByClock(writer, world, false);
    settleLedgers(writer, world);
    return true;
}

/** Sets the state of the node at `site` in the world's states alone.
 *  Answers whether the site joined or left a ledger, such as a tree that
 *  fell or a rock renewed, which the caller settles the ledgers for. */
function writeSiteState(
    writer: Authority,
    world: World,
    site: string,
    state: NodeState,
): boolean {
    const states = requireOwnedStates(writer, world);
    const before = states.get(site);
    if (isWhole(state)) states.delete(site);
    else states.set(site, state);
    return ledgers.some(
        (ledger) => ledger.isListed(before) !== ledger.isListed(state),
    );
}

/** On the world: whether the night's clock stood in its dawn at the
 *  last step, so a step sees the dawn come, and the Unix seconds that
 *  dawn ends at. */
export const GatheringDayTrait = defineTrait(
    "gatheringDay",
    { wasDawn: false, dawnEndsAtSeconds: 0 },
    { reach: Reach.Authority, types: { dawnEndsAtSeconds: "float64" } },
);

/** The world's dawn in the world's record, so a room that closes and opens
 *  again inside one dawn counts it once, and one that opens in a later
 *  dawn counts that one. */
export const gatheringDaySave = defineSave({
    scopes: ["world"],
    version: 1,
    schema: z.object({
        wasDawn: z.boolean(),
        dawnEndsAtSeconds: z.number(),
    }),
    read: ({ world }) => {
        const day = world.get(GatheringDayTrait);
        return {
            wasDawn: day?.wasDawn ?? false,
            dawnEndsAtSeconds: day?.dawnEndsAtSeconds ?? 0,
        };
    },
    restore: ({ world, writer }, saved) =>
        addOrSetTrait(writer, world, GatheringDayTrait, {
            //  A dawn that ended while the room was closed is not this one.
            wasDawn:
                saved.wasDawn &&
                readUnixSeconds(world) < saved.dawnEndsAtSeconds,
            dawnEndsAtSeconds: saved.dawnEndsAtSeconds,
        }),
});

/** Whether the world's night clock stands in its dawn: false where the
 *  world keeps no clock, such as a scene with no Landscape. */
export function isDawn(world: World): boolean {
    return readNightClock(world)?.phase === NightPhase.Dawn;
}

//  Scratch, written in place each dawn.
const renewing: [string, NodeState][] = [];

/** Whether the site of id `siteId` lies on one of `clearings`, a planted
 *  home's land, read from its place in `world`'s scatter, or from the
 *  place its id holds where the scatter holds no such site. */
function isClaimedSite(
    world: World,
    siteId: string,
    clearings: readonly Clearing[],
) {
    if (clearings.length === 0) return false;
    const scatter = readWorldScatter(world);
    const index = scatter?.indexById.get(siteId);
    const place =
        index === undefined ? readSitePlace(siteId) : scatter!.sites[index];
    return place !== null && isInClearing(place.x, place.z, clearings);
}

//  Each world's home lands at its last step, so the step a home packs
//  finds the land it left. By world, which goes with its world.
const heldClearings = new WeakMap<World, readonly Clearing[]>();

/** Holds every node a packed home's land cleared until the first dawn
 *  after: a whole or a worked one is written spent, so that dawn renews it
 *  as it renews one the home kept spent, and every spent one on the land,
 *  a felled large tree's and a clock-renewed one's included, renews at
 *  that dawn, and not before. A home packed on the dawn's own tick gives
 *  its land back at that dawn. A kind that never renews keeps its state.
 *  The room's step, once a step, `isDawnTick` whether it is the step the
 *  dawn comes on.
 *  ponytail: a home packed in a room's first step after a restart, before
 *  this has seen its land, gives its nodes back at once; the pack writing
 *  the release in its own record lifts it. */
function holdPackedClaims(
    writer: Authority,
    world: World,
    isDawnTick: boolean,
) {
    const before = heldClearings.get(world);
    //  A quiet step, the lands as they stood: a scan of the lanterns alone.
    if (before && isEachHomeClearing(world, before)) return;
    const clearings = readHomeClearings(world);
    heldClearings.set(world, clearings);
    if (!before || before.length === 0) return;
    const isSame = (a: Clearing, b: Clearing) =>
        a.x === b.x && a.z === b.z && a.radius === b.radius;
    const packed = before.filter(
        (land) => !clearings.some((kept) => isSame(land, kept)),
    );
    if (packed.length === 0) return;
    const scatter = readWorldScatter(world);
    if (!scatter) return;
    const now = readUnixSeconds(world);
    let isListChanged = false;
    for (const site of scatter.sites) {
        const gather = nodeGathers[site.kind];
        if (
            !isInClearing(site.x, site.z, packed) ||
            isInClearing(site.x, site.z, clearings)
        )
            continue;
        const held = readNodeState(world, site.id, site.kind);
        //  A whole large tree stood on the land and stands on.
        if (held.health !== 0 && !isClearedSite(site, packed)) continue;
        let state: NodeState;
        if (gather.isRenewedByClock && !isDawnTick)
            //  Spent from now, a second the clock reads across a room
            //  closed over the dawn too.
            state = {
                kind: site.kind,
                health: 0,
                dawnsLeft: 1,
                spentAtSeconds: now,
            };
        else {
            //  One dawn to wait, which the count on the dawn's own tick
            //  ends for every kind at once.
            if (
                held.health === 0 &&
                held.dawnsLeft <= 1 &&
                held.spentAtSeconds === undefined
            )
                continue;
            state = { kind: site.kind, health: 0, dawnsLeft: 1 };
        }
        if (writeSiteState(writer, world, site.id, state)) isListChanged = true;
        const entity = findNodeEntity(world, site.id);
        if (entity) writeNodeEntity(writer, entity, state);
    }
    if (isListChanged) settleLedgers(writer, world);
}

/** Sees the dawn come, `isDawnNow` this step's read of the clock, and
 *  counts it on every spent node: the room's step, once a step. */
export function renewAtDawn(
    writer: Authority,
    world: World,
    isDawnNow: boolean,
) {
    const day = world.get(GatheringDayTrait);
    holdPackedClaims(
        writer,
        world,
        isDawnNow && day !== undefined && !day.wasDawn,
    );
    if (!day || isDawnNow === day.wasDawn) return;
    const left = isDawnNow ? (readNightClock(world)?.phaseSecondsLeft ?? 0) : 0;
    setTrait(writer, world, GatheringDayTrait, {
        wasDawn: isDawnNow,
        dawnEndsAtSeconds: isDawnNow
            ? readUnixSeconds(world) + left
            : day.dawnEndsAtSeconds,
    });
    if (isDawnNow) {
        //  Once a dawn, so each node standing takes its renewal.
        invalidateNodeIndex(world);
        countDawn(writer, world);
        renewByClock(writer, world, true);
    }
}

/** Makes whole each spent node of a kind the clock renews whose dawn has
 *  come: at a dawn the room sees, every one spent before it; after a
 *  restore, every one whose next dawn on the wall clock after it was spent
 *  has passed, so one spent before a room closed is whole once it opens
 *  past that dawn. */
export function renewByClock(
    writer: Authority,
    world: World,
    isDawnSeen: boolean,
) {
    const now = readUnixSeconds(world);
    let isListChanged = false;
    const clearings = readHomeClearings(world);
    renewing.length = 0;
    for (const entry of world.get(NodeStatesTrait)?.nodes ?? []) {
        const spentAt = entry[1].spentAtSeconds;
        if (spentAt === undefined) continue;
        //  Nothing grows back on a planted claim: it stays spent, and the
        //  first dawn after its home packs renews it.
        if (isClaimedSite(world, entry[0], clearings)) continue;
        if (isDawnSeen ? spentAt < now : readNextDawnSeconds(spentAt) <= now)
            renewing.push(entry);
    }
    for (const [site, node] of renewing) {
        const state = {
            kind: node.kind,
            health: nodeHealth,
            dawnsLeft: 0,
        };
        if (writeSiteState(writer, world, site, state)) isListChanged = true;
        const entity = findNodeEntity(world, site);
        if (entity) writeNodeEntity(writer, entity, state);
    }
    if (isListChanged) settleLedgers(writer, world);
}

/** Counts one dawn on every node that is not whole, standing or not: a
 *  spent one counts down its dawns and is whole again at its last, and,
 *  while `isStruckWholeAtDawn`, one struck and left short of spent is
 *  whole at once. */
function countDawn(writer: Authority, world: World) {
    let isListChanged = false;
    const clearings = readHomeClearings(world);
    renewing.length = 0;
    for (const entry of world.get(NodeStatesTrait)?.nodes ?? [])
        renewing.push(entry);
    for (const [site, node] of renewing) {
        //  One the clock renews is read from it, not counted. A record kept
        //  before its kind took the clock holds no spent second, and counts
        //  its dawns.
        if (node.spentAtSeconds !== undefined) continue;
        //  A node struck short of spent keeps its swings unless a dawn
        //  makes it whole.
        if (node.health > 0 && !isStruckWholeAtDawn) continue;
        //  Nothing grows back on a planted claim: a spent node there waits
        //  one dawn short of whole, so the dawn after its home packs renews
        //  it.
        const isClaimed =
            node.health === 0 && isClaimedSite(world, site, clearings);
        const dawnsLeft = isClaimed
            ? 1
            : node.health > 0
              ? 0
              : Math.max(node.dawnsLeft - 1, 0);
        const state = {
            kind: node.kind,
            dawnsLeft,
            health: dawnsLeft === 0 ? nodeHealth : 0,
        };
        if (writeSiteState(writer, world, site, state)) isListChanged = true;
        const entity = findNodeEntity(world, site);
        if (entity) writeNodeEntity(writer, entity, state);
    }
    //  Once for the dawn, whatever the count of nodes it made whole.
    if (isListChanged) settleLedgers(writer, world);
}

/** What the node at `site` gives in all, before a rich node's times: a
 *  site override, the depth or a tree's size, then the kind's default. */
export function readSiteYield(
    site: Pick<PlacedSite, "kind" | "baseYield" | "struckFirst" | "x" | "z">,
): number {
    return (
        site.baseYield ??
        readBandYield(site.kind, readBand(site.x, site.z)) ??
        site.struckFirst?.yield ??
        nodeGathers[site.kind].yield
    );
}
