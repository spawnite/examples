import { useFrame } from "@react-three/fiber";
import {
    readModelBounds,
    TransformTrait,
    useLoadingHold,
    useWorld,
    type EntityViewProps,
} from "@spawnite/engine";
import {
    createAdded,
    createQuery,
    onTraitChange,
    onTraitRemove,
    readEach,
    readUnixSeconds,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    hidePieceDraws,
    PieceDrawsView,
    PieceTrait,
} from "@spawnite/engine/building";
import {
    createElement,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
    type ComponentType,
} from "react";
import {
    Box3,
    Euler,
    type Group,
    type Material,
    type Mesh,
    type Object3D,
    Vector3,
    Vector4,
} from "three";
import type * as FadeDraw from "./HomeFadeDraw";
import {
    HomeHeldTrait,
    KilnTrait,
    RoofOwnerTrait,
    TableTierTrait,
} from "./traits";
import { LanternPieceTrait } from "../lantern/save";
import {
    readFadeEdge,
    readHomeFades,
    readPieceLantern,
    type HomeFade,
} from "./fade";
import { listCornerMetres, readPlacedRecord } from "./layout";
import {
    readHomePieceDraws,
    readRowWarmDraws,
    swingLeafSpecs,
    type HomePieceDraw,
    type RowWarmDraw,
} from "./pieceDraws";
import { HomePiece, isHomePiece } from "./pieces";
import {
    changeRowVisualDraws,
    commitRowVisualExchange,
    decideExchangeLooks,
    ExchangeLook,
    initRowVisualState,
    PieceSweepState,
    readCommittedRowSweep,
    removeRowVisual,
    RowBodySource,
    stepRowVisualFrame,
    type RowVisualState,
    type RowVisualTransition,
} from "./rowFadeState";
import { TableTier } from "./table";

export { PieceSweepState } from "./rowFadeState";

//  What a page draws of a night's sweep: each home piece dissolving as the
//  edge passes it and returning as it runs back, the ground behind the
//  edge turned to ash, and the grass and small growth parted inside it.
//  The room's `sweepHomes` takes the pieces' colliders and presses on the
//  same edge.

//  The materials the sweep draws with, its twins' and the ash's, are in
//  `HomeFadeDraw`, out of the first load with three's WebGPU build and its
//  node library.

/** The sweep's drawing code once it has landed. */
let landed: typeof FadeDraw | undefined;
let loading: Promise<typeof FadeDraw> | undefined;

/** Fetches the sweep's drawing code, once a page. */
export function loadFadeDraw() {
    loading ??= import("./HomeFadeDraw").then((draw) => {
        landed = draw;
        return draw;
    });
    return loading;
}

/** Stable `dressMaterial` callback for `<PieceDrawsView>` exchanges: wraps each
 *  mesh's worn material in its cached sweep dissolve twin once loaded. */
function dressSweepMaterial(worn: Material): Material {
    return landed ? landed.dressSweepMaterial(worn) : worn;
}

/** Stamps `vector` onto every mesh under `group` so its twin shader reads the
 *  piece's current sweep edge. No-ops while `HomeFadeDraw` has not landed, as
 *  no dissolve twin is worn without it. */
function stampSweepVector(group: Object3D | null, vector: Vector4) {
    if (!group || !landed) return;
    const key = landed.fadeKey;
    group.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh) mesh.userData[key] = vector;
    });
}

/** The sweep's drawing code did not load, so this page cannot draw a
 *  sweep every other page draws, and it stops on the game's failure
 *  screen, whose button reloads the page: a browser keeps a failed
 *  import's answer for the page's life, so only a reload tries it again. */
export class HomeFadeLoadError extends Error {
    constructor(cause: unknown) {
        super(
            "The night's sweep of a home could not load its code. Reload the page to try again.",
            { cause },
        );
        this.name = "HomeFadeLoadError";
    }
}

/** The sweep's drawing code, holding the page's load till it lands, so no
 *  page lifts its loading screen unable to draw a sweep, one that joins
 *  mid-night included, and its twins warm under the screen. */
function useFadeDraw(name: string) {
    const [draw, setDraw] = useState(landed);
    const [failure, setFailure] = useState<unknown>();
    useEffect(() => {
        let isMounted = true;
        loadFadeDraw().then(
            (loaded) => isMounted && setDraw(loaded),
            (error: unknown) => isMounted && setFailure(error),
        );
        return () => {
            isMounted = false;
        };
    }, []);
    useLoadingHold(name, !draw);
    if (failure !== undefined) throw new HomeFadeLoadError(failure);
    return draw;
}

/** Seconds a drawn clock may stray from the room's before it is set to
 *  it: past a tick or two of lag, so a hitch never runs the edge back. */
const clockSlackSeconds = 0.25;

/** The sweeps as one frame draws them: each with the vector its meshes
 *  read, and the smooth clock it was read at. */
interface DrawnSweeps {
    /** The frame's three clock, which marks it as read. */
    frame: number;
    seconds: number;
    fades: HomeFade[];
    vectors: Vector4[];
}

const drawn = new WeakMap<World, DrawnSweeps>();
/** Frames the sweeps were read in, which the warm-up's wait counts. */
let drawnFrame = 0;

/** Frames the sweeps were read in so far. */
export const readDrawnFrame = () => drawnFrame;

/** The sweeps `world` stands this frame, read once a frame whatever the
 *  number of pieces: its Unix clock carried on by the frame's seconds
 *  between ticks, so the edge moves smoothly at any frame rate. */
export function readDrawnSweeps(world: World, frame: number, delta: number) {
    let held = drawn.get(world);
    if (!held) {
        held = { frame: -1, seconds: 0, fades: [], vectors: [] };
        drawn.set(world, held);
    }
    if (held.frame === frame) return held;
    held.frame = frame;
    drawnFrame++;
    const room = readUnixSeconds(world);
    held.seconds += delta;
    if (Math.abs(held.seconds - room) > clockSlackSeconds) held.seconds = room;
    readHomeFades(world, held.fades);
    held.fades.forEach((fade, index) => {
        const vector = (held.vectors[index] ??= new Vector4());
        vector.set(fade.x, fade.z, readFadeEdge(fade, held.seconds), 1);
    });
    return held;
}
/** Metres past a piece's reach the edge's noise can carry a fragment. */
const edgeSlack = 1.2;

/** A mounted piece's sweep state and shader edge vector for the current pass. */
export interface DrawnPieceSweep {
    state: PieceSweepState;
    readonly vector: Vector4;
}

/** How far each state is into the fade: where two sweeps of a lantern
 *  meet a piece, the one further in draws it. */
const sweepOrder: Record<PieceSweepState, number> = {
    [PieceSweepState.Whole]: 0,
    [PieceSweepState.Sweeping]: 1,
    [PieceSweepState.Gone]: 2,
};
/** Frames a piece's meshes are listed again for after its view mounts
 *  new ones, as a kiln's does when it lights. */
const relistFrames = 4;

