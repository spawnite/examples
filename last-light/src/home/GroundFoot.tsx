import { useFrame } from "@react-three/fiber";
import { TransformTrait, useWorld, WarmCopies } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    createQuery,
    findGroundHeight,
    onTraitChange,
    onTraitRemove,
    readEach,
    ReadOnly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useRef } from "react";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Quaternion,
    Vector3,
    Vector4,
} from "three";
import { readPieceLantern } from "./fade";
import {
    indexHolders,
    isFloorOnGroundAlone,
    isFootingTooDeep,
    isHeldAmong,
    isTerrainHolding,
    listFootGroundHeights,
    listFootingBoxes,
    listNearHolders,
    readFootTop,
    readGroundDrop,
    standsOnGround,
    type FootingBox,
    type HolderIndex,
} from "./footing";
import type * as FadeDraw from "./HomeFadeDraw";
import {
    loadFadeDraw,
    PieceSweepState,
    readDrawnPieceSweep,
    readDrawnSweeps,
    wearOwn,
} from "./HomeFadeViews";
import { readHomeColliders, type HomeCollider } from "./kit";
import { isHeldByScenery } from "./rules";
import { LanternPieceTrait } from "../lantern/save";
import type { PlacedPiece } from "./layout";
import { readHomePieceSnapshot, type HomePieceSnapshot } from "./pieceSnapshot";
import { HomePiece, isHomePiece } from "./pieces";
import { HomeHeldTrait } from "./traits";

/** What a footing is drawn in: a kiln's stone, or the dark timber under a
 *  chest, a crafting table, a garden bed, a torch, a fence or a gate. */
export enum Footing {
    Stone = "stone",
    Timber = "timber",
}

/** The pieces whose footing is a kiln's stone; the rest stand on timber. */
const stoneFootings: ReadonlySet<HomePiece> = new Set([
    HomePiece.Kiln,
    HomePiece.LargeKiln,
]);

const footingBox = new BoxGeometry(1, 1, 1);
const footingMaterials: Readonly<Record<Footing, MeshStandardMaterial>> = {
    [Footing.Stone]: Object.assign(
        new MeshStandardMaterial({
            color: "#5f5a53",
            roughness: 1,
        }),
        { name: "home-footing-stone" },
    ),
    [Footing.Timber]: Object.assign(
        new MeshStandardMaterial({
            color: "#4a3a2c",
            roughness: 0.95,
        }),
        { name: "home-footing-timber" },
    ),
};

/** The least depth a footing draws at, in metres: a ground a few
 *  centimetres under the foot shows no gap. */
const leastDepth = 0.02;

/** Initial instance capacity per town-wide footing batch, doubled on demand. */
const initialBatchCapacity = 64;

const piecesQuery = createQuery(ReadOnly(PieceTrait), ReadOnly(TransformTrait));

/** Cached footing geometry layout per ground-standing piece kind. */
interface PieceFootingSpec {
    readonly footing: Footing;
    readonly colliders: readonly HomeCollider[];
    readonly boxes: readonly FootingBox[];
    /** Metres from the piece's place to where its footing starts. */
    readonly top: number;
}

const pieceFootingSpecs = new Map<HomePiece, PieceFootingSpec>();

function readPieceFootingSpec(piece: HomePiece): PieceFootingSpec {
    let spec = pieceFootingSpecs.get(piece);
    if (!spec) {
        const colliders = readHomeColliders(piece);
        spec = {
            footing: stoneFootings.has(piece) ? Footing.Stone : Footing.Timber,
            colliders,
            boxes: listFootingBoxes(piece, colliders),
            top: readFootTop(colliders),
        };
        pieceFootingSpecs.set(piece, spec);
    }
    return spec;
}

/** One standing ground-footed piece tracked across frames. */
interface TrackedFooting {
    readonly entity: Entity;
    readonly footing: Footing;
    readonly spec: PieceFootingSpec;
    readonly matrices: number[];
    readonly boxCount: number;
    lantern: Entity | null;
    sweepState: PieceSweepState;
    seenPass: number;
}

/** Temporary fade-twin meshes mounted only while one footed piece sweeps. */
interface SweepingFooting {
    readonly group: Group;
    readonly meshes: Mesh[];
    readonly worn: Map<Mesh, Mesh>;
    readonly vector: Vector4;
    hasVector: boolean;
    isMatrixDirty: boolean;
}

