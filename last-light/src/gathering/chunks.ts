import { scaleStoredCount } from "./unitScale";
import { z } from "@spawnite/schema";
import {
    readSecondsUntil,
    createQuery,
    defineSave,
    defineTrait,
    destroy,
    findGroundHeight,
    GroundTrait,
    hashNumbers,
    readEach,
    readGameSecondsAfter,
    readUnixSeconds,
    Reach,
    cosine,
    sine,
    spawn,
    TransformTrait,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { LootTrait } from "@spawnite/engine/inventory";
import { destroyExpired } from "../rules/expiry";
import { GatherNodeTrait, readNodeState, readSiteYield } from "./nodes";
import { findSite, readRuleScatter } from "./scatter";
import { nodeGathers, type NodeGather } from "./resources";
import { isValleyDeep } from "./bands";
import {
    deepPlainWoodYield,
    NodeKind,
    readVariedYield,
    retiredItemNames,
} from "./kinds";
import { readYieldCount } from "../pvp/yields";
import { isRichNode, richYieldTimes } from "./rich";
import { readYieldRoll } from "./yieldDraws";

//  What a stroke's bag had no room for: chunks on the ground, laid as the
//  trunk lands or the stone breaks, or at once beside the node for a
//  stroke short of that, which the engine's loot puts into the bag of the
//  player who walks over them, as Rust drops a gather the inventory cannot
//  hold. Nobody's own: whoever reaches a chunk first takes it, as Rust and
//  Valheim leave a drop to anyone. The world's record keeps every chunk on
//  the ground and every fall still in the air, so a room that closes loses
//  none of a felled tree's yield.

/** On a chunk: its kind, the node's, and the Unix seconds it goes at if
 *  nobody takes it, which a restart keeps. */
export const ChunkTrait = defineTrait(
    "gatherChunk",
    { material: "", goneAtSeconds: 0 },
    { types: { goneAtSeconds: "float64" } },
);

/** Seconds a chunk nobody took lies before it goes, an estimate: Rust's
 *  dropped items go after five minutes, and a tree's wood may wait out
 *  a fight. */
export const chunkSeconds = 600;

/** Metres from its middle within which a player's body takes a chunk, an
 *  estimate: a step over it, as Valheim picks up a drop. */
export const chunkReach = 1.2;

/** On an entity of its own while a felled tree's trunk is in the air:
 *  the game seconds it lands at and the chunks it lays there. Apart from the node,
 *  which the nodes' own save keeps, so the world's record reads it. */
export const PendingChunksTrait = defineTrait(
    "pendingChunks",
    { landAtSeconds: 0, places: (): ChunkPlace[] => [] },
    //  The room's bookkeeping alone: no page reads it, and it has no place
    //  for interest to filter it by.
    { reach: Reach.Authority },
);

/** Sets `total` of `node`'s yield to land as its chunks once its fall
 *  does, or at once for a rock's chips. */
export function scheduleChunks(
    step: AuthoritativeStep,
    node: Entity,
    gather: NodeGather,
    fall: FallWay,
    total: number,
) {
    if (gather.chunks <= 0 || total <= 0) return;
    const places = listChunkPlaces(step.world, node, fall, total);
    if (gather.fallSeconds <= 0) return layChunks(step, places);
    spawn(step, {
        traits: [
            PendingChunksTrait({
                landAtSeconds: readGameSecondsAfter(step, gather.fallSeconds),
                places,
            }),
        ],
    });
}

/** Metres past a felled tree's foot each of its chunks lies, along the
 *  fall: the lower trunk, where the player stands after the thud. An
 *  estimate, read from the woodsman's reach. */
const firstChunkPast = 2.5;
const chunkSpacing = 2;
/** Metres a chunk lies to each side of the fall's line, alternately. */
const chunkSide = 0.35;
/** Radians either side of the chopper's way the chips of a broken rock
 *  scatter, and metres they land short of the rock's reach. */
const chipArc = 1;
const chipsShort = 0.9;

const grounds = createQuery(GroundTrait);

/** The ground's height at `x`, `z` where the world's ground stands there;
 *  undefined off its map. Where the world has no ground at all, as a
 *  test's floor, `fallback`. */
function readGroundHeight(
    world: World,
    x: number,
    z: number,
    fallback: number,
): number | undefined {
    let hasGround = false;
    readEach(world, grounds, () => {
        hasGround = true;
    });
    return hasGround ? findGroundHeight(world, { x, z }) : fallback;
}

/** The way a felled node falls on the ground, a unit vector away from its
 *  chopper. */
export interface FallWay {
    x: number;
    z: number;
}

/** One chunk as it lies: its item, how many, and where. */
export interface ChunkPlace {
    item: string;
    count: number;
    x: number;
    y: number;
    z: number;
}

/** What `node` gives in all, as `readHarvest` reads its harvest: its
 *  site's yield, a tree inside the line's by its size, three times it for
 *  a rich node, and 2.5 times that in the PvP zone, in the same strokes
 *  and chunks. The room's, from its own sites. */
export function readNodeYield(world: World, node: Entity): number {
    const record = node.get(GatherNodeTrait);
    const at = node.get(TransformTrait)?.position;
    return record && at ? readHarvest(world, record, at).total : 0;
}

/** A node's site, as its record names it. */
type NodeRecord = Pick<TraitRecord<typeof GatherNodeTrait>, "siteId" | "kind">;

/** A node's harvest: what it pays in all, and whether it began rich,
 *  undefined where a record kept the yield and not that. */
export interface Harvest {
    total: number;
    isRich: boolean | undefined;
}

/** The harvest the node `record` names at `at` would begin now, its yield
 *  drawn by its site where its kind varies, and scaled by the PvP zone
 *  where it stands there. The part of one the scale
 *  leaves rounds by a draw from the node's place alone, so every read
 *  before its first stroke agrees. */
function readHarvestNow(
    world: World,
    record: NodeRecord,
    at: { x: number; z: number },
): Harvest {
    const scatter = readRuleScatter(world);
    const site = scatter && findSite(scatter, record.siteId);
    const { x, z } = site ?? at;
    const gather = nodeGathers[record.kind];
    const vary = (total: number) =>
        readVariedYield(gather, total, readYieldRoll(record.siteId));
    if (record.kind === NodeKind.MarkedTree && isValleyDeep(x, z))
        return { total: vary(deepPlainWoodYield), isRich: false };
    const plain = vary(site ? readSiteYield(site) : gather.yield);
    const isRich = isRichNode(world, {
        id: record.siteId,
        kind: record.kind,
        x,
        z,
    });
    const total = readYieldCount(
        at,
        gather.item,
        isRich ? plain * richYieldTimes : plain,
        hashNumbers(Math.round(at.x * 10), Math.round(at.z * 10)),
    );
    return { total, isRich };
}

/** The harvest of the node `record` names at `at`: as its first stroke
 *  read it and its state keeps it, else as it would begin now. */
export function readHarvest(
    world: World,
    record: NodeRecord,
    at: { x: number; z: number },
): Harvest {
    const state = readNodeState(world, record.siteId, record.kind);
    return state.keptYield !== undefined
        ? { total: state.keptYield, isRich: state.isKeptRich }
        : readHarvestNow(world, record, at);
}

/** Where `total` of `node`'s yield lies as chunks once its fall lands:
 *  along a tree's fall, or in an arc on the chopper's side of a rock, its
 *  kind's chunks or one a whole item where `total` holds fewer, the first
 *  taking what a division leaves over. `total` is its whole yield, a rich
 *  node's three times, unless named. */
export function listChunkPlaces(
    world: World,
    node: Entity,
    fall: FallWay,
    total = readNodeYield(world, node),
): ChunkPlace[] {
    const at = node.get(TransformTrait)?.position;
    const record = node.get(GatherNodeTrait);
    if (!at || !record || total <= 0) return [];
    const gather = nodeGathers[record.kind];
    const count = Math.min(gather.chunks, total);
    const each = Math.floor(total / count);
    const places: ChunkPlace[] = [];
    for (let index = 0; index < count; index++) {
        const share = each + (index < total - each * count ? 1 : 0);
        if (share <= 0) continue;
        let x: number;
        let z: number;
        if (gather.fallSeconds > 0) {
            //  Along the fall, each a little to one side of its line.
            const along = firstChunkPast + index * chunkSpacing;
            const side = (index % 2 === 0 ? 1 : -1) * chunkSide;
            x = at.x + fall.x * along + fall.z * side;
            z = at.z + fall.z * along - fall.x * side;
        } else {
            //  Back toward the chopper, who struck from the far side of
            //  the fall, spread over an arc.
            const turn =
                count > 1 ? (index / (count - 1) - 0.5) * 2 * chipArc : 0;
            const out = Math.max(record.reach - chipsShort, 0.6);
            const cos = cosine(turn);
            const sin = sine(turn);
            x = at.x - (fall.x * cos + fall.z * sin) * out;
            z = at.z - (fall.z * cos - fall.x * sin) * out;
        }
        let y = readGroundHeight(world, x, z, at.y);
        if (y === undefined) {
            //  No ground there, past the map's edge: at the node's own foot,
            //  which stands on the map, a step from where the chopper stood.
            x = at.x;
            z = at.z;
            y = readGroundHeight(world, x, z, at.y) ?? at.y;
        }
        places.push({ item: gather.item, count: share, x, y, z });
    }
    return places;
}

/** Lays a chunk of `place` that goes at `goneAtSeconds`. */
function spawnChunk(
    writer: Authority,
    place: ChunkPlace,
    goneAtSeconds: number,
) {
    spawn(writer, {
        position: [place.x, place.y, place.z],
        traits: [
            LootTrait({
                item: place.item,
                count: place.count,
                radius: chunkReach,
            }),
            ChunkTrait({ material: place.item, goneAtSeconds }),
        ],
    });
}

/** Lays `count` of `node`'s item as one chunk now, at its foot on the
 *  side `fall` comes from, where a stroke short of the last struck: what a
 *  stroke paid that the striker's bag had no room for. */
export function dropStrokeChunk(
    step: AuthoritativeStep,
    node: Entity,
    fall: FallWay,
    count: number,
) {
    const at = node.get(TransformTrait)?.position;
    const record = node.get(GatherNodeTrait);
    if (!at || !record || count <= 0) return;
    const out = Math.max(record.reach - chipsShort, 0.6);
    const toward = { x: at.x - fall.x * out, z: at.z - fall.z * out };
    const y = readGroundHeight(step.world, toward.x, toward.z, at.y);
    //  Past the map's edge, at the node's own foot.
    const place =
        y === undefined ? { x: at.x, y: at.y, z: at.z } : { ...toward, y };
    layChunks(step, [{ item: nodeGathers[record.kind].item, count, ...place }]);
}

/** Lays a chunk at each of `places` now, persisted across restarts and
 *  expiring after `chunkSeconds`. */
export function layChunks(
    step: AuthoritativeStep,
    places: readonly ChunkPlace[],
) {
    const goneAtSeconds = readUnixSeconds(step.world) + chunkSeconds;
    for (const place of places) spawnChunk(step, place, goneAtSeconds);
}

const pendings = createQuery(PendingChunksTrait);
const chunks = createQuery(ChunkTrait, LootTrait, TransformTrait);
/** The Unix second `entity` goes at, for `destroyExpired`. */
const readChunkGoneAt = (entity: Entity) =>
    entity.get(ChunkTrait)?.goneAtSeconds ?? Infinity;
//  Scratch, written in place each step.
const landing: Entity[] = [];

/** Lays the chunks of each fall that landed this step, and takes away each
 *  chunk that lay its time out. */
export function advanceChunks(step: AuthoritativeStep) {
    landing.length = 0;
    readEach(step.world, pendings, ([pending], fall) => {
        if (readSecondsUntil(step, pending.landAtSeconds) === 0)
            landing.push(fall);
    });
    for (const fall of landing) {
        layChunks(step, fall.get(PendingChunksTrait)?.places ?? []);
        destroy(step, fall);
    }
    destroyExpired(step, chunks, readChunkGoneAt);
}

/** A saved chunk: where it lies, what is left of it, and when it goes. */
const savedChunk = z.object({
    item: z.string(),
    count: z.int().check(z.positive()),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    goneAtSeconds: z.number(),
});

/** Every chunk on the ground in the world's record, what is left of each
 *  after a partial take, and each fall still in the air as the chunks it
 *  will lay, so a felled tree's yield outlives a room that closes before
 *  it lands or before anyone takes it. The plugin lists it among its
 *  saves. */
export const chunkSave = defineSave({
    scopes: ["world"],
    version: 2,
    migrations: {
        //  Version 1 kept each chunk's count before its material took its
        //  unit.
        2: ({
            chunks,
            ...fields
        }: {
            chunks: { item: string; count: number }[];
        }) => ({
            ...fields,
            chunks: chunks.map((chunk) => ({
                ...chunk,
                count: scaleStoredCount(chunk.item, chunk.count),
            })),
        }),
    },
    schema: z.object({ chunks: z.array(savedChunk) }),
    //  The game's systems and the restore below spawn every chunk, and the
    //  scene places none, so the ones that stand are all there are.
    uncheckedEntityReads: true,
    read: ({ world }) => {
        const saved: z.infer<typeof savedChunk>[] = [];
        readEach(world, chunks, ([chunk, loot, transform]) => {
            const { x, y, z: atZ } = transform.position;
            saved.push({
                item: loot.item,
                count: loot.count,
                x,
                y,
                z: atZ,
                goneAtSeconds: chunk.goneAtSeconds,
            });
        });
        const goneAtSeconds = readUnixSeconds(world) + chunkSeconds;
        readEach(world, pendings, ([pending]) => {
            for (const place of pending.places)
                saved.push({ ...place, goneAtSeconds });
        });
        return { chunks: saved };
    },
    restore: ({ world, writer }, saved) => {
        const now = readUnixSeconds(world);
        for (const { item, count, x, y, z: atZ, goneAtSeconds } of saved.chunks)
            if (goneAtSeconds > now && !retiredItemNames.includes(item))
                spawnChunk(
                    writer,
                    { item, count, x, y, z: atZ },
                    goneAtSeconds,
                );
    },
});