/** One mounted piece's fade, as the frame's pass draws it. */
interface FadingPiece {
    entity: Entity;
    group: Group;
    reach: number;
    worn: Map<Mesh, Mesh>;
    isLit: boolean;
    relistFrames: number;
    //  The edge its twins read, its own where the rim cuts it.
    vector: Vector4;
    /** The piece's latest drawn sweep state and edge vector, read by footings. */
    readonly drawn: DrawnPieceSweep;
    /** The lantern it is listed under, null while it has none. */
    lantern: Entity | null;
    /** The pass that last drew it. */
    drawnPass: number;
    /** The frame clock that last classified `drawn`. */
    drawnFrame: number;
}

/** One row-drawn piece's sweep state, hide hold and exchange mount. */
interface RowFadingPiece {
    entity: Entity;
    reach: number;
    vector: Vector4;
    /** Unified committed visual handoff state shared by the piece's body,
     *  split live parts, footings, and storey fill lights. */
    visual: RowVisualState;
    /** Latest classified target sweep state from the frame pass. */
    targetState: PieceSweepState;
    /** The piece's latest committed sweep state and edge vector, read by
     *  footings and storey fills. */
    readonly drawn: DrawnPieceSweep;
    /** The lantern it is listed under, null while it has none. */
    lantern: Entity | null;
    /** The pass that last classified it. */
    drawnPass: number;
    /** The frame clock that last classified `drawn`. */
    drawnFrame: number;
    /** Active `hidePieceDraws` release while `visual.isRowsHidden` is true. */
    releaseHide: (() => void) | null;
    /** The mounted `<PieceDrawsView>` group for the active exchange generation,
     *  once its models have loaded. */
    group: Group | null;
    /** Every `<PieceDrawsView>` group attached for this piece, accepted or
     *  not, with its generation, oldest first. Each holds the rows hidden,
     *  so `dressExchanges` decides which one draws. */
    mounted: Map<Group, number>;
    /** Cloned dressed meshes from the prior exchange attached synchronously to
     *  `frozenContainer` while a cold replacement draw warms, so neither the
     *  request frame nor any waiting frame goes blank. */
    frozenGroup: Group | null;
    /** Distinct `(model, material)` pairs this piece draws, queued for twin
     *  warming ahead of the sweep. */
    warmDraws: readonly RowWarmDraw[];
}

interface ExchangingRow {
    readonly row: RowFadingPiece;
    readonly generation: number;
}

const emptyExchanging: readonly ExchangingRow[] = Object.freeze([]);

/** A world's mounted and row-drawn pieces, sorted for the frame's one pass: a
 *  pass reads only the pieces a standing sweep's lantern owns, the few drawn
 *  other than whole, the kilns and those the warm-up has yet to list. One
 *  frame callback a piece ran 1,600 a frame at a 100 m view. */
interface FadingPieces {
    byEntity: Map<Entity, FadingPiece>;
    /** Each lantern's pieces, and null's for those not linked yet. */
    byLantern: Map<Entity | null, Set<FadingPiece>>;
    /** Pieces drawn other than whole, which a pass reads again. */
    unwhole: Set<FadingPiece>;
    /** Kilns, whose flame mounts once they light. */
    kilns: Set<FadingPiece>;
    /** Pieces whose meshes the warm-up lists over the next frames. */
    unlisted: Set<FadingPiece>;
    /** Row-drawn pieces tracked for sweep exchange and `readDrawnPieceSweep`. */
    rowByEntity: Map<Entity, RowFadingPiece>;
    /** Each lantern's row-drawn pieces, and null's for those not linked yet. */
    rowByLantern: Map<Entity | null, Set<RowFadingPiece>>;
    /** Row-drawn pieces currently sweeping or gone. */
    rowUnwhole: Set<RowFadingPiece>;
    /** Row-drawn pieces waiting to hand their `warmDraws` to `HomeFadeDraw`
     *  once it loads, drained so idle homes walk nothing each frame. */
    pendingWarmRows: Set<RowFadingPiece>;
    /** Row-drawn pieces currently mounted through `<PieceDrawsView>`. */
    exchanging: Set<RowFadingPiece>;
    /** Snapshot of `exchanging` read by `<HomeFadePieces>` via external store,
     *  carrying each row's active `exchangeGeneration` for React keys. */
    exchangingList: readonly ExchangingRow[];
    /** Always-mounted Three.js container where frozen exchange clones attach
     *  synchronously before `hidePieceDraws` hides the old exchange. */
    frozenContainer: Group | null;
    /** Subscribers notified when `exchangingList` changes. */
    exchangeListeners: Set<() => void>;
    /** Whether row-piece tracking is mounted on this world. */
    watchingRows: boolean;
    /** Entities whose lantern link changed or went since the last pass. */
    relinked: Set<Entity>;
    pass: number;
}

const fadingByWorld = new WeakMap<World, FadingPieces>();

function readFadingPieces(world: World): FadingPieces {
    let pieces = fadingByWorld.get(world);
    if (!pieces) {
        pieces = {
            byEntity: new Map(),
            byLantern: new Map(),
            unwhole: new Set(),
            kilns: new Set(),
            unlisted: new Set(),
            rowByEntity: new Map(),
            rowByLantern: new Map(),
            rowUnwhole: new Set(),
            pendingWarmRows: new Set(),
            exchanging: new Set(),
            exchangingList: emptyExchanging,
            frozenContainer: null,
            exchangeListeners: new Set(),
            watchingRows: false,
            relinked: new Set(),
            pass: 0,
        };
        fadingByWorld.set(world, pieces);
    }
    return pieces;
}

function publishExchanging(pieces: FadingPieces) {
    pieces.exchangingList =
        pieces.exchanging.size === 0
            ? emptyExchanging
            : [...pieces.exchanging].map((row) => ({
                  row,
                  generation: row.visual.exchangeGeneration,
              }));
    for (const listener of pieces.exchangeListeners) listener();
}

function detachFrozenGroup(rowPiece: RowFadingPiece) {
    if (!rowPiece.frozenGroup) return;
    rowPiece.frozenGroup.visible = false;
    rowPiece.frozenGroup.removeFromParent();
    rowPiece.frozenGroup = null;
}

function cloneFrozenExchange(source: Group, vector: Vector4): Group {
    const cloned = source.clone(true);
    cloned.visible = true;
    stampSweepVector(cloned, vector);
    return cloned;
}

function attachFrozenGroup(pieces: FadingPieces, rowPiece: RowFadingPiece) {
    if (!rowPiece.group || rowPiece.frozenGroup) return;
    const cloned = cloneFrozenExchange(rowPiece.group, rowPiece.vector);
    const parent = pieces.frozenContainer ?? rowPiece.group.parent;
    parent?.add(cloned);
    rowPiece.frozenGroup = cloned;
}

/** Applies `transition` from `rowFadeState` synchronously, attaching any frozen
 *  clone BEFORE acquiring a hide hold so no frame draws blank. */