/** Builds a new town-wide instanced batch for `footing` with `capacity` slots. */
function createFootingBatch(footing: Footing, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(
        footingBox,
        footingMaterials[footing],
        capacity,
    );
    mesh.name = `home-footing-${footing}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    return mesh;
}

/** One hidden copy of each footing's batch, drawn as the batch draws, so
 *  the loading screen builds its programs, which the hidden, empty batch
 *  lists none of, and the first footing placed builds none. */
function WarmFootingBatches() {
    const copies = useMemo(
        () =>
            [Footing.Stone, Footing.Timber].map((footing) => {
                const copy = createFootingBatch(footing, 1);
                copy.name = `${copy.name} warm`;
                copy.count = 1;
                copy.visible = true;
                return copy;
            }),
        [],
    );
    useEffect(
        () => () => {
            for (const copy of copies) copy.dispose();
        },
        [copies],
    );
    return (
        <WarmCopies>
            {copies.map((copy) => (
                <primitive key={copy.name} object={copy} />
            ))}
        </WarmCopies>
    );
}

/** Off-scene template group carrying one stone and one timber footing mesh
 *  so `WarmFadeTwins` compiles both twin programs before any night bell. */
function createWarmFootingsGroup(): Group {
    const group = new Group();
    for (const footing of [Footing.Stone, Footing.Timber]) {
        const mesh = new Mesh(footingBox, footingMaterials[footing]);
        mesh.name = `home-footing-${footing}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
    }
    return group;
}

//  Scratch transforms reused across frames so updates allocate nothing.
const scratchPosition = new Vector3();
const scratchQuaternion = new Quaternion();
const scratchScale = new Vector3();
const scratchMatrix = new Matrix4();
const sweptLanterns = new Set<Entity>();

interface ComposeBoxTransformOptions {
    readonly position: { x: number; y: number; z: number };
    readonly rotation: { x: number; y: number; z: number; w: number };
    readonly box: FootingBox;
    readonly depth: number;
    readonly top: number;
}

/** Writes one footing box's world position, quaternion and scale into the
 *  scratch vectors and composes `scratchMatrix`. */
function composeBoxTransform({
    position,
    rotation,
    box,
    depth,
    top,
}: ComposeBoxTransformOptions) {
    scratchQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    scratchPosition
        .set(box.x, top + depth / 2, box.z)
        .applyQuaternion(scratchQuaternion)
        .add(position);
    scratchScale.set(2 * box.halfX, -depth, 2 * box.halfZ);
    scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale);
}

interface TownFootingsState {
    readonly batches: Record<Footing, InstancedMesh>;
    readonly capacities: Record<Footing, number>;
    readonly batchDirty: Record<Footing, boolean>;
    readonly trackedByEntity: Map<Entity, TrackedFooting>;
    readonly trackedByLantern: Map<Entity | null, Set<TrackedFooting>>;
    readonly unwhole: Set<TrackedFooting>;
    readonly relinked: Set<Entity>;
    readonly sweepGroup: Group;
    readonly sweeping: Map<Entity, SweepingFooting>;
    fadeDraw: typeof FadeDraw | undefined;
    lastVersion: number;
    pass: number;
}

interface ListTrackedUnderOptions {
    readonly tracked: TrackedFooting;
    readonly lantern: Entity | null;
}

function listTrackedUnder(
    state: TownFootingsState,
    { tracked, lantern }: ListTrackedUnderOptions,
) {
    unlistTracked(state, tracked);
    tracked.lantern = lantern;
    let bucket = state.trackedByLantern.get(lantern);
    if (!bucket) {
        bucket = new Set();
        state.trackedByLantern.set(lantern, bucket);
    }
    bucket.add(tracked);
}

function unlistTracked(state: TownFootingsState, tracked: TrackedFooting) {
    const bucket = state.trackedByLantern.get(tracked.lantern);
    if (!bucket) return;
    bucket.delete(tracked);
    if (bucket.size === 0) state.trackedByLantern.delete(tracked.lantern);
}

/** Releases one sweeping footing entry's fade twins and removes its group. */
function releaseSweepingEntry(entry: SweepingFooting) {
    if (entry.worn.size > 0) wearOwn(entry.worn);
    entry.group.removeFromParent();
}

interface EnsureBatchCapacityOptions {
    readonly state: TownFootingsState;
    readonly footing: Footing;
    readonly needed: number;
}

