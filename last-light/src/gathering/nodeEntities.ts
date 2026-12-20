import {
    addOrSetTrait,
    addTrait,
    ControlledTrait,
    createQuery,
    defineTargetRule,
    defineTrait,
    Reach,
    destroy,
    InteractTrait,
    isEvery,
    readCharacterCapsule,
    readEach,
    readTickIndex,
    removeTrait,
    spawn,
    TransformTrait,
    ViewTargetTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { interestRadius } from "../room";
import { roomCadences } from "../rules/roomCadences";
import {
    findNodeEntity,
    findStandingNode,
    GatherNodeTrait,
    GatheringDayTrait,
    isSolidGone,
    NodeStatesTrait,
    isWhole,
    indexNode,
    invalidateNodeIndex,
    readNodeState,
    readNodeCollider,
    renewAtDawn,
    settleNodeStates,
    unindexNode,
    type NodeState,
} from "./nodes";
import {
    hasNodeSolid,
    readNodeInteractRadius,
    type PlacedSite,
} from "./forestSites";
import { isMineralKind } from "./rockPoses";
import { isRockOccupied, readStandingHealth } from "./rockSolids";
import { GatherRefusal, GatherTrait } from "./gather";
import { nodeGathers, nodeHealth, type NodeKind } from "./resources";
import {
    isClearedOn,
    isClearedSite,
    isEachHomeClearing,
    readHomeClearings,
    type Clearing,
} from "./clearing";
import {
    collectSitesNear,
    createSiteGrid,
    findSite,
    indexSiteCells,
    readRuleScatter,
    readWorldScatter,
    scatterCellSize,
    type NodeScatter,
} from "./scatter";
import { isStrikeInReach } from "./strike";
import {
    collectRing,
    createRingCache,
    type Ring,
    type RingCache,
    type RingOrigin,
} from "./ringSites";

//  A node stands as an entity only near a player: the room's step spawns
//  one for each site near an entity a player controls and destroys it once
//  every one is past, as Unreal's instanced actors hydrate round players.
//  A first-strike tree stands as an entity only once struck or within a
//  stride of a player, since each fells and most are never touched: near
//  enough to swing at, it stands so a swing there names it.
//  Its state lives in `NodeStatesTrait` either way, so a destroyed node
//  loses nothing. A strike names its node by site, so a node within the
//  striker's reach that does not stand yet is spawned in the same step.
//  Distant work follows cell order and reads the same saved node states.

/** Metres from a character within which a whole node holds its Interact:
 *  each costs the room an overlap a step. */
export const promptRadius = 10;
/** Metres from an entity a player controls within which a whole node with
 *  no solid stands, and past which it goes: its Interact and the page's
 *  aim are all it stands for, and the page draws its look from the
 *  scatter. The prompt's 10 m and a sprint's 2.3 m between two passes. */
export const nearSpawnRadius = 15;
export const nearDestroyRadius = 25;
/** Metres within which a struck node, or one that stands as a solid, a
 *  Deep trunk, stands, and past which it goes: the interest radius, which
 *  a gun's range keeps to, and a quarter more, so a page within sight of a
 *  stump or a trunk holds its entity and a shot meets the trunk. */
export const farSpawnRadius = interestRadius * 1.25;
export const farDestroyRadius = interestRadius * 1.5;
/** Metres from an entity a player controls within which a first-strike
 *  tree stands whole before any strike, so a click finds it where the axe
 *  reaches it: a trunk takes one within about 1.95 m of its axis, and
 *  a sprint covers 2.3 m between two passes. Past the destroy radius a
 *  whole one that no swing names goes again. */
export const aimSpawnRadius = 4.5;
export const aimDestroyRadius = 6;
/** Seconds between two passes that spawn and destroy nodes; a join
 *  passes at once. A node a strike needs sooner, as just after a
 *  teleport, the strike spawns. */
export const nodePassSeconds = roomCadences.spawnNodesNear.periodSeconds;
/** Metres past a site's reach, from the striker's feet, within which a
 *  strike may spawn its node: more than the room's press slack and a
 *  standing body's height, so it never refuses what the room's own reach
 *  takes, and a click from a page spawns no node it could not reach. The
 *  room's reach, which `swingAt` reads from the node's Interact, decides. */
export const strikeSlack = 4;

const controlled = createQuery(ControlledTrait, TransformTrait);
const viewers = createQuery(ViewTargetTrait);
const nodes = createQuery(GatherNodeTrait);
const gatherers = createQuery(GatherTrait);

//  Scratch, written in place each step.
//  Each with the entity standing there, which keys its ring's kept sites.
const players: RingOrigin[] = [];
let nearKept = new Set<number>();
let farKept = new Set<number>();
let nearSpawned = new Set<number>();
let aimKept = new Set<number>();
let aimSpawned = new Set<number>();
let farSpawned = new Set<number>();
let struckKept = new Set<number>();
let struckSpawned = new Set<number>();
const struck: number[] = [];
const struckGrid = createSiteGrid();
const visited: Entity[] = [];
const visitedSites: number[] = [];
const visitedReaches: NodeRetentionKind[] = [];

/** The radius that keeps a standing node. */
enum NodeRetentionKind {
    Near = "near",
    Solid = "solid",
    Struck = "struck",
}
/** The sites the radius `kind` keeps this pass. */
function readKeptBy(kind: NodeRetentionKind): ReadonlySet<number> {
    if (kind === NodeRetentionKind.Near) return nearKept;
    if (kind === NodeRetentionKind.Solid) return farKept;
    return struckKept;
}
const destroyed: Entity[] = [];
let standing = new Set<string>();
/** The nodes a swing holds now, for a pass. */
let swungAt = new Set<Entity>();
const toSpawn: number[] = [];
const toRemove: number[] = [];
let oldRemovalSlots = new Map<string, number>();
let prompted = new Set<number>();
const promptChanges: Entity[] = [];

/** The last origins and the pending distant work. A checkpoint keeps the
 *  original due ticks and the positions used to detect a jump. */
export const NodeOriginsTrait = defineTrait(
    "gatherNodeOrigins",
    { originsHash: 0, batch: (): NodeBatch | null => null },
    { reach: Reach.Authority },
);

/** Puts into `players` where each origin of a page's interest stands:
 *  each entity a player controls, and each player's view target, such as
 *  another player watched, so the room holds what every page is sent.
 *  Answers a hash of the origins' entities, in the order read. */
function readPlayers(step: AuthoritativeStep): number {
    let count = 0;
    let hash = 0x811c9dc5;
    const note = (entity: Entity, x: number, z: number) => {
        const at = (players[count] ??= { x: 0, z: 0, key: entity });
        at.x = x;
        at.z = z;
        at.key = entity;
        count++;
        //  Its number and its generation, so a slot reused in one step by
        //  another entity reads as a new origin.
        hash = Math.imul(hash ^ entity.id(), 0x01000193);
        hash = Math.imul(hash ^ entity.generation(), 0x01000193);
    };
    readEach(step.world, controlled, ([, transform], entity) =>
        note(entity, transform.position.x, transform.position.z),
    );
    readEach(step.world, viewers, ([view]) => {
        const at = view.entity?.get(TransformTrait)?.position;
        if (view.entity && at) note(view.entity, at.x, at.z);
    });
    players.length = count;
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
}

/** Whether a node of `kind` in `state` stands to the far radius: a struck
 *  one, whose look a page reads from its entity, or one that stands a
 *  solid, a Deep trunk or a rock, which stops a shot. */
function isFar(kind: NodeKind, state: Pick<NodeState, "health" | "dawnsLeft">) {
    return (
        hasNodeSolid(kind) || state.health < nodeHealth || state.dawnsLeft > 0
    );
}

/** Spawns the entity of `site`, with its state, its solid and, where
 *  `isPrompted`, its Interact. A rock's solid stands as a trigger while a
 *  character stands inside it, as `settleRockSolids` holds a renewed one. */
function spawnNode(
    step: AuthoritativeStep,
    site: PlacedSite,
    isPrompted: boolean,
): Entity {
    const state = readNodeState(step.world, site.id, site.kind);
    //  A rock on a home's land stands whole, as cover.
    const health = isMineralKind(site.kind)
        ? readStandingHealth(site, state.health, readHomeClearings(step.world))
        : state.health;
    const isGone =
        isSolidGone(site.kind, health) ||
        (isMineralKind(site.kind) && isRockOccupied(step.world, site, health));
    const entity = spawn(step, {
        position: [site.x, site.y, site.z],
        collider: readNodeCollider(site, isGone, health),
        traits: [
            GatherNodeTrait({
                siteId: site.id,
                kind: site.kind,
                health: state.health,
                dawnsLeft: state.dawnsLeft,
                reach: site.reach,
                keptYield: state.keptYield ?? 0,
                paidYield: state.paidYield ?? 0,
            }),
        ],
    });
    if (isPrompted && state.health > 0) addPrompt(step, entity, site);
    indexNode(step.world, site.id, entity);
    return entity;
}

interface Origin {
    x: number;
    z: number;
}

interface NodeChanges {
    readonly spawns: readonly string[];
    readonly removals: readonly string[];
}

interface NodeBatch {
    readonly scatterKey: string;
    readonly firstTick: number;
    readonly origins: readonly Origin[];
    readonly changes: readonly NodeChanges[];
}

interface NodePass {
    batch: NodeBatch | null;
    clearings: Clearing[];
}

//  What a pass collects round each origin from the scatter's own cells:
//  every site to the near radii, and the solids to the far radii.
const nearRing: Ring = {
    cells: "all",
    radii: [
        { radius: nearDestroyRadius, into: nearKept },
        { radius: nearSpawnRadius, into: nearSpawned },
        { radius: promptRadius, into: prompted },
        { radius: aimDestroyRadius, into: aimKept },
        { radius: aimSpawnRadius, into: aimSpawned },
    ],
};
const solidRing: Ring = {
    cells: "solid",
    radii: [
        { radius: farDestroyRadius, into: farKept },
        { radius: farSpawnRadius, into: farSpawned },
    ],
};
/** Gives each ring's radii, and the struck sites, new sets for this pass.
 *  A set emptied in place once it is old takes its new table in the old
 *  generation, which only a full collection frees. */
function takeRingSets() {
    nearKept = new Set();
    nearSpawned = new Set();
    prompted = new Set();
    aimKept = new Set();
    aimSpawned = new Set();
    farKept = new Set();
    farSpawned = new Set();
    struckKept = new Set();
    struckSpawned = new Set();
    const [nearDestroy, nearSpawn, prompt, aimDestroy, aimSpawn] =
        nearRing.radii;
    nearDestroy.into = nearKept;
    nearSpawn.into = nearSpawned;
    prompt.into = prompted;
    aimDestroy.into = aimKept;
    aimSpawn.into = aimSpawned;
    const [farDestroy, farSpawn] = solidRing.radii;
    farDestroy.into = farKept;
    farSpawn.into = farSpawned;
}
// oxlint-disable-next-line replay/module-state -- kept sites only narrow which cells a pass reads; its answer is the sweep's.
const ringCaches = new WeakMap<World, RingCache>();

/** Drops `world`'s kept sites, so its next node pass sweeps the cells
 *  round every origin, as a restore's first pass does. */
export function forgetNodeRings(world: World) {
    ringCaches.delete(world);
}

// The queue itself lives on the world. The cache detects a restore that
// replaces it and holds the clearings the queue checks before each change.
const nodePasses = new WeakMap<World, NodePass>();

/** Distant work from one pass, distributed across five ticks. */
// oxlint-disable-next-line engine/tick-count -- bounds the work per step at every tick rate.
const distantPassTicks = 5;
/** A full pass has room for the distance a sprint covers between passes.
 *  A larger jump makes queued nodes recheck their distance at once. */
const originJump = 2.5;
/** A gun's muzzle stands ahead of its character's feet. */
const muzzleAllowance = 2;

function readNodePass(world: World, batch: NodeBatch | null) {
    let pass = nodePasses.get(world);
    if (!pass) {
        pass = { batch, clearings: [] };
        // oxlint-disable-next-line replay/module-state -- the checkpoint owns the batch and the clearings are checked before use.
        nodePasses.set(world, pass);
        if (batch) invalidateNodeIndex(world);
    } else if (pass.batch !== batch) {
        pass.batch = batch;
        invalidateNodeIndex(world);
    }
    return pass;
}

function writeNodePass(
    step: AuthoritativeStep,
    pass: NodePass,
    originsHash: number,
    batch: NodeBatch,
) {
    addOrSetTrait(step, step.world, NodeOriginsTrait, { originsHash, batch });
    pass.batch = step.world.get(NodeOriginsTrait)?.batch ?? null;
}

/** Serves nearby nodes on the pass and budgets distant entity changes
 *  over five ticks. A jump can bring already queued nodes into range. */
export function spawnNodesNear(step: AuthoritativeStep) {
    const scatter = readWorldScatter(step.world);
    if (!scatter) return;
    const isNewScatter = settleNodeStates(
        step,
        step.world,
        scatter.key,
        (siteId) => findSite(scatter, siteId)?.kind,
    );
    const originsHash = readPlayers(step);
    const held = step.world.get(NodeOriginsTrait);
    const pass = readNodePass(step.world, held?.batch ?? null);
    const tick = readTickIndex(step.tick);
    let batch = pass.batch;
    if (
        isNewScatter ||
        held?.originsHash !== originsHash ||
        (batch !== null && batch.scatterKey !== scatter.key) ||
        isEvery(step, nodePassSeconds, roomCadences.spawnNodesNear)
    ) {
        refreshClearings(step.world, pass);
        batch = passNodes(step, scatter, pass.clearings, tick, batch);
        writeNodePass(step, pass, originsHash, batch);
        holdPrompts(step, scatter);
    } else if (
        batch &&
        // oxlint-disable-next-line engine/tick-count -- the batch is indexed by step.
        tick < batch.firstTick + batch.changes.length
    ) {
        refreshClearings(step.world, pass);
        if (didOriginsJump(batch.origins)) {
            promoteNearbyNodes(step, scatter, pass.clearings, batch, tick);
            batch = { ...batch, origins: copyOrigins() };
            writeNodePass(step, pass, originsHash, batch);
        }
    }
    // oxlint-disable-next-line engine/tick-count -- this is an array index into the checkpointed batch.
    const due = batch?.changes[tick - batch.firstTick];
    if (due) keepDistantNodes(step, scatter, pass.clearings, due);
}

function didOriginsJump(before: readonly Origin[]) {
    if (players.length !== before.length) return true;
    for (let index = 0; index < players.length; index++) {
        const dx = players[index].x - before[index].x;
        const dz = players[index].z - before[index].z;
        if (dx * dx + dz * dz > originJump * originJump) return true;
    }
    return false;
}

function copyOrigins() {
    return players.map(({ x, z }) => ({ x, z }));
}

function refreshClearings(world: World, pass: NodePass) {
    if (!isEachHomeClearing(world, pass.clearings))
        pass.clearings = readHomeClearings(world);
}

function isNearOrigin(site: PlacedSite, radius: number): boolean {
    const squared = radius * radius;
    for (const { x, z } of players) {
        const dx = site.x - x;
        const dz = site.z - z;
        if (dx * dx + dz * dz <= squared) return true;
    }
    return false;
}

/** Near enough to use now or before a second pass. The covered distance
 *  includes the solid's extent, the muzzle, and movement between checks. */
function needsNodeNow(site: PlacedSite) {
    return isNearOrigin(
        site,
        hasNodeSolid(site.kind)
            ? interestRadius +
                  readNodeInteractRadius(site) +
                  muzzleAllowance +
                  originJump
            : interestRadius + originJump,
    );
}

function discardNode(step: AuthoritativeStep, node: Entity) {
    unindexNode(step.world, node);
    destroy(step, node);
}

function readSwungAt(world: World) {
    swungAt = new Set();
    readEach(world, gatherers, ([gather]) => {
        if (gather.node) swungAt.add(gather.node);
    });
}

//  The far radius holds only the nodes that stand a solid and the struck
//  nodes, so a pass collects each from cells of its own, the solids' kept with the
//  scatter and the struck ones' made each pass from the world's states,
//  rather than every site within the far radius of every player.
function passNodes(
    step: AuthoritativeStep,
    scatter: NodeScatter,
    clearings: readonly Clearing[],
    tick: number,
    previous: NodeBatch | null,
): NodeBatch {
    const changes = Array.from({ length: distantPassTicks }, () => ({
        spawns: [] as string[],
        removals: [] as string[],
    }));
    const held = previous?.scatterKey === scatter.key ? previous : null;
    oldRemovalSlots = new Map();
    if (held) {
        for (
            let slot = tick - held.firstTick;
            slot < held.changes.length;
            slot++
        )
            for (const siteId of held.changes[slot].removals)
                oldRemovalSlots.set(siteId, held.firstTick + slot - tick);
    }
    let rings = ringCaches.get(step.world);
    if (!rings) ringCaches.set(step.world, (rings = createRingCache()));
    takeRingSets();
    collectRing(rings, scatter, players, nearRing);
    collectRing(rings, scatter, players, solidRing);
    //  Each standing node in the walk's order, with its site, or -1 for
    //  one the scatter no longer places, which goes too, and the radius
    //  that keeps it.
    visited.length = 0;
    visitedSites.length = 0;
    visitedReaches.length = 0;
    struck.length = 0;
    readEach(step.world, nodes, ([node], entity) => {
        const siteIndex = scatter.indexById.get(node.siteId) ?? -1;
        const reach = !isFar(node.kind, node)
            ? NodeRetentionKind.Near
            : siteIndex >= 0 && !hasNodeSolid(scatter.sites[siteIndex].kind)
              ? NodeRetentionKind.Struck
              : NodeRetentionKind.Solid;
        visited.push(entity);
        visitedSites.push(siteIndex);
        visitedReaches.push(reach);
        if (siteIndex >= 0 && reach === NodeRetentionKind.Struck)
            struck.push(siteIndex);
    });
    collectSitesNear(
        scatter,
        players,
        farDestroyRadius,
        struckKept,
        indexSiteCells(scatter, struck, struckGrid),
    );
    destroyed.length = 0;
    standing = new Set();
    toRemove.length = 0;
    readSwungAt(step.world);
    for (let at = 0; at < visited.length; at++) {
        const siteIndex = visitedSites[at];
        const site = siteIndex >= 0 ? scatter.sites[siteIndex] : undefined;
        //  A tree struck before a home cleared its land goes with it, and
        //  a whole first-strike tree no swing names stands as no entity
        //  once every player is past its stride.
        const kept =
            site !== undefined &&
            readKeptBy(visitedReaches[at]).has(siteIndex) &&
            !isGoneWithLand(site, clearings) &&
            (aimKept.has(siteIndex) ||
                !canDiscardUnstruckNode(step, site, visited[at]));
        if (kept) standing.add(site.id);
        else if (!site || needsNodeNow(site)) destroyed.push(visited[at]);
        else {
            standing.add(site.id);
            const slot = oldRemovalSlots.get(site.id);
            if (slot === undefined) toRemove.push(siteIndex);
            else changes[slot].removals.push(site.id);
        }
    }
    for (const entity of destroyed) discardNode(step, entity);
    if (held) {
        for (
            let slot = tick - held.firstTick;
            slot < held.changes.length;
            slot++
        ) {
            for (const siteId of held.changes[slot].spawns) {
                const siteIndex = scatter.indexById.get(siteId);
                if (siteIndex === undefined || standing.has(siteId)) continue;
                const site = scatter.sites[siteIndex];
                const state = readNodeState(step.world, siteId, site.kind);
                const isKept =
                    site.struckFirst && isWhole(state)
                        ? aimKept.has(siteIndex)
                        : hasNodeSolid(site.kind)
                          ? farKept.has(siteIndex)
                          : isFar(site.kind, state)
                            ? isNearOrigin(site, farDestroyRadius)
                            : nearKept.has(siteIndex);
                if (!isKept || isGoneWithLand(site, clearings)) continue;
                if (needsNodeNow(site))
                    spawnNode(step, site, prompted.has(siteIndex));
                else changes[held.firstTick + slot - tick].spawns.push(siteId);
                standing.add(siteId);
            }
        }
    }
    //  The struck nodes that are no trunk, from the world's states.
    struck.length = 0;
    for (const [siteId, state] of step.world.get(NodeStatesTrait)?.nodes ??
        []) {
        const siteIndex = scatter.indexById.get(siteId);
        if (siteIndex === undefined) continue;
        const { kind } = scatter.sites[siteIndex];
        if (!hasNodeSolid(kind) && isFar(kind, state)) struck.push(siteIndex);
    }
    collectSitesNear(
        scatter,
        players,
        farSpawnRadius,
        struckSpawned,
        indexSiteCells(scatter, struck, struckGrid),
    );
    toSpawn.length = 0;
    //  A first-strike tree stands once struck, from the struck sites, or
    //  within a stride of a player, so a walk past spawns only the few
    //  trees beside it.
    const isNear = (siteIndex: number) =>
        nearSpawned.has(siteIndex) && !scatter.sites[siteIndex].struckFirst;
    for (const siteIndex of aimSpawned)
        if (
            scatter.sites[siteIndex].struckFirst &&
            !struckSpawned.has(siteIndex)
        )
            noteSpawn(scatter, siteIndex, clearings);
    for (const siteIndex of nearSpawned)
        if (isNear(siteIndex)) noteSpawn(scatter, siteIndex, clearings);
    for (const siteIndex of farSpawned)
        if (!isNear(siteIndex)) noteSpawn(scatter, siteIndex, clearings);
    for (const siteIndex of struckSpawned)
        if (!isNear(siteIndex)) noteSpawn(scatter, siteIndex, clearings);
    //  In the scatter's order, whatever order the players stand in.
    toSpawn.sort((a, b) => a - b);
    let pendingSpawns = 0;
    for (const siteIndex of toSpawn) {
        const site = scatter.sites[siteIndex];
        if (needsNodeNow(site)) spawnNode(step, site, prompted.has(siteIndex));
        else toSpawn[pendingSpawns++] = siteIndex;
    }
    toSpawn.length = pendingSpawns;
    const inCellOrder = compareCells(scatter);
    toSpawn.sort(inCellOrder);
    toRemove.sort(inCellOrder);
    for (let index = 0; index < toSpawn.length; index++)
        changes[readDueSlot(index, toSpawn.length)].spawns.push(
            scatter.sites[toSpawn[index]].id,
        );
    for (let index = 0; index < toRemove.length; index++)
        changes[readDueSlot(index, toRemove.length)].removals.push(
            scatter.sites[toRemove[index]].id,
        );
    while (
        changes.length > 0 &&
        !changes.at(-1)?.spawns.length &&
        !changes.at(-1)?.removals.length
    )
        changes.pop();
    return {
        scatterKey: scatter.key,
        firstTick: tick,
        origins: changes.length > 0 ? copyOrigins() : [],
        changes,
    };
}

/** Keeps each cell's work together, in the scatter's order in that cell. */
function compareCells(scatter: NodeScatter) {
    return (first: number, second: number) => {
        const a = scatter.sites[first];
        const b = scatter.sites[second];
        return (
            Math.floor(a.x / scatterCellSize) -
                Math.floor(b.x / scatterCellSize) ||
            Math.floor(a.z / scatterCellSize) -
                Math.floor(b.z / scatterCellSize) ||
            first - second
        );
    };
}

/** Which tick of the new five-tick budget serves this site. */
function readDueSlot(index: number, count: number) {
    return Math.floor((index * distantPassTicks) / count);
}

/** Serves each pending node a jump put within range before its batch.
 *  The regular pass still owns prompt updates. */
function promoteNearbyNodes(
    step: AuthoritativeStep,
    scatter: NodeScatter,
    clearings: readonly Clearing[],
    batch: NodeBatch,
    tick: number,
) {
    for (let slot = tick - batch.firstTick; slot < batch.changes.length; slot++)
        for (const siteId of batch.changes[slot].spawns) {
            const site = findSite(scatter, siteId);
            if (
                site &&
                needsNodeNow(site) &&
                !findNodeEntity(step.world, siteId) &&
                !isGoneWithLand(site, clearings)
            )
                spawnNode(step, site, false);
        }
}

interface LandingCoverProbe {
    at: Origin;
    character: Entity;
    minimumRadius?: number;
}

const landingChanges = { spawns: [] as string[], removals: [] as string[] };

function reachesLanding(
    site: PlacedSite | undefined,
    at: Origin,
    radius: number,
) {
    if (!site || !hasNodeSolid(site.kind)) return false;
    const reach = readNodeInteractRadius(site) + radius;
    const dx = site.x - at.x;
    const dz = site.z - at.z;
    return dx * dx + dz * dz <= reach * reach;
}

/** Brings queued colliders up to date around a candidate landing before
 *  a teleport tests it, even when the character still stands far away.
 *  Returns whether any queued solids reached the candidate. A solid
 *  served earlier in this tick can still need a physics query refresh. */
export function settleQueuedCoverAt(
    step: AuthoritativeStep,
    { at, character, minimumRadius = 0 }: LandingCoverProbe,
) {
    const world = step.world;
    const batch = world.get(NodeOriginsTrait)?.batch;
    if (!batch) return false;
    // oxlint-disable-next-line engine/tick-count -- this is an array index into the checkpointed batch.
    const first = Math.max(0, readTickIndex(step.tick) - batch.firstTick);
    if (first >= batch.changes.length) return false;
    const scatter = readWorldScatter(world);
    if (!scatter || scatter.key !== batch.scatterKey) return false;

    const radius = Math.max(
        minimumRadius,
        readCharacterCapsule(character).radius,
    );
    const { spawns, removals } = landingChanges;
    spawns.length = 0;
    removals.length = 0;
    for (let index = first; index < batch.changes.length; index++) {
        const changes = batch.changes[index];
        for (const id of changes.spawns)
            if (reachesLanding(findSite(scatter, id), at, radius))
                spawns.push(id);
        for (const id of changes.removals)
            if (reachesLanding(findSite(scatter, id), at, radius))
                removals.push(id);
    }
    if (spawns.length === 0 && removals.length === 0) return false;
    const pass = readNodePass(world, batch);
    refreshClearings(world, pass);
    if (removals.length > 0) readPlayers(step);
    keepDistantNodes(step, scatter, pass.clearings, landingChanges);
    return true;
}

/** Drains this tick's share. Origins are read afresh by the caller, so
 *  every deletion sees the union of all players' current interests. */
function keepDistantNodes(
    step: AuthoritativeStep,
    scatter: NodeScatter,
    clearings: readonly Clearing[],
    { removals, spawns }: NodeChanges,
) {
    if (removals.length > 0) readSwungAt(step.world);
    for (const id of removals) {
        const site = findSite(scatter, id);
        const entity = findNodeEntity(step.world, id);
        const node = entity?.get(GatherNodeTrait);
        if (!site || !entity || !node) continue;
        const radius = isFar(node.kind, node)
            ? farDestroyRadius
            : nearDestroyRadius;
        const isKept =
            isNearOrigin(site, radius) &&
            !isGoneWithLand(site, clearings) &&
            (isNearOrigin(site, aimDestroyRadius) ||
                !canDiscardUnstruckNode(step, site, entity));
        if (!isKept) discardNode(step, entity);
    }
    for (const id of spawns) {
        const site = findSite(scatter, id);
        if (
            !site ||
            findNodeEntity(step.world, id) ||
            isGoneWithLand(site, clearings)
        )
            continue;
        // The pass selected this site. Keep its cover if an origin leaves
        // during the batch and returns before the next pass.
        spawnNode(step, site, false);
    }
}

/** Whether `entity` is the node of a first-strike tree at `site`
 *  that stands whole with no swing at it, as one spawned for a first
 *  swing that ended before its strike. */
function canDiscardUnstruckNode(
    step: AuthoritativeStep,
    site: PlacedSite,
    entity: Entity,
) {
    const record = entity.get(GatherNodeTrait);
    return (
        site.struckFirst !== undefined &&
        record !== undefined &&
        !swungAt.has(entity) &&
        isWhole(readNodeState(step.world, record.siteId, record.kind))
    );
}

/** Notes site `siteIndex` to spawn where its node does not stand and no
 *  home's land cleared it. */
function noteSpawn(
    scatter: NodeScatter,
    siteIndex: number,
    clearings: readonly Clearing[],
) {
    const site = scatter.sites[siteIndex];
    if (!standing.has(site.id) && !isGoneWithLand(site, clearings))
        toSpawn.push(siteIndex);
}

/** Whether a home's land among `clearings` takes `site`'s node: every
 *  node it clears but a rock, which stands there whole as cover, its
 *  solid kept and no pick taken. */
function isGoneWithLand(site: PlacedSite, clearings: readonly Clearing[]) {
    return !isMineralKind(site.kind) && isClearedSite(site, clearings);
}

/** Renews the spent nodes at a dawn, as `renewAtDawn` does, and on the
 *  step the dawn turns gives each one it renewed within a character's
 *  reach its Interact, so its pick comes back on the step its solid and
 *  its look do, rather than at the next pass. */
export function renewNodesAtDawn(step: AuthoritativeStep, isDawnNow: boolean) {
    const day = step.world.get(GatheringDayTrait);
    const isTurning = isDawnNow && day !== undefined && !day.wasDawn;
    renewAtDawn(step, step.world, isDawnNow);
    if (!isTurning) return;
    const scatter = readWorldScatter(step.world);
    if (!scatter) return;
    //  From where this world's characters stand now, not the last pass.
    readPlayers(step);
    prompted = new Set();
    collectSitesNear(scatter, players, promptRadius, prompted);
    holdPrompts(step, scatter);
}

/** Gives each standing whole node within `promptRadius` of a player its
 *  Interact, and takes it from every other, from the sites last put in
 *  `prompted`. */
function holdPrompts(step: AuthoritativeStep, scatter: NodeScatter) {
    promptChanges.length = 0;
    const clearings = readHomeClearings(step.world);
    readEach(step.world, nodes, ([node], entity) => {
        const siteIndex = scatter.indexById.get(node.siteId);
        const wants =
            siteIndex !== undefined &&
            node.health > 0 &&
            prompted.has(siteIndex) &&
            //  A rock a home's land keeps as cover takes no pick.
            !isClearedSite(scatter.sites[siteIndex], clearings);
        if (wants !== entity.has(InteractTrait)) promptChanges.push(entity);
    });
    for (const entity of promptChanges) {
        if (entity.has(InteractTrait)) removeTrait(step, entity, InteractTrait);
        else {
            const node = entity.get(GatherNodeTrait);
            const site = node && findSite(scatter, node.siteId);
            if (site) addPrompt(step, entity, site);
        }
    }
}

/** A rock outside exact pick reach can't take the interaction choice
 *  from another prompt inside reach. */
const rockInPickReach = defineTargetRule(
    "rockInPickReach",
    (world, node, candidate) => {
        const record = node.get(GatherNodeTrait);
        const scatter = readRuleScatter(world);
        const site = record && scatter && findSite(scatter, record.siteId);
        const feet = candidate.get(TransformTrait)?.position;
        return !!(feet && site && isStrikeInReach(site, record.health, feet));
    },
);

/** Gives `entity` its node's Interact. */
function addPrompt(step: AuthoritativeStep, entity: Entity, site: PlacedSite) {
    addTrait(step, entity, InteractTrait, {
        prompt: nodeGathers[site.kind].prompt,
        radius: readNodeInteractRadius(site),
        ...(site.rock && { targets: [rockInPickReach] }),
    });
}

/** A node `findOrSpawnNode` found: its entity, and whether it was spawned
 *  for the strike. */
export interface FindOrSpawnNodeResult {
    node: Entity;
    wasSpawned: boolean;
}

/** The entity of the node at `siteId` for `striker`'s strike, and whether
 *  it was spawned now, where it did not stand, so a strike lands the same on a node that
 *  stood and one that did not, and holding its Interact, spent or not,
 *  so `swingAt` judges the reach the room judges every press by before it
 *  reads the node's state. Refused `not-a-node` where the scatter places
 *  no node there, and `out-of-reach` where the site lies past the coarse
 *  `strikeSlack`, spawning nothing: every site is in the scatter a page
 *  holds, so a crafted click at a far one learns nothing of its state, nor
 *  whether it stands. `releaseSpentPrompt` takes a spent node's Interact
 *  away again once the strike is answered. */
export function findOrSpawnNode(
    step: AuthoritativeStep,
    siteId: string,
    striker: Entity,
): FindOrSpawnNodeResult | GatherRefusal {
    const scatter = readWorldScatter(step.world);
    const site = scatter && findSite(scatter, siteId);
    const at = striker.get(TransformTrait)?.position;
    if (!site) return GatherRefusal.NotANode;
    if (isClearedOn(step.world, site)) return GatherRefusal.NotANode;
    const reach = readNodeInteractRadius(site) + strikeSlack;
    if (
        !at ||
        (at.x - site.x) * (at.x - site.x) +
            (at.y - site.y) * (at.y - site.y) +
            (at.z - site.z) * (at.z - site.z) >
            reach * reach
    )
        return GatherRefusal.OutOfReach;
    const stood = findStandingNode(step.world, siteId);
    const node = stood ?? spawnNode(step, site, false);
    if (!node.has(InteractTrait)) addPrompt(step, node, site);
    return { node, wasSpawned: !stood };
}

/** Destroys `node` where it is a first-strike tree that no stroke has
 *  struck, so the room holds no entity for it until one does. */
export function destroyUnstruckNode(step: AuthoritativeStep, node: Entity) {
    const record = node.get(GatherNodeTrait);
    if (!record || !node.isAlive()) return;
    const scatter = readWorldScatter(step.world);
    const site = scatter && findSite(scatter, record.siteId);
    if (!site?.struckFirst) return;
    if (!isWhole(readNodeState(step.world, record.siteId, record.kind))) return;
    unindexNode(step.world, node);
    destroy(step, node);
}

/** Takes the Interact from `node` where it is spent, as a strike's reach
 *  check lent it one, so no prompt stands on a stump. */
export function releaseSpentPrompt(step: AuthoritativeStep, node: Entity) {
    if (
        node.isAlive() &&
        node.has(InteractTrait) &&
        (node.get(GatherNodeTrait)?.health ?? 0) <= 0
    )
        removeTrait(step, node, InteractTrait);
}