function applyRowVisualEffects(
    world: World,
    pieces: FadingPieces,
    rowPiece: RowFadingPiece,
    transition: RowVisualTransition,
): boolean {
    const { state, effects } = transition;
    rowPiece.visual = state;
    rowPiece.drawn.state = state.committed;
    if (effects.cloneFrozen) {
        attachFrozenGroup(pieces, rowPiece);
    }
    if (effects.dropFrozen) {
        detachFrozenGroup(rowPiece);
    }
    if (effects.acquireHide && !rowPiece.releaseHide) {
        rowPiece.releaseHide = hidePieceDraws(world, rowPiece.entity);
    }
    if (effects.releaseHide && rowPiece.releaseHide) {
        rowPiece.releaseHide();
        rowPiece.releaseHide = null;
    }
    if (state.isExchanging) {
        pieces.exchanging.add(rowPiece);
    } else {
        pieces.exchanging.delete(rowPiece);
    }
    dressExchanges(rowPiece);
    return effects.exchangeChanged;
}

//  Written in place for each dress.
const mountedGenerations: number[] = [];

/** Gives each of `rowPiece`'s mounted exchange groups the look
 *  `decideExchangeLooks` decides from its state, so one body draws the
 *  piece in every frame: the edge, whole in place of the rows its hold
 *  hides, or nothing.
 *  ponytail: the engine's exchange hold ends only at unmount and its frame
 *  pass shows the group itself, so the game stands a group whole or hides
 *  its draws' meshes. An engine call that hands a piece back to its rows
 *  at once would take this over. */
function dressExchanges(rowPiece: RowFadingPiece) {
    if (rowPiece.mounted.size === 0 || !landed) return;
    mountedGenerations.length = 0;
    for (const generation of rowPiece.mounted.values())
        mountedGenerations.push(generation);
    const looks = decideExchangeLooks(rowPiece.visual, mountedGenerations);
    let index = 0;
    for (const group of rowPiece.mounted.keys()) {
        const look = looks[index++];
        if (look !== ExchangeLook.None)
            stampSweepVector(
                group,
                look === ExchangeLook.Edge
                    ? rowPiece.vector
                    : landed.wholeSweep,
            );
        //  The engine sets the group's own visibility each frame, so a group
        //  that draws nothing hides its draws instead.
        for (const draw of group.children)
            draw.visible = look !== ExchangeLook.None;
    }
}

/** Lists `piece` under `lantern` in `byLantern`. */
function listUnderMap<T extends { lantern: Entity | null }>(
    byLantern: Map<Entity | null, Set<T>>,
    piece: T,
    lantern: Entity | null,
) {
    unlistFromMap(byLantern, piece);
    piece.lantern = lantern;
    let list = byLantern.get(lantern);
    if (!list) byLantern.set(lantern, (list = new Set()));
    list.add(piece);
}

/** Takes `piece` off its lantern's list, and the list off with its last
 *  piece, so a page that sees lanterns planted and packed keeps none. */
function unlistFromMap<T extends { lantern: Entity | null }>(
    byLantern: Map<Entity | null, Set<T>>,
    piece: T,
) {
    const list = byLantern.get(piece.lantern);
    if (!list) return;
    list.delete(piece);
    if (list.size === 0) byLantern.delete(piece.lantern);
}

/** Lists `piece` under `lantern` in `pieces`. */
function listUnder(
    pieces: FadingPieces,
    piece: FadingPiece,
    lantern: Entity | null,
) {
    listUnderMap(pieces.byLantern, piece, lantern);
}

/** Takes `piece` off its lantern's list. */
function unlist(pieces: FadingPieces, piece: FadingPiece) {
    unlistFromMap(pieces.byLantern, piece);
}

/** Hears each lantern link of `world` set or taken off, so the next pass
 *  lists its piece again, with every tracked piece read once at the start
 *  for a link set while nobody listened. A first link is read by the pass
 *  of the unlinked pieces. Answers the call that stops it. */
function watchLinks(world: World) {
    const pieces = readFadingPieces(world);
    for (const entity of pieces.byEntity.keys()) pieces.relinked.add(entity);
    for (const entity of pieces.rowByEntity.keys()) pieces.relinked.add(entity);
    const hear = (entity: Entity) => {
        if (pieces.byEntity.has(entity) || pieces.rowByEntity.has(entity))
            pieces.relinked.add(entity);
    };
    const stops = [
        onTraitChange(world, LanternPieceTrait, hear),
        onTraitRemove(world, LanternPieceTrait, hear),
    ];
    return () => {
        for (const stop of stops) stop();
    };
}

const rowPiecesQuery = createQuery(PieceTrait);

function createAddedRowQueries() {
    const Added = createAdded();
    return {
        addedPieces: createQuery(Added(PieceTrait)),
        addedLinks: createQuery(Added(LanternPieceTrait)),
    };
}

let addedRowQueries: ReturnType<typeof createAddedRowQueries> | undefined;

function drainAddedRowPieces(world: World, pieces: FadingPieces) {
    // oxlint-disable-next-line replay/module-state -- page-only queries, initialized on first row watch, never room state
    const { addedPieces, addedLinks } = (addedRowQueries ??=
        createAddedRowQueries());
    readEach(world, addedPieces, (_traits, entity) => {
        registerRowPiece(world, pieces, entity);
    });
    readEach(world, addedLinks, (_traits, entity) => {
        if (pieces.rowByEntity.has(entity)) pieces.relinked.add(entity);
    });
}

function readEntityStaticDraws(entity: Entity): readonly HomePieceDraw[] {
    const record = entity.get(PieceTrait);
    if (!record || !isHomePiece(record.piece)) return [];
    return readHomePieceDraws(record.piece, {
        record,
        roofOwner: entity.get(RoofOwnerTrait)?.owner || record.placedBy,
        tableTier: entity.get(TableTierTrait)?.tier ?? TableTier.One,
    });
}

function readEntityRowWarmDraws(entity: Entity): readonly RowWarmDraw[] {
    return readRowWarmDraws(readEntityStaticDraws(entity));
}

function refreshRowPieceDraws(
    world: World,
    pieces: FadingPieces,
    rowPiece: RowFadingPiece,
) {
    rowPiece.reach = -1;
    const nextWarmDraws = readEntityRowWarmDraws(rowPiece.entity);
    rowPiece.warmDraws = nextWarmDraws;
    if (landed) {
        if (nextWarmDraws.length > 0) {
            landed.requestRowWarmDraws(nextWarmDraws);
        }
        pieces.pendingWarmRows.delete(rowPiece);
    } else if (nextWarmDraws.length > 0) {
        pieces.pendingWarmRows.add(rowPiece);
    }
    const isWarm =
        nextWarmDraws.length === 0 ||
        (landed?.areRowDrawsWarm(nextWarmDraws) ?? false);
    const transition = changeRowVisualDraws(rowPiece.visual, {
        hasDraws: nextWarmDraws.length > 0,
        isWarm,
        hasLiveGroup: rowPiece.group !== null,
    });
    if (applyRowVisualEffects(world, pieces, rowPiece, transition)) {
        publishExchanging(pieces);
    }
}