/** Ensures `state.batches[footing]` holds at least `needed` instance slots,
 *  replacing the mesh under `root` on the rare frame capacity doubles. */
function ensureBatchCapacity(
    root: Group,
    { state, footing, needed }: EnsureBatchCapacityOptions,
): InstancedMesh {
    let capacity = state.capacities[footing];
    if (needed <= capacity) return state.batches[footing];
    while (capacity < needed) capacity *= 2;
    const previous = state.batches[footing];
    previous.removeFromParent();
    previous.dispose();
    const grown = createFootingBatch(footing, capacity);
    state.batches[footing] = grown;
    state.capacities[footing] = capacity;
    root.add(grown);
    return grown;
}

/** Writes matrices for every dirty footing batch and marks only that batch's
 *  `instanceMatrix` for upload. Clean batches are untouched. */
function commitDirtyBatches(root: Group, state: TownFootingsState) {
    for (const footing of [Footing.Stone, Footing.Timber]) {
        if (!state.batchDirty[footing]) continue;
        state.batchDirty[footing] = false;
        let count = 0;
        for (const tracked of state.trackedByEntity.values()) {
            if (
                tracked.footing === footing &&
                tracked.sweepState === PieceSweepState.Whole
            ) {
                count += tracked.boxCount;
            }
        }
        const batch = ensureBatchCapacity(root, {
            state,
            footing,
            needed: count,
        });
        if (count === 0) {
            batch.count = 0;
            batch.visible = false;
            continue;
        }
        const destination = batch.instanceMatrix.array as Float32Array;
        let offset = 0;
        for (const tracked of state.trackedByEntity.values()) {
            if (
                tracked.footing !== footing ||
                tracked.sweepState !== PieceSweepState.Whole
            ) {
                continue;
            }
            const source = tracked.matrices;
            for (let index = 0; index < source.length; index++) {
                destination[offset + index] = source[index];
            }
            offset += source.length;
        }
        batch.count = count;
        batch.visible = true;
        batch.instanceMatrix.needsUpdate = true;
    }
}

/** Copies pre-composed box matrices from `tracked` onto its temporary sweeping
 *  mesh group. */
function applyTrackedMatricesToSweep(
    tracked: TrackedFooting,
    entry: SweepingFooting,
) {
    const material = footingMaterials[tracked.footing];
    while (entry.meshes.length < tracked.boxCount) {
        const mesh = new Mesh(footingBox, material);
        mesh.name = "home-footing";
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        entry.meshes.push(mesh);
        entry.group.add(mesh);
    }
    for (let boxIndex = 0; boxIndex < tracked.boxCount; boxIndex++) {
        scratchMatrix.fromArray(tracked.matrices, boxIndex * 16);
        scratchMatrix.decompose(
            scratchPosition,
            scratchQuaternion,
            scratchScale,
        );
        const mesh = entry.meshes[boxIndex];
        mesh.position.copy(scratchPosition);
        mesh.quaternion.copy(scratchQuaternion);
        mesh.scale.copy(scratchScale);
        mesh.updateMatrix();
    }
    entry.isMatrixDirty = true;
}

interface RebuildTrackedFootingsOptions {
    readonly state: TownFootingsState;
    readonly snapshot: HomePieceSnapshot;
}

/** Rebuilds the tracked footing table from `world` when pieces or ground
 *  changed, preserving sweep state for existing entities and preparing the
 *  depth cache once for the whole rebuild. */
