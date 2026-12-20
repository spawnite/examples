import {
    GroundTrait,
    TransformTrait,
    type GroundSurface,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    createAdded,
    createChanged,
    createQuery,
    onTraitChange,
    onTraitRemove,
    readEach,
    type World,
} from "@spawnite/engine/core";
import { HomeHeldTrait } from "./traits";

/** Shared event-driven snapshot of piece and ground changes on a world.
 *  `geometryVersion` bumps only when a piece record, piece transform or ground
 *  surface is added, changed or removed (so footing depths never clear on hold
 *  flags or room-only night takes). `version` bumps on geometry changes plus
 *  `HomeHeldTrait` changes so visibility lists update immediately. */
export interface HomePieceSnapshot {
    version: number;
    geometryVersion: number;
    ground: GroundSurface | undefined;
    isGeometryDirty: boolean;
    isHeldDirty: boolean;
}

function createSnapshotQueries() {
    const Added = createAdded();
    const Changed = createChanged();
    return {
        addedPieces: createQuery(Added(PieceTrait)),
        addedGrounds: createQuery(Added(GroundTrait)),
        addedHeld: createQuery(Added(HomeHeldTrait)),
        changedPieceTransforms: createQuery(
            Changed(TransformTrait),
            PieceTrait,
        ),
    };
}
// The town footings and storey fills read this snapshot on the page alone.
// Defer their tracking masks until the first snapshot drains its changes.
let tracked: ReturnType<typeof createSnapshotQueries> | undefined;
const groundsQuery = createQuery(GroundTrait);
const caches = new WeakMap<World, HomePieceSnapshot>();

/** The ground surface on `world`, or undefined before it is laid. */
export function readGroundSurface(world: World): GroundSurface | undefined {
    let found: GroundSurface | undefined;
    readEach(world, groundsQuery, ([ground]) => {
        found ??= ground.surface as GroundSurface | undefined;
    });
    return found;
}

function drainChanges(world: World, snapshot: HomePieceSnapshot) {
    // oxlint-disable-next-line replay/module-state -- page-only queries, initialized on first snapshot, never room state
    const { addedPieces, addedGrounds, addedHeld, changedPieceTransforms } =
        (tracked ??= createSnapshotQueries());
    readEach(world, addedPieces, () => {
        snapshot.isGeometryDirty = true;
    });
    readEach(world, addedGrounds, () => {
        snapshot.isGeometryDirty = true;
    });
    readEach(world, changedPieceTransforms, () => {
        snapshot.isGeometryDirty = true;
    });
    readEach(world, addedHeld, () => {
        snapshot.isHeldDirty = true;
    });
}

/** `world`'s shared piece snapshot, bumped only when pieces, holds or ground change. */
export function readHomePieceSnapshot(world: World): HomePieceSnapshot {
    let snapshot = caches.get(world);
    if (!snapshot) {
        const created: HomePieceSnapshot = {
            version: 0,
            geometryVersion: 0,
            ground: undefined,
            isGeometryDirty: true,
            isHeldDirty: false,
        };
        const markGeometryDirty = () => {
            created.isGeometryDirty = true;
        };
        const markHeldDirty = () => {
            created.isHeldDirty = true;
        };
        //  Kept for the world's life, as `storeyFloors`'s index is.
        onTraitChange(world, PieceTrait, markGeometryDirty);
        onTraitRemove(world, PieceTrait, markGeometryDirty);
        onTraitChange(world, GroundTrait, markGeometryDirty);
        onTraitRemove(world, GroundTrait, markGeometryDirty);
        onTraitRemove(world, HomeHeldTrait, markHeldDirty);
        caches.set(world, created);
        snapshot = created;
    }
    drainChanges(world, snapshot);
    if (!snapshot.isGeometryDirty && !snapshot.isHeldDirty) return snapshot;
    if (snapshot.isGeometryDirty) {
        snapshot.isGeometryDirty = false;
        snapshot.ground = readGroundSurface(world);
        snapshot.geometryVersion++;
    }
    snapshot.isHeldDirty = false;
    snapshot.version++;
    return snapshot;
}