function registerRowPiece(world: World, pieces: FadingPieces, entity: Entity) {
    const record = entity.get(PieceTrait);
    //  Only a home piece draws as the kit's rows.
    if (!record || record.isStored || !isHomePiece(record.piece)) {
        unregisterRowPiece(world, pieces, entity);
        return;
    }
    const existing = pieces.rowByEntity.get(entity);
    if (existing) {
        refreshRowPieceDraws(world, pieces, existing);
        return;
    }
    const vector = new Vector4();
    const warmDraws = readEntityRowWarmDraws(entity);
    const isHeld = entity.has(HomeHeldTrait);
    const visual = initRowVisualState(isHeld);
    const rowPiece: RowFadingPiece = {
        entity,
        reach: -1,
        vector,
        visual,
        targetState: isHeld ? PieceSweepState.Gone : PieceSweepState.Whole,
        drawn: {
            state: visual.committed,
            vector,
        },
        lantern: null,
        drawnPass: -1,
        drawnFrame: -1,
        //  A late joiner who first sees a piece held gone acquires a hide hold
        //  at once so removing `HomeHeldTrait` while a sweep still crosses the
        //  piece never flashes whole rows before `<PieceDrawsView>` commits.
        releaseHide: visual.isRowsHidden ? hidePieceDraws(world, entity) : null,
        group: null,
        mounted: new Map(),
        frozenGroup: null,
        warmDraws,
    };
    if (warmDraws.length > 0) {
        if (landed) landed.requestRowWarmDraws(warmDraws);
        else pieces.pendingWarmRows.add(rowPiece);
    }
    pieces.rowByEntity.set(entity, rowPiece);
    listUnderMap(pieces.rowByLantern, rowPiece, readPieceLantern(entity));
    if (isHeld) pieces.rowUnwhole.add(rowPiece);
}

function unregisterRowPiece(
    world: World,
    pieces: FadingPieces,
    entity: Entity,
) {
    const rowPiece = pieces.rowByEntity.get(entity);
    if (!rowPiece) return;
    pieces.rowByEntity.delete(entity);
    unlistFromMap(pieces.rowByLantern, rowPiece);
    pieces.rowUnwhole.delete(rowPiece);
    pieces.pendingWarmRows.delete(rowPiece);
    rowPiece.group = null;
    rowPiece.mounted.clear();
    if (
        applyRowVisualEffects(
            world,
            pieces,
            rowPiece,
            removeRowVisual(rowPiece.visual),
        )
    ) {
        publishExchanging(pieces);
    }
}

/** Tracks row-drawn pieces in `world` so sweeps hide or exchange their rows
 *  and `readDrawnPieceSweep` classifies them even when no React view is
 *  mounted. */
function watchRowPieces(world: World) {
    const pieces = readFadingPieces(world);
    pieces.watchingRows = true;
    //  Prime the page-only Added queries before scanning existing pieces so
    //  the initial scan and subsequent incremental drains stay in step.
    drainAddedRowPieces(world, pieces);
    readEach(world, rowPiecesQuery, (_traits, entity) => {
        registerRowPiece(world, pieces, entity);
    });
    const refreshTracked = (entity: Entity) => {
        const rowPiece = pieces.rowByEntity.get(entity);
        if (rowPiece) refreshRowPieceDraws(world, pieces, rowPiece);
    };
    const stops = [
        onTraitChange(world, PieceTrait, (entity) =>
            registerRowPiece(world, pieces, entity),
        ),
        onTraitRemove(world, PieceTrait, (entity) =>
            unregisterRowPiece(world, pieces, entity),
        ),
        onTraitChange(world, RoofOwnerTrait, refreshTracked),
        onTraitRemove(world, RoofOwnerTrait, refreshTracked),
        onTraitChange(world, TableTierTrait, refreshTracked),
        onTraitRemove(world, TableTierTrait, refreshTracked),
    ];
    return () => {
        pieces.watchingRows = false;
        for (const stop of stops) stop();
        let changed = false;
        for (const rowPiece of pieces.rowByEntity.values()) {
            rowPiece.group = null;
            rowPiece.mounted.clear();
            if (
                applyRowVisualEffects(
                    world,
                    pieces,
                    rowPiece,
                    removeRowVisual(rowPiece.visual),
                )
            ) {
                changed = true;
            }
        }
        pieces.rowByEntity.clear();
        pieces.rowByLantern.clear();
        pieces.rowUnwhole.clear();
        pieces.pendingWarmRows.clear();
        if (changed || pieces.exchanging.size > 0) {
            pieces.exchanging.clear();
            publishExchanging(pieces);
        }
    };
}

/** Lists `entity`'s view, drawn in `group`, for the frame's pass, and
 *  answers the call that takes it off. */
function addFadingPiece(world: World, entity: Entity, group: Group) {
    const pieces = readFadingPieces(world);
    const vector = new Vector4();
    const rowPiece = pieces.rowByEntity.get(entity);
    if (rowPiece) rowPiece.reach = -1;
    const isInitiallyGone =
        entity.has(HomeHeldTrait) ||
        rowPiece?.drawn.state === PieceSweepState.Gone;
    const piece: FadingPiece = {
        entity,
        group,
        reach: -1,
        worn: new Map(),
        isLit: false,
        relistFrames: 0,
        vector,
        drawn: {
            state: isInitiallyGone
                ? PieceSweepState.Gone
                : PieceSweepState.Whole,
            vector,
        },
        lantern: null,
        drawnPass: -1,
        drawnFrame: -1,
    };
    if (isInitiallyGone) {
        group.visible = false;
        pieces.unwhole.add(piece);
    }
    pieces.byEntity.set(entity, piece);
    listUnder(pieces, piece, readPieceLantern(entity));
    pieces.unlisted.add(piece);
    if (entity.has(KilnTrait)) pieces.kilns.add(piece);
    return () => {
        if (pieces.byEntity.get(entity) === piece)
            pieces.byEntity.delete(entity);
        const tracked = pieces.rowByEntity.get(entity);
        if (tracked) tracked.reach = -1;
        unlist(pieces, piece);
        pieces.unwhole.delete(piece);
        pieces.kilns.delete(piece);
        pieces.unlisted.delete(piece);
    };
}

/** The fade pass's frame priority: after the engine's world step, so a
 *  trait the step wrote, such as a held piece, draws in the same frame, and
 *  before the building rows' drain, so a hide the pass releases reaches the
 *  row sets before that frame renders. No other frame callback takes it, so
 *  mount order decides nothing.
 *  ponytail: both neighbours are literals no check reads: the step's
 *  `useFrame` at -0.25 in `packages/engine/src/components/Frameloop.tsx`
 *  and the drain's default 0 in the building plugin's `BuildingView.tsx`.
 *  This value must stay strictly between them. An exported step priority
 *  from the engine would let the game and its probe import it. */
export const fadePassPriority = -0.0625;

const heldPieces = createQuery(HomeHeldTrait);
//  The lanterns a pass's sweeps take, deduplicated.
const sweptLanterns = new Set<Entity>();