function rebuildTrackedFootings(
    world: World,
    { state, snapshot }: RebuildTrackedFootingsOptions,
) {
    const previous = new Map(state.trackedByEntity);
    state.trackedByEntity.clear();
    state.trackedByLantern.clear();
    state.unwhole.clear();
    state.relinked.clear();
    const cache = readCacheForSnapshot(world, snapshot);

    readEach(world, piecesQuery, ([piece, transform], entity) => {
        if (piece.isStored || !isHomePiece(piece.piece)) return;
        if (!standsOnGround(piece.piece) || entity.has(HomeHeldTrait)) return;
        const spec = readPieceFootingSpec(piece.piece);
        const depth = readFootingDepthWithCache(world, {
            cache,
            entity,
            colliders: spec.colliders,
        });
        if (depth >= -leastDepth) return;

        const matrices: number[] = [];
        for (const box of spec.boxes) {
            composeBoxTransform({
                position: transform.position,
                rotation: transform.rotation,
                box,
                depth,
                top: spec.top,
            });
            const elements = scratchMatrix.elements;
            for (let index = 0; index < 16; index++) {
                matrices.push(elements[index]);
            }
        }
        const prior = previous.get(entity);
        const sweepState = prior ? prior.sweepState : PieceSweepState.Whole;
        const tracked: TrackedFooting = {
            entity,
            footing: spec.footing,
            spec,
            matrices,
            boxCount: spec.boxes.length,
            lantern: null,
            sweepState,
            seenPass: 0,
        };
        state.trackedByEntity.set(entity, tracked);
        listTrackedUnder(state, {
            tracked,
            lantern: readPieceLantern(entity),
        });
        if (sweepState !== PieceSweepState.Whole) state.unwhole.add(tracked);

        const activeSweep = state.sweeping.get(entity);
        if (activeSweep) applyTrackedMatricesToSweep(tracked, activeSweep);
    });

    for (const [entity, entry] of state.sweeping) {
        if (state.trackedByEntity.has(entity)) continue;
        releaseSweepingEntry(entry);
        state.sweeping.delete(entity);
    }

    state.batchDirty[Footing.Stone] = true;
    state.batchDirty[Footing.Timber] = true;
}

interface UpdateTrackedSweepOptions {
    readonly state: TownFootingsState;
    readonly tracked: TrackedFooting;
    readonly pass: number;
}

/** Updates one tracked footing against its piece's drawn sweep state,
 *  marking its material batch dirty only when it enters or leaves `Whole`. */
function updateTrackedSweep(
    world: World,
    { state, tracked, pass }: UpdateTrackedSweepOptions,
) {
    if (tracked.seenPass === pass) return;
    tracked.seenPass = pass;

    const drawn = readDrawnPieceSweep(world, tracked.entity);
    const nextState = drawn
        ? drawn.state
        : tracked.entity.has(HomeHeldTrait)
          ? PieceSweepState.Gone
          : PieceSweepState.Whole;

    const wasWhole = tracked.sweepState === PieceSweepState.Whole;
    const isWhole = nextState === PieceSweepState.Whole;
    if (wasWhole !== isWhole) state.batchDirty[tracked.footing] = true;
    tracked.sweepState = nextState;

    if (isWhole) {
        state.unwhole.delete(tracked);
        const entry = state.sweeping.get(tracked.entity);
        if (entry) {
            releaseSweepingEntry(entry);
            state.sweeping.delete(tracked.entity);
        }
        return;
    }

    state.unwhole.add(tracked);
    if (nextState === PieceSweepState.Gone) {
        const entry = state.sweeping.get(tracked.entity);
        if (entry) {
            releaseSweepingEntry(entry);
            state.sweeping.delete(tracked.entity);
        }
        return;
    }

    let entry = state.sweeping.get(tracked.entity);
    if (!entry) {
        const group = new Group();
        group.name = "home-footing-sweep";
        entry = {
            group,
            meshes: [],
            worn: new Map(),
            vector: new Vector4(),
            hasVector: false,
            isMatrixDirty: false,
        };
        applyTrackedMatricesToSweep(tracked, entry);
        state.sweeping.set(tracked.entity, entry);
        state.sweepGroup.add(group);
    }
    if (drawn && state.fadeDraw) {
        const vectorChanged =
            !entry.hasVector || !entry.vector.equals(drawn.vector);
        if (vectorChanged || entry.isMatrixDirty || entry.worn.size === 0) {
            entry.vector.copy(drawn.vector);
            entry.hasVector = true;
            entry.isMatrixDirty = false;
            state.fadeDraw.wearTwins(entry.group, entry.worn, entry.vector);
        }
    }
}

interface SyncTownFootingsOptions {
    readonly world: World;
    readonly state: TownFootingsState;
    readonly frame: number;
    readonly delta: number;
}

/** Synchronizes one frame of town-wide instanced footings and temporary
 *  fade-twin meshes against `world` and its active sweeps. Walks only the
 *  swept lanterns' footed pieces and active unwhole footings during a night,
 *  rebuilding and uploading a batch only on piece changes or Whole transitions. */