/** Draws every mounted piece of `world` its sweeps reach, once a frame. */
function drawFadingPieces(world: World, frame: number, delta: number) {
    const pieces = readFadingPieces(world);
    const pass = ++pieces.pass;
    //  A kiln's flame mounts once it lights, a render or two after its
    //  queue fills, so its meshes are listed again over the next few
    //  frames and the flame warms before any bell.
    for (const piece of pieces.kilns) {
        const isLit = (piece.entity.get(KilnTrait)?.queue.length ?? 0) > 0;
        if (isLit === piece.isLit) continue;
        piece.isLit = isLit;
        piece.relistFrames = relistFrames;
        pieces.unlisted.add(piece);
    }
    for (const piece of pieces.unlisted) {
        piece.relistFrames = Math.max(piece.relistFrames - 1, 0);
        const isListed =
            landed?.listWarmParts(piece.group, piece.entity) ?? false;
        if (isListed && piece.relistFrames === 0) pieces.unlisted.delete(piece);
    }
    if (pieces.watchingRows) {
        drainAddedRowPieces(world, pieces);
        if (landed && pieces.pendingWarmRows.size > 0) {
            for (const rowPiece of pieces.pendingWarmRows) {
                if (rowPiece.warmDraws.length > 0) {
                    landed.requestRowWarmDraws(rowPiece.warmDraws);
                }
            }
            pieces.pendingWarmRows.clear();
        }
    }
    //  Linked to another lantern, or to none, since the last pass: listed
    //  again, and drawn this pass where it stands other than whole.
    for (const entity of pieces.relinked) {
        const piece = pieces.byEntity.get(entity);
        if (piece) listUnder(pieces, piece, readPieceLantern(entity));
        const rowPiece = pieces.rowByEntity.get(entity);
        if (rowPiece)
            listUnderMap(
                pieces.rowByLantern,
                rowPiece,
                readPieceLantern(entity),
            );
    }
    pieces.relinked.clear();
    const sweeps = readDrawnSweeps(world, frame, delta);
    let exchangeChanged = false;
    //  The room keeps it gone for a character inside it, past whatever
    //  edge the sweeps draw. Hold rows hidden before dropping any exchange so
    //  removing `HomeHeldTrait` mid-sweep never flashes whole rows.
    readEach(world, heldPieces, (_traits, entity) => {
        const piece = pieces.byEntity.get(entity);
        if (piece) {
            piece.drawnPass = pass;
            piece.drawnFrame = sweeps.frame;
            piece.drawn.state = PieceSweepState.Gone;
            if (piece.worn.size > 0) wearOwn(piece.worn);
            piece.group.visible = false;
            pieces.unwhole.add(piece);
        }
        const rowPiece = pieces.rowByEntity.get(entity);
        if (rowPiece) {
            rowPiece.drawnPass = pass;
            rowPiece.drawnFrame = sweeps.frame;
            rowPiece.targetState = PieceSweepState.Gone;
            const transition = stepRowVisualFrame(rowPiece.visual, {
                target: PieceSweepState.Gone,
                isWarm: false,
            });
            if (applyRowVisualEffects(world, pieces, rowPiece, transition)) {
                exchangeChanged = true;
            }
            pieces.rowUnwhole.add(rowPiece);
        }
    });
    if (
        sweeps.fades.length === 0 &&
        pieces.unwhole.size === 0 &&
        pieces.rowUnwhole.size === 0
    ) {
        if (exchangeChanged) publishExchanging(pieces);
        return;
    }
    //  Classify row pieces before mounted live views so live-part kinds read
    //  one shared reach, state, and edge vector.
    for (const rowPiece of pieces.rowUnwhole)
        if (drawRowPiece(world, pieces, rowPiece, sweeps))
            exchangeChanged = true;
    for (const piece of pieces.unwhole)
        if (drawPiece(world, pieces, piece, sweeps)) exchangeChanged = true;
    sweptLanterns.clear();
    for (const fade of sweeps.fades)
        if (fade.lantern) sweptLanterns.add(fade.lantern);
    //  A piece listed before its link came is listed again once it has
    //  one, and drawn this pass where its lantern's sweep stands.
    const unlinked = pieces.byLantern.get(null);
    if (unlinked)
        for (const piece of unlinked) {
            const lantern = readPieceLantern(piece.entity);
            if (lantern) listUnder(pieces, piece, lantern);
        }
    const unlinkedRows = pieces.rowByLantern.get(null);
    if (unlinkedRows)
        for (const rowPiece of unlinkedRows) {
            const lantern = readPieceLantern(rowPiece.entity);
            if (lantern) listUnderMap(pieces.rowByLantern, rowPiece, lantern);
        }
    for (const lantern of sweptLanterns) {
        for (const rowPiece of pieces.rowByLantern.get(lantern) ?? [])
            if (drawRowPiece(world, pieces, rowPiece, sweeps))
                exchangeChanged = true;
        for (const piece of pieces.byLantern.get(lantern) ?? [])
            if (drawPiece(world, pieces, piece, sweeps)) exchangeChanged = true;
    }
    if (exchangeChanged) publishExchanging(pieces);
}

interface ClassifyPieceSweepOptions {
    readonly sweeps: DrawnSweeps;
    readonly lantern: Entity | null;
    readonly outVector: Vector4;
}

/** Pure sweep classification for `entity` with horizontal `reach` against
 *  `sweeps` with zero rendering side effects. Writes the active shader edge
 *  into `outVector` when sweeping. */
function classifyEntitySweep(
    entity: Entity,
    reach: number,
    { sweeps, lantern, outVector }: ClassifyPieceSweepOptions,
): PieceSweepState {
    if (entity.has(HomeHeldTrait)) return PieceSweepState.Gone;
    const at = entity.get(TransformTrait)?.position;
    if (!at) return PieceSweepState.Whole;
    let sweepState: PieceSweepState = PieceSweepState.Whole;
    let source: Vector4 | undefined;
    let sourceEdge = -Infinity;
    for (let index = 0; index < sweeps.fades.length; index++) {
        const fade = sweeps.fades[index];
        //  A sweep takes its own lantern's pieces alone.
        if (!lantern || fade.lantern !== lantern) continue;
        const distance = Math.hypot(at.x - fade.x, at.z - fade.z);
        //  The room takes a piece by its centre, so one at the rim or past
        //  it stands whole.
        if (distance >= fade.radius) continue;
        const near = distance - reach - edgeSlack;
        const far = distance + reach + edgeSlack;
        const edge = readPieceEdge(
            sweeps.vectors[index].z,
            far,
            fade.radius,
            reach,
        );
        const each =
            edge <= near
                ? PieceSweepState.Whole
                : edge >= far
                  ? PieceSweepState.Gone
                  : PieceSweepState.Sweeping;
        //  Of two sweeps crossing it, the outermost edge draws it.
        if (
            sweepOrder[each] > sweepOrder[sweepState] ||
            (each === sweepState && edge > sourceEdge)
        ) {
            sweepState = each;
            source = sweeps.vectors[index];
            sourceEdge = edge;
        }
    }
    if (source && sweepState === PieceSweepState.Sweeping) {
        outVector.copy(source).setZ(sourceEdge);
    }
    return sweepState;
}

/** Pure sweep classification for a mounted `piece`. */
function classifyPieceSweep(
    piece: FadingPiece,
    options: ClassifyPieceSweepOptions,
): PieceSweepState {
    const at = piece.entity.get(TransformTrait)?.position;
    if (!at) return PieceSweepState.Whole;
    if (piece.reach < 0) piece.reach = readReach(piece.group, at, piece.entity);
    return classifyEntitySweep(piece.entity, piece.reach, options);
}