function syncTownFootings(
    root: Group,
    { world, state, frame, delta }: SyncTownFootingsOptions,
) {
    const snapshot = readHomePieceSnapshot(world);
    const sweeps = readDrawnSweeps(world, frame, delta);
    const versionChanged = snapshot.version !== state.lastVersion;
    const hasSweeps = sweeps.fades.length > 0;

    if (
        !versionChanged &&
        !hasSweeps &&
        state.unwhole.size === 0 &&
        state.sweeping.size === 0 &&
        !state.batchDirty[Footing.Stone] &&
        !state.batchDirty[Footing.Timber]
    ) {
        return;
    }

    if (versionChanged) {
        state.lastVersion = snapshot.version;
        rebuildTrackedFootings(world, { state, snapshot });
    }

    if (hasSweeps || state.unwhole.size > 0 || state.sweeping.size > 0) {
        for (const entity of state.relinked) {
            const tracked = state.trackedByEntity.get(entity);
            if (tracked)
                listTrackedUnder(state, {
                    tracked,
                    lantern: readPieceLantern(entity),
                });
        }
        state.relinked.clear();

        const unlinked = state.trackedByLantern.get(null);
        if (unlinked) {
            for (const tracked of Array.from(unlinked)) {
                const lantern = readPieceLantern(tracked.entity);
                if (lantern) listTrackedUnder(state, { tracked, lantern });
            }
        }

        const pass = ++state.pass;
        for (const tracked of Array.from(state.unwhole)) {
            updateTrackedSweep(world, { state, tracked, pass });
        }
        sweptLanterns.clear();
        for (const fade of sweeps.fades) {
            if (fade.lantern) sweptLanterns.add(fade.lantern);
        }
        for (const lantern of sweptLanterns) {
            const bucket = state.trackedByLantern.get(lantern);
            if (!bucket) continue;
            for (const tracked of bucket) {
                updateTrackedSweep(world, { state, tracked, pass });
            }
        }
    }

    commitDirtyBatches(root, state);
}

/** Draws every standing home piece's ground footing across the town in two
 *  instanced batches (stone and timber), swapping only actively sweeping
 *  pieces onto temporary fade-twin meshes so no frame draws both or neither. */
export function TownFootings() {
    const world = useWorld();
    const rootRef = useRef<Group>(null);
    const stateRef = useRef<TownFootingsState | null>(null);

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const stone = createFootingBatch(Footing.Stone, initialBatchCapacity);
        const timber = createFootingBatch(Footing.Timber, initialBatchCapacity);
        const sweepGroup = new Group();
        sweepGroup.name = "home-footing-sweeps";
        root.add(stone, timber, sweepGroup);
        const state: TownFootingsState = {
            batches: { [Footing.Stone]: stone, [Footing.Timber]: timber },
            capacities: {
                [Footing.Stone]: initialBatchCapacity,
                [Footing.Timber]: initialBatchCapacity,
            },
            batchDirty: { [Footing.Stone]: false, [Footing.Timber]: false },
            trackedByEntity: new Map(),
            trackedByLantern: new Map(),
            unwhole: new Set(),
            relinked: new Set(),
            sweepGroup,
            sweeping: new Map(),
            fadeDraw: undefined,
            lastVersion: -1,
            pass: 0,
        };
        stateRef.current = state;

        const hearLink = (entity: Entity) => {
            if (state.trackedByEntity.has(entity)) state.relinked.add(entity);
        };
        const stopLinks = [
            onTraitChange(world, LanternPieceTrait, hearLink),
            onTraitRemove(world, LanternPieceTrait, hearLink),
        ];

        let isMounted = true;
        void loadFadeDraw().then(
            (draw) => {
                if (!isMounted) return;
                state.fadeDraw = draw;
                draw.listWarmModel(createWarmFootingsGroup());
            },
            () => {
                //  `WarmFadeTwins` and `HomeFadeViews` own the fatal load hold.
            },
        );

        return () => {
            isMounted = false;
            for (const stop of stopLinks) stop();
            for (const entry of state.sweeping.values())
                releaseSweepingEntry(entry);
            state.sweeping.clear();
            state.batches[Footing.Stone].removeFromParent();
            state.batches[Footing.Stone].dispose();
            state.batches[Footing.Timber].removeFromParent();
            state.batches[Footing.Timber].dispose();
            state.sweepGroup.removeFromParent();
            stateRef.current = null;
        };
    }, [world]);

    useFrame((three, delta) => {
        const root = rootRef.current;
        const state = stateRef.current;
        if (!root || !state) return;
        syncTownFootings(root, {
            world,
            state,
            frame: three.clock.elapsedTime,
            delta,
        });
    });

    return (
        <>
            <group ref={rootRef} name="home-footings" />
            <WarmFootingBatches />
        </>
    );
}