/** Pure sweep classification for a row-drawn `rowPiece`, unioning its static
 *  draws' model bounds with any mounted live view once per mount so rows and
 *  live parts share one reach without walking `Box3.setFromObject` each pass. */
function classifyRowSweep(
    pieces: FadingPieces,
    rowPiece: RowFadingPiece,
    options: ClassifyPieceSweepOptions,
): PieceSweepState {
    const at = rowPiece.entity.get(TransformTrait)?.position;
    if (!at) return PieceSweepState.Whole;
    if (rowPiece.reach < 0) {
        const liveGroup = pieces.byEntity.get(rowPiece.entity)?.group ?? null;
        rowPiece.reach = readRowReach(rowPiece.entity, at, liveGroup);
    }
    return classifyEntitySweep(rowPiece.entity, rowPiece.reach, options);
}

/** Draws `rowPiece` as `sweeps` reach it this pass, once a pass. Returns
 *  whether the active `<PieceDrawsView>` exchange set changed. */
function drawRowPiece(
    world: World,
    pieces: FadingPieces,
    rowPiece: RowFadingPiece,
    sweeps: DrawnSweeps,
): boolean {
    if (rowPiece.drawnPass === pieces.pass) return false;
    rowPiece.drawnPass = pieces.pass;
    const at = rowPiece.entity.get(TransformTrait)?.position;
    if (!at) return false;
    const target = classifyRowSweep(pieces, rowPiece, {
        sweeps,
        lantern: rowPiece.lantern,
        outVector: rowPiece.vector,
    });
    rowPiece.drawnFrame = sweeps.frame;
    rowPiece.targetState = target;
    const isWarm =
        target === PieceSweepState.Sweeping
            ? (landed?.areRowDrawsWarm(rowPiece.warmDraws) ?? false)
            : false;
    const transition = stepRowVisualFrame(rowPiece.visual, { target, isWarm });
    const exchangeChanged = applyRowVisualEffects(
        world,
        pieces,
        rowPiece,
        transition,
    );
    if (
        rowPiece.visual.body === RowBodySource.FrozenClone &&
        rowPiece.frozenGroup
    ) {
        stampSweepVector(rowPiece.frozenGroup, rowPiece.vector);
    }
    if (target === PieceSweepState.Whole) {
        pieces.rowUnwhole.delete(rowPiece);
    } else {
        pieces.rowUnwhole.add(rowPiece);
    }
    return exchangeChanged;
}

/** Synchronizes a live-part view (`piece`) to its row piece's committed
 *  `<PieceDrawsView>` handoff in the exact same React commit, so a door leaf
 *  or torch flame never reveals or dissolves a frame ahead of its static body. */
function syncLivePartOnRowCommit(pieces: FadingPieces, row: RowFadingPiece) {
    if (
        !row.group ||
        row.visual.body !== RowBodySource.Exchange ||
        row.visual.committed !== PieceSweepState.Sweeping
    ) {
        return;
    }
    const piece = pieces.byEntity.get(row.entity);
    if (!piece) return;
    piece.reach = row.reach;
    piece.vector.copy(row.vector);
    piece.drawn.state = PieceSweepState.Sweeping;
    landed?.wearTwins(piece.group, piece.worn, piece.vector);
    piece.group.visible = true;
    pieces.unwhole.add(piece);
}

/** Draws `piece` as `sweeps` reach it this pass, once a pass. On the rows arm,
 *  a live-part view whose entity is tracked in `rowByEntity` reads its row
 *  record's single committed visual state (`rowPiece.visual.committed`), so
 *  static body, live parts, footings, and fill lights move together. */
function drawPiece(
    world: World,
    pieces: FadingPieces,
    piece: FadingPiece,
    sweeps: DrawnSweeps,
): boolean {
    if (piece.drawnPass === pieces.pass) return false;
    piece.drawnPass = pieces.pass;
    const group = piece.group;
    const at = piece.entity.get(TransformTrait)?.position;
    if (!at) return false;
    let exchangeChanged = false;
    const rowPiece = pieces.rowByEntity.get(piece.entity);
    let sweepState: PieceSweepState;
    if (rowPiece) {
        if (rowPiece.drawnPass !== pieces.pass) {
            exchangeChanged = drawRowPiece(world, pieces, rowPiece, sweeps);
        }
        sweepState = rowPiece.visual.committed;
        piece.reach = rowPiece.reach;
        piece.vector.copy(rowPiece.vector);
    } else {
        sweepState = classifyPieceSweep(piece, {
            sweeps,
            lantern: piece.lantern,
            outVector: piece.vector,
        });
    }
    piece.drawnFrame = sweeps.frame;
    piece.drawn.state = sweepState;
    if (sweepState === PieceSweepState.Whole) {
        if (piece.worn.size > 0) wearOwn(piece.worn);
        group.visible = true;
        if (rowPiece && rowPiece.targetState !== PieceSweepState.Whole) {
            pieces.unwhole.add(piece);
        } else {
            pieces.unwhole.delete(piece);
        }
    } else if (sweepState === PieceSweepState.Gone) {
        if (piece.worn.size > 0) wearOwn(piece.worn);
        group.visible = false;
        pieces.unwhole.add(piece);
    } else {
        landed?.wearTwins(group, piece.worn, piece.vector);
        group.visible = true;
        pieces.unwhole.add(piece);
    }
    return exchangeChanged;
}

const scratchReadVector = new Vector4();
const scratchReadSweep: DrawnPieceSweep = {
    state: PieceSweepState.Whole,
    vector: scratchReadVector,
};

/** `entity`'s committed sweep state and edge vector for the current frame, or
 *  null when `entity` has neither a mounted fading piece view nor a tracked
 *  row piece. Pure read-only: when read before `HomeFadePieces` runs on the
 *  same frame, classifies the target and maps it through
 *  `readCommittedRowSweep` so footings and storey fills always read the
 *  committed visual state rather than a pending transition. */
export function readDrawnPieceSweep(
    world: World,
    entity: Entity,
): Readonly<DrawnPieceSweep> | null {
    const pieces = fadingByWorld.get(world);
    if (!pieces) return null;
    const held = drawn.get(world);
    const rowPiece = pieces.rowByEntity.get(entity);
    if (rowPiece) {
        if (!held || rowPiece.drawnFrame === held.frame) return rowPiece.drawn;
        const target = entity.has(HomeHeldTrait)
            ? PieceSweepState.Gone
            : held.fades.length === 0
              ? PieceSweepState.Whole
              : classifyRowSweep(pieces, rowPiece, {
                    sweeps: held,
                    lantern: readPieceLantern(entity),
                    outVector: scratchReadVector,
                });
        scratchReadSweep.state = readCommittedRowSweep(rowPiece.visual, target);
        return scratchReadSweep;
    }
    const piece = pieces.byEntity.get(entity);
    if (!piece) return null;
    if (!held || piece.drawnFrame === held.frame) return piece.drawn;
    if (entity.has(HomeHeldTrait)) {
        scratchReadSweep.state = PieceSweepState.Gone;
        return scratchReadSweep;
    }
    if (held.fades.length === 0) {
        scratchReadSweep.state = PieceSweepState.Whole;
        return scratchReadSweep;
    }
    scratchReadSweep.state = classifyPieceSweep(piece, {
        sweeps: held,
        lantern: readPieceLantern(entity),
        outVector: scratchReadVector,
    });
    return scratchReadSweep;
}