/** Per-world cached footing depths and holder index, cleared only when the
 *  shared piece snapshot's geometry version advances (piece records, piece
 *  transforms or ground surface, never hold flags or room-only night takes). */
interface FootingCache {
    geometryVersion: number;
    holders: HolderIndex | null;
    depths: Map<Entity, number>;
}

const caches = new WeakMap<World, FootingCache>();

function readCacheForSnapshot(
    world: World,
    snapshot: HomePieceSnapshot,
): FootingCache {
    let cache = caches.get(world);
    if (!cache) {
        cache = {
            geometryVersion: -1,
            holders: null,
            depths: new Map(),
        };
        caches.set(world, cache);
    }
    if (cache.geometryVersion !== snapshot.geometryVersion) {
        cache.geometryVersion = snapshot.geometryVersion;
        cache.holders = null;
        cache.depths.clear();
    }
    return cache;
}

/** Every home piece on `world` that is not stored. */
function listStanding(world: World): PlacedPiece[] {
    const standing: PlacedPiece[] = [];
    readEach(world, piecesQuery, ([piece]) => {
        if (piece.isStored || !isHomePiece(piece.piece)) return;
        standing.push({
            piece: piece.piece,
            cell: [piece.x, piece.y, piece.z],
            quarterTurns: piece.quarterTurns,
        });
    });
    return standing;
}

interface ReadFootingDepthOptions {
    readonly cache: FootingCache;
    readonly entity: Entity;
    readonly colliders: readonly HomeCollider[];
}

function readFootingDepthWithCache(
    world: World,
    { cache, entity, colliders }: ReadFootingDepthOptions,
): number {
    const known = cache.depths.get(entity);
    if (known !== undefined) return known;
    const at = entity.get(TransformTrait)?.position;
    const record = entity.get(PieceTrait);
    //  Nothing is kept until the piece and the ground are both there.
    if (!at || !record) return 0;
    const groundHeights = listFootGroundHeights(
        at,
        colliders,
        record.quarterTurns,
        (x, z) => findGroundHeight(world, { x, z }),
    );
    if (groundHeights.length === 0) return 0;
    cache.holders ??= indexHolders(listStanding(world));
    const placed: PlacedPiece | null = isHomePiece(record.piece)
        ? {
              piece: record.piece,
              cell: [record.x, record.y, record.z],
              quarterTurns: record.quarterTurns,
          }
        : null;
    //  A floor's footing starts under its boards, and stands only where
    //  the ground alone holds the floor, never past the deepest through a
    //  rock that holds it; any other piece's where no piece holds it.
    //  ponytail: the depth is kept until a home piece or the ground
    //  changes, not a rock. A rock on a home's land stays whole while the
    //  home stands, so none comes or goes under a standing floor; a signal
    //  for a fixed collider's change would lift this.
    const isOnDeck =
        placed !== null &&
        (placed.piece === HomePiece.Floor
            ? !isFloorOnGroundAlone(
                  placed,
                  isTerrainHolding(placed, (x, z) =>
                      findGroundHeight(world, { x, z }),
                  ),
                  listNearHolders(placed, cache.holders),
              ) ||
              (isFootingTooDeep(placed, groundHeights) &&
                  isHeldByScenery(world, placed))
            : isHeldAmong(placed, cache.holders));
    const depth = readGroundDrop({
        placeY: at.y + readFootTop(colliders),
        groundHeights,
        isOnDeck,
    });
    const rounded = Math.round(depth * 100) / 100;
    cache.depths.set(entity, rounded);
    return rounded;
}

/** Metres from `entity`'s place down to the ground under its foot, to the
 *  centimetre, zero where a floor, a roof or a wall holds it: read from
 *  the world's cache, worked out again only when a piece record, a piece
 *  transform or the ground changes, so an idle home reads neither its pieces
 *  nor its ground. */
export function readFootingDepth(
    world: World,
    entity: Entity,
    colliders: readonly HomeCollider[],
): number {
    return readFootingDepthWithCache(world, {
        cache: readCacheForSnapshot(world, readHomePieceSnapshot(world)),
        entity,
        colliders,
    });
}