/** Mounts `<PieceDrawsView>` for one sweeping row piece generation, finishing
 *  the handoff in `useLayoutEffect` right after `<PieceMeshes>` and
 *  `<HoldExchange>` commit so only the latest requested generation drops any
 *  frozen clone, releases `hidePieceDraws`, reveals the exchange, and
 *  synchronizes split live parts and dependent views in one commit. */
function SweepingRowExchange({
    pieces,
    row,
    generation,
}: {
    pieces: FadingPieces;
    row: RowFadingPiece;
    generation: number;
}) {
    const world = useWorld();
    const mountedGroupRef = useRef<Group | null>(null);
    const isMountedRef = useRef(false);
    const [, setCommitSeq] = useState(0);
    const onGroup = useCallback(
        (group: Group | null) => {
            if (group) {
                mountedGroupRef.current = group;
                //  Its hold hides the rows from this commit, so it takes its
                //  look before any frame draws: whole in their place, or
                //  nothing where another body draws.
                row.mounted.set(group, generation);
                dressExchanges(row);
                if (generation !== row.visual.exchangeGeneration) return;
                //  When `<PieceDrawsView>` unsuspends after our initial commit,
                //  schedule a synchronous commit-phase flush so our layout
                //  effect finishes the handoff right after `<HoldExchange>`.
                if (isMountedRef.current) {
                    setCommitSeq((seq) => seq + 1);
                }
            } else {
                const prev = mountedGroupRef.current;
                mountedGroupRef.current = null;
                if (!prev) return;
                row.mounted.delete(prev);
                if (row.group === prev) row.group = null;
                dressExchanges(row);
            }
        },
        [generation, row],
    );
    useLayoutEffect(() => {
        isMountedRef.current = true;
        const group = mountedGroupRef.current;
        if (!group) return;
        const result = commitRowVisualExchange(row.visual, {
            generation,
            target: row.targetState,
            isWarm: landed?.areRowDrawsWarm(row.warmDraws) ?? false,
        });
        if (!result.accepted) {
            if (applyRowVisualEffects(world, pieces, row, result)) {
                publishExchanging(pieces);
            }
            return;
        }
        row.group = group;
        applyRowVisualEffects(world, pieces, row, result);
        syncLivePartOnRowCommit(pieces, row);
    });
    return (
        <PieceDrawsView
            entity={row.entity}
            dressMaterial={dressSweepMaterial}
            ref={onGroup}
        />
    );
}

/** The night's fade of every home piece this page draws: one frame
 *  callback for them all, mounted once beside the sweep's ground, plus
 *  `<PieceDrawsView>` exchanges only for row pieces currently crossed by an
 *  active sweep edge, and a persistent container for synchronously attached
 *  frozen exchange clones. */
export function HomeFadePieces() {
    const world = useWorld();
    const pieces = readFadingPieces(world);
    useLayoutEffect(() => {
        const stopRows = watchRowPieces(world);
        const stopLinks = watchLinks(world);
        return () => {
            stopLinks();
            stopRows();
        };
    }, [world]);
    useFrame(
        (three, delta) =>
            drawFadingPieces(world, three.clock.elapsedTime, delta),
        fadePassPriority,
    );
    const setFrozenContainer = useCallback(
        (group: Group | null) => {
            pieces.frozenContainer = group;
        },
        [pieces],
    );
    const subscribe = useCallback(
        (listener: () => void) => {
            pieces.exchangeListeners.add(listener);
            return () => {
                pieces.exchangeListeners.delete(listener);
            };
        },
        [pieces],
    );
    const exchanging = useSyncExternalStore(
        subscribe,
        () => pieces.exchangingList,
    );
    return (
        <>
            <group ref={setFrozenContainer} name="home-fade-frozen" />
            {exchanging.map(({ row, generation }) => (
                <SweepingRowExchange
                    key={`${row.entity}:${generation}`}
                    pieces={pieces}
                    row={row}
                    generation={generation}
                />
            ))}
        </>
    );
}

/** Test-only direct mount of `SweepingRowExchange` with a caller-supplied
 *  `generation` so renderer probes can verify stale-generation boundary
 *  behavior directly without relying on React's lane scheduling. */
export function StaleRowExchangeForTest({
    entity,
    generation,
}: {
    entity: Entity;
    generation: number;
}) {
    const world = useWorld();
    const pieces = readFadingPieces(world);
    const row = pieces.rowByEntity.get(entity);
    if (!row) return null;
    return (
        <SweepingRowExchange
            pieces={pieces}
            row={row}
            generation={generation}
        />
    );
}

/** `view`, a home piece's, dissolving in a night's sweep: its meshes wear
 *  their materials' twins while an edge crosses the piece, and the piece
 *  draws nothing once the edge has passed all of it. `HomeFadePieces`
 *  draws it. */
export function withHomeFade(
    view: ComponentType<EntityViewProps>,
): ComponentType<EntityViewProps> {
    function Fading(props: EntityViewProps) {
        const world = useWorld();
        const groupRef = useRef<Group>(null);
        const { entity } = props;
        useLayoutEffect(() => {
            const group = groupRef.current;
            if (!group) return;
            return addFadingPiece(world, entity, group);
        }, [world, entity]);
        return <group ref={groupRef}>{createElement(view, props)}</group>;
    }
    Fading.displayName = `HomeFade(${view.displayName ?? view.name})`;
    return Fading;
}
/** The edge a piece dissolves along: the sweep's own, and for a piece
 *  whose far end stands past the rim, the edge run on beyond it over the
 *  stretch before the rim, so the piece is all gone as the edge stops at
 *  the rim, as the room takes it, and comes back as the edge leaves it,
 *  its far end with it, rather than at once. */
function readPieceEdge(
    edge: number,
    far: number,
    radius: number,
    reach: number,
) {
    const over = far - radius;
    if (over <= 0) return edge;
    const stretch = Math.max(over, 2 * reach);
    const share = Math.min(
        Math.max((edge - (radius - stretch)) / stretch, 0),
        1,
    );
    return edge + over * share;
}

/** Extra reach in metres for roof eaves overhanging their 4 m block when
 *  falling back to grid footprints for an unregistered test model. */
const roofEavesMargin = 0.6;

/** Fallback horizontal reach from `entity`'s grid footprint when a draw's
 *  model has no registered manifest bounds. */
function readFootprintReach(entity: Entity, at: { x: number; z: number }) {
    const record = entity.get(PieceTrait);
    const placed = record && readPlacedRecord(record);
    if (!placed) return 3;
    let reach = 0;
    for (const [cx, cz] of listCornerMetres(placed)) {
        reach = Math.max(reach, Math.hypot(cx - at.x, cz - at.z));
    }
    if (
        placed.piece === HomePiece.GableRoof ||
        placed.piece === HomePiece.Roof
    ) {
        reach += roofEavesMargin;
    }
    return reach > 0 ? reach : 3;
}

const rowBox = new Box3();
const liveBox = new Box3();
const cornerVec = new Vector3();
const drawEuler = new Euler();
const turnAxis = new Vector3(0, 1, 0);

/** Maximum metres allowed between manifest-box reach (`readRowReach`) and
 *  posed GLB mesh reach (`readReach`) across every row-drawn home piece,
 *  bounding the 3-decimal `models.json` rounding on pitched geometry (e.g.
 *  `home-roof` 2.88818 m vs 2.88864 m). */
export const rowReachToleranceMetres = 0.005;

/** Expands local `targetBox` (relative to the piece's transform origin) with
 *  the conservative union of both closed (0) and open (+90 deg about `hingeZ`)
 *  leaf poses for swinging leaf kinds (`Door`, `Gate`). Shared by both the
 *  views arm (`readReach`) and the rows arm (`readRowReach`) so both arms read
 *  one reach policy for closed and open doors and gates. */
function expandSwingLeafBox(
    targetBox: Box3,
    piece: string,
    yaw: number,
): boolean {
    const leaf = isHomePiece(piece) ? swingLeafSpecs[piece] : undefined;
    const leafBounds = leaf ? readModelBounds(leaf.model) : undefined;
    if (!leaf || !leafBounds) return false;
    const [minX, minY, minZ] = leafBounds.min;
    const [maxX, maxY, maxZ] = leafBounds.max;
    const xs = [minX, maxX];
    const ys = [leaf.y, leaf.y + (maxY - minY)];
    const zs = [minZ, maxZ];
    for (const swing of [0, Math.PI / 2]) {
        for (const cx of xs) {
            for (const cy of ys) {
                for (const cz of zs) {
                    cornerVec.set(cx, cy, cz - leaf.hingeZ);
                    if (swing !== 0) {
                        cornerVec.applyAxisAngle(turnAxis, swing);
                    }
                    cornerVec.z += leaf.hingeZ;
                    if (yaw !== 0) cornerVec.applyAxisAngle(turnAxis, yaw);
                    targetBox.expandByPoint(cornerVec);
                }
            }
        }
    }
    return true;
}

/** Metres from `at`, across the ground, to a row-drawn piece's farthest corner,
 *  derived from its draws' manifest model bounds (transformed by each draw's
 *  pose and the piece's yaw) unioned with any swinging leaf envelope and any
 *  mounted live view's bounds, matching `readReach` on the views arm without
 *  mounting static geometry. */
export function readRowReach(
    entity: Entity,
    at: { x: number; y?: number; z: number },
    liveGroup: Object3D | null = null,
    yawRadians?: number,
): number {
    const record = entity.get(PieceTrait);
    if (!record) return 3;
    const draws = readEntityStaticDraws(entity);
    if (draws.length === 0) return readFootprintReach(entity, at);
    rowBox.makeEmpty();
    const yaw = yawRadians ?? (record.quarterTurns * Math.PI) / 2;
    let hasBounds = false;
    for (const draw of draws) {
        const bounds = readModelBounds(draw.model);
        if (!bounds) return readFootprintReach(entity, at);
        hasBounds = true;
        const [minX, minY, minZ] = bounds.min;
        const [maxX, maxY, maxZ] = bounds.max;
        const xs = [minX, maxX];
        const ys = [0, maxY - minY];
        const zs = [minZ, maxZ];
        const scale = draw.scale;
        const rot = draw.rotation;
        const pos = draw.position;
        if (rot) drawEuler.set(rot[0], rot[1], rot[2], "XYZ");
        for (const cx of xs) {
            for (const cy of ys) {
                for (const cz of zs) {
                    cornerVec.set(cx, cy, cz);
                    if (scale) {
                        cornerVec.x *= scale[0];
                        cornerVec.y *= scale[1];
                        cornerVec.z *= scale[2];
                    }
                    if (rot) cornerVec.applyEuler(drawEuler);
                    if (pos) {
                        cornerVec.x += pos[0];
                        cornerVec.y += pos[1];
                        cornerVec.z += pos[2];
                    }
                    if (yaw !== 0) cornerVec.applyAxisAngle(turnAxis, yaw);
                    rowBox.expandByPoint(cornerVec);
                }
            }
        }
    }
    if (!hasBounds) return readFootprintReach(entity, at);
    expandSwingLeafBox(rowBox, record.piece, yaw);
    if (liveGroup) {
        liveBox.setFromObject(liveGroup);
        if (!liveBox.isEmpty()) {
            const atY = at.y ?? 0;
            liveBox.min.x -= at.x;
            liveBox.min.y -= atY;
            liveBox.min.z -= at.z;
            liveBox.max.x -= at.x;
            liveBox.max.y -= atY;
            liveBox.max.z -= at.z;
            rowBox.union(liveBox);
        }
    }
    if (rowBox.isEmpty()) return 3;
    return Math.max(
        Math.hypot(rowBox.min.x, rowBox.min.z),
        Math.hypot(rowBox.max.x, rowBox.min.z),
        Math.hypot(rowBox.min.x, rowBox.max.z),
        Math.hypot(rowBox.max.x, rowBox.max.z),
    );
}

const box = new Box3();

/** Metres from `at`, across the ground, to `group`'s farthest corner, unioned
 *  with the shared conservative swinging-leaf envelope for `Door` and `Gate`
 *  so the views arm and the rows arm share one reach policy. */
function readReach(
    group: Object3D,
    at: { x: number; y?: number; z: number },
    entity?: Entity,
) {
    box.setFromObject(group);
    if (!box.isEmpty()) {
        const atY = at.y ?? 0;
        box.min.x -= at.x;
        box.min.y -= atY;
        box.min.z -= at.z;
        box.max.x -= at.x;
        box.max.y -= atY;
        box.max.z -= at.z;
    }
    const record = entity?.get(PieceTrait);
    if (record) {
        expandSwingLeafBox(
            box,
            record.piece,
            (record.quarterTurns * Math.PI) / 2,
        );
    }
    if (box.isEmpty()) return 3;
    return Math.max(
        Math.hypot(box.min.x, box.min.z),
        Math.hypot(box.max.x, box.min.z),
        Math.hypot(box.min.x, box.max.z),
        Math.hypot(box.max.x, box.max.z),
    );
}
/** Takes each twin in `worn` away and shows its mesh again. */
export function wearOwn(worn: Map<Mesh, Mesh>) {
    for (const [mesh, twin] of worn) {
        twin.removeFromParent();
        mesh.visible = true;
    }
    worn.clear();
}
/** A hidden copy of each home mesh in its sweep's twin, and of the ash,
 *  so the loading screen, or the frame after a new piece first draws,
 *  builds their programs, and the first bell compiles none. */
export function WarmFadeTwins() {
    const draw = useFadeDraw("home sweep warm copies");
    return draw ? <draw.WarmFadeTwins /> : null;
}

/** Every sweep's ground and parted cover. */
export function HomeFadeViews() {
    const draw = useFadeDraw("home sweep ground");
    return draw ? <draw.SweepGrounds /> : null;
}
