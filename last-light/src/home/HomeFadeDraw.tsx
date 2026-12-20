import { useFrame } from "@react-three/fiber";
import { readLanternLights } from "../lantern/lantern";
import {
    CoverClearing,
    GroundTrait,
    InstancedModel,
    type InstancePlacement,
    ModelView,
    type ModelName,
    requireHeightfieldSurface,
    useLoadingHold,
    useQuery,
    WarmCopies,
    useQueryFirst,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { type Entity, type World } from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    Suspense,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type RefObject,
} from "react";
import {
    BufferAttribute,
    BufferGeometry,
    type Group,
    type Material,
    Mesh,
    type Object3D,
    Vector2,
    Vector4,
} from "three";
import { createLanternGlass, setLanternGlow } from "../forest/propMaterials";
import { createFlameCard } from "../lantern/PaintedFlame";
import { createKilnMouthParts } from "./kilnMouth";
import { readArrival, readDeparture } from "../night/arrival";
import {
    readDrawnClockSeconds,
    type ClockSeconds,
} from "../night/clockSeconds";
import {
    type GroundLight,
    groundLooks,
    pickGroundLights,
} from "../night/groundLook";
import {
    createGroundMaterial,
    groundBeatKey,
    groundLightsKey,
    writeGroundLights,
} from "../night/groundMaterial";
import { HomeFadeTrait, readBackShare, readGroundEdge } from "./fade";
import {
    fadeKey,
    fadeLooks,
    noSweep,
    readFadeLookKey,
    readFadingTwin,
    type FadeLook,
} from "./fadeLook";
import { readDrawnFrame } from "./HomeFadeViews";
import { listRowWarmDraws, type RowWarmDraw } from "./pieceDraws";
import { decideRowWarmReadiness } from "./rowFadeState";
import { HomePiece } from "./pieces";

//  The materials a night's sweep draws with, the pieces' twins and the
//  ash, and the views that wear them, which `HomeFadeViews` fetches as the
//  night's views mount: three's WebGPU build and its node library stay
//  out of the first load.

/** The look this page draws, from its address. */
const look: FadeLook =
    fadeLooks[
        readFadeLookKey(
            typeof window === "undefined" ? "" : window.location.search,
        )
    ];

/** The sweep's `userData` key on a dissolving mesh, and the whole-piece
 *  vector (`z = -1e4`) that makes a dissolve twin draw the piece whole. */
export { fadeKey, noSweep as wholeSweep };

/** Dresses a material in its cached dissolve twin for the active sweep look. */
export function dressSweepMaterial(worn: Material): Material {
    return readFadingTwin(worn, look);
}
/** Hides each mesh under `group` and stands beside it a mesh of the
 *  same geometry in its material's twin, kept in `worn`, the sweep's
 *  `vector` on it. The mesh keeps its material, so it stays in the
 *  engine's static merge, which only leaves a hidden member unlisted. Run
 *  each frame the edge crosses the piece, so a mesh that mounts, leaves
 *  or changes its geometry meanwhile, such as a kiln's flame, keeps its
 *  twin in step. */
export function wearTwins(
    group: Object3D,
    worn: Map<Mesh, Mesh>,
    vector: Vector4,
) {
    meshes.clear();
    group.traverse((object) => {
        const mesh = object as Mesh;
        if (
            mesh.isMesh &&
            !Array.isArray(mesh.material) &&
            !mesh.userData[twinKey]
        )
            meshes.add(mesh);
    });
    for (const [mesh, twin] of worn)
        if (!meshes.has(mesh)) {
            twin.removeFromParent();
            worn.delete(mesh);
        }
    for (const mesh of meshes) {
        if (!isTwinWarm(mesh)) continue;
        let twin = worn.get(mesh);
        if (!twin) {
            twin = new Mesh();
            twin.name = `${mesh.name} sweep`;
            twin.userData[twinKey] = true;
            twin.matrixAutoUpdate = false;
            worn.set(mesh, twin);
        }
        twin.geometry = mesh.geometry;
        twin.material = readFadingTwin(mesh.material as Material, look);
        twin.castShadow = mesh.castShadow;
        twin.receiveShadow = mesh.receiveShadow;
        followMesh(twin, mesh);
        twin.userData[fadeKey] = vector;
        if (twin.parent !== mesh.parent) mesh.parent?.add(twin);
        mesh.visible = false;
    }
}

//  The meshes one frame's `wearTwins` finds, refilled in place.
const meshes = new Set<Mesh>();

/** The mark on a sweep's own twin mesh, which no later pass twins. */
const twinKey = "homeFadeTwin";

/** Stands `twin` where `mesh` stands in their parent, which a door's leaf
 *  moves while the edge crosses it. */
function followMesh(twin: Mesh, mesh: Mesh) {
    if (mesh.matrixAutoUpdate) mesh.updateMatrix();
    twin.matrix.copy(mesh.matrix);
}
/** A mesh a twin draws on, as the warm-up compiles it. */
interface WarmPart {
    key: string;
    /** Its material's kind, as one warmed program serves it. */
    kind: string;
    geometry: BufferGeometry;
    twin: Material;
    castShadow: boolean;
    receiveShadow: boolean;
}

const warmParts = new Map<string, WarmPart>();
let warmList: readonly WarmPart[] = [];
const warmListeners = new Set<() => void>();

/** The pieces' kinds, facings and material names whose meshes are listed:
 *  one of each warms the program every other shares, a lit kiln's flame
 *  is a kind of its own, and a flame's own material per mount never piles
 *  up in the list. */
const listedKinds = new Set<string>();

/** `group`'s meshes' material names, each once, in order. */
function readMaterialNames(group: Object3D) {
    const names = new Set<string>();
    group.traverse((object) => {
        const mesh = object as Mesh;
        if (
            mesh.isMesh &&
            !Array.isArray(mesh.material) &&
            !mesh.userData[twinKey]
        )
            names.add(mesh.material.name || mesh.material.type);
    });
    return [...names].sort().join(",");
}

/** Lists each mesh under `group`, `piece`'s, whose geometry and material
 *  no listed mesh shares yet, so its twin is compiled before the bell,
 *  once a piece's kind, facing and materials. Returns whether that is
 *  done, which a model still loading, holding no mesh, is not. */
export function listWarmParts(group: Object3D, piece: Entity) {
    const record = piece.get(PieceTrait);
    const kind = `${record?.piece}:${record?.variant}:${readMaterialNames(group)}`;
    if (listedKinds.has(kind)) return true;
    const isHeld = listWarmModel(group);
    if (isHeld) listedKinds.add(kind);
    return isHeld;
}

/** Lists each mesh under `group` whose geometry and material no listed
 *  mesh shares yet, as a warm copy of a model with no piece behind it
 *  lists its own. Returns whether it holds a mesh, which a model still
 *  loading does not. */
export function listWarmModel(group: Object3D) {
    let isHeld = false;
    let isNew = false;
    group.traverse((object) => {
        const mesh = object as Mesh;
        if (
            !mesh.isMesh ||
            Array.isArray(mesh.material) ||
            mesh.userData[twinKey]
        )
            return;
        isHeld = true;
        if (addWarmPart(mesh)) isNew = true;
    });
    if (isNew) publishWarmParts();
    return isHeld;
}

/** Lists `mesh`'s geometry and material for the warm-up where no listed
 *  mesh shares them, noting the frame its material's kind was first
 *  listed. Returns whether it is new. */
function addWarmPart(mesh: Mesh) {
    const material = mesh.material as Material;
    const name = readWarmName(material);
    if (!warmedAt.has(name)) warmedAt.set(name, readDrawnFrame());
    const key = `${mesh.geometry.uuid}:${material.uuid}`;
    if (warmParts.has(key)) return false;
    warmParts.set(key, {
        key,
        kind: name,
        geometry: mesh.geometry,
        twin: readFadingTwin(material, look),
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
    });
    return true;
}

/** Hands the warm-up its list, now holding a new mesh. */
function publishWarmParts() {
    warmList = [...warmParts.values()];
    for (const listener of warmListeners) listener();
}

/** A material's kind, as one warmed program serves it. */
const readWarmName = (material: Material) => material.name || material.type;

/** The frame each kind of material was first listed for the warm-up at. */
const warmedAt = new Map<string, number>();

/** Frames a twin waits after its material's kind is first listed, so its
 *  warm copy mounts and compiles before the twin draws: the copy mounts
 *  on the render after the list changes and compiles in its next frame's
 *  draws.
 *  ponytail: frames stand in for the compile's end, which a warm copy
 *  mounted after the loading screen does not report. Only a kind first
 *  met during play waits on them, as every piece's own and the kiln's
 *  flame are listed before it; a compile that reports its end lifts it. */
const warmFrames = 4;

/** Whether the parts no piece's view mounts before play are listed. */
let isKnownListed = false;

/** Lists the parts a home draws that no piece's view mounts before play,
 *  so the loading screen compiles their twins: a kiln's flame, which
 *  mounts once the kiln lights, perhaps as the edge crosses it, and its
 *  mouth's throat and coals, which its own view draws beside its rows. */
function listKnownParts() {
    if (isKnownListed) return;
    isKnownListed = true;
    let isNew = false;
    for (const part of [createFlameCard(), ...createKilnMouthParts()])
        if (addWarmPart(part)) isNew = true;
    if (isNew) warmList = [...warmParts.values()];
}

/** Whether `mesh`'s twin may draw now: its material's kind was listed
 *  long enough ago for its warm copy to have compiled. A mesh no frame
 *  listed yet, such as a flame lit as the edge reaches it, is listed now
 *  and keeps its own look until then. */
function isTwinWarm(mesh: Mesh) {
    const listed = warmedAt.get(readWarmName(mesh.material as Material));
    if (listed === undefined) {
        if (addWarmPart(mesh)) publishWarmParts();
        return false;
    }
    return readDrawnFrame() - listed >= warmFrames;
}

/** The meshes whose twins the warm-up compiles, as listed so far. */
export function readWarmParts(): readonly WarmPart[] {
    return warmList;
}

/** Shared snapshot of row warm-up progress so every mount reads one readiness
 *  record regardless of completion order or mid-load remounts. */
export interface RowWarmSnapshot {
    /** Pending row draws whose hidden source `<ModelView>` is still mounted
     *  waiting for its meshes to list into `warmParts`. */
    readonly pending: readonly RowWarmDraw[];
    /** Keys whose dissolve twins finished listing into `warmParts` and whose
     *  source `<WarmRowDrawModel>` copies have completed and unmounted. */
    readonly completedKeys: ReadonlySet<string>;
}

/** Row-drawn `(model, material)` keys already requested, so each model and
 *  paint loads and lists its dissolve twin once. */
const rowWarmRequested = new Set<string>();
/** Pending row draws whose hidden source `<ModelView>` is still mounted waiting
 *  for its meshes to list into `warmParts`. Removed once listed so idle homes
 *  keep zero extra source models and zero per-draw `useFrame` callbacks. */
const rowWarmPending = new Map<string, RowWarmDraw>();
/** Keys that completed listing and unmounted their source `<WarmRowDrawModel>`. */
const rowWarmCompleted = new Set<string>();
let rowWarmSnapshot: RowWarmSnapshot = {
    pending: [],
    completedKeys: new Set(),
};
const rowWarmListeners = new Set<() => void>();
/** Frame each row draw key finished listing its meshes into `warmParts`. */
const rowWarmListedAt = new Map<string, number>();

function publishRowWarmSnapshot() {
    rowWarmSnapshot = {
        pending: [...rowWarmPending.values()],
        completedKeys: new Set(rowWarmCompleted),
    };
    for (const listener of rowWarmListeners) listener();
}

/** Queues each row draw in `draws` for dissolve-twin warming in
 *  `WarmFadeTwins`, deduplicated by draw key. */
export function requestRowWarmDraws(draws: readonly RowWarmDraw[]) {
    let added = false;
    for (const draw of draws) {
        if (rowWarmRequested.has(draw.key)) continue;
        rowWarmRequested.add(draw.key);
        rowWarmPending.set(draw.key, draw);
        added = true;
    }
    if (added) publishRowWarmSnapshot();
}

/** Records `drawKey` as completed in the shared snapshot and unmounts its
 *  source `<ModelView>` once its dissolve twins stand in `warmParts`. */
function completeRowWarmDraw(drawKey: string) {
    const removed = rowWarmPending.delete(drawKey);
    const newlyCompleted = !rowWarmCompleted.has(drawKey);
    rowWarmCompleted.add(drawKey);
    if (removed || newlyCompleted) publishRowWarmSnapshot();
}

/** Current shared row warm-up snapshot (`pending` and `completedKeys`). */
export function readRowWarmSnapshot(): RowWarmSnapshot {
    return rowWarmSnapshot;
}

/** Keys of row draws that have listed their dissolve twins into `warmParts`. */
export function readListedRowWarmKeys(): ReadonlySet<string> {
    return new Set(rowWarmListedAt.keys());
}

/** Number of source `<WarmRowDrawModel>` copies still mounted awaiting twin
 *  listing (0 once initial warming finishes). */
export function readPendingRowWarmCount(): number {
    return rowWarmPending.size;
}

/** Resets the row warm-up registry so cold-start tests run isolated from
 *  earlier tests regardless of execution order. */
export function resetRowWarmStateForTest() {
    rowWarmRequested.clear();
    rowWarmPending.clear();
    rowWarmCompleted.clear();
    rowWarmListedAt.clear();
    publishRowWarmSnapshot();
}

/** Whether every row draw in `draws` has listed its dissolve twins and waited
 *  `warmFrames` for its warm copy to compile, matching `isTwinWarm` in
 *  `wearTwins`. Queues any unlisted draw so `WarmFadeTwins` warms it. */
export function areRowDrawsWarm(draws: readonly RowWarmDraw[]): boolean {
    if (draws.length === 0) return true;
    requestRowWarmDraws(draws);
    const frame = readDrawnFrame();
    for (const draw of draws) {
        const listed = rowWarmListedAt.get(draw.key);
        if (listed === undefined || frame - listed < warmFrames) return false;
    }
    return true;
}

/** Marks `drawKey` as listed for row-draw warming once its meshes enter
 *  `warmParts`. */
function markRowDrawListed(drawKey: string) {
    if (!rowWarmListedAt.has(drawKey)) {
        rowWarmListedAt.set(drawKey, readDrawnFrame());
    }
}

/** A hidden copy of one row-drawn `(model, material)` pair, listing its
 *  dissolve twins once its model lands and unmounting as soon as its twins
 *  stand in `warmParts`. */
function WarmRowDrawModel({ draw }: { draw: RowWarmDraw }) {
    const groupRef = useRef<Group>(null);
    const isListedRef = useRef(false);
    const isDoneRef = useRef(false);
    useFrame(() => {
        const group = groupRef.current;
        if (isDoneRef.current || !group) return;
        if (isListedRef.current || rowWarmListedAt.has(draw.key)) {
            isDoneRef.current = true;
            completeRowWarmDraw(draw.key);
            return;
        }
        if (listWarmModel(group)) {
            markRowDrawListed(draw.key);
            isListedRef.current = true;
        }
    });
    return (
        <group ref={groupRef}>
            <Suspense fallback={null}>
                <ModelView
                    name={draw.model}
                    {...(draw.material !== undefined
                        ? { material: draw.material }
                        : {})}
                />
            </Suspense>
        </group>
    );
}

/** Warms every distinct row-drawn home model and paint under the loading
 *  screen, plus any draw requested during play.
 *  Derives loading readiness purely from all completed initial keys in the
 *  shared snapshot so out-of-order completion and mid-load remounts never
 *  strand the loading hold. */
function WarmRowDraws() {
    const initialDraws = useMemo(() => listRowWarmDraws(), []);
    const initialKeys = useMemo(
        () => initialDraws.map((draw) => draw.key),
        [initialDraws],
    );
    useEffect(() => {
        if (initialDraws.length > 0) requestRowWarmDraws(initialDraws);
    }, [initialDraws]);
    const snapshot = useSyncExternalStore(
        (listener) => {
            rowWarmListeners.add(listener);
            return () => rowWarmListeners.delete(listener);
        },
        () => rowWarmSnapshot,
    );
    const readiness = decideRowWarmReadiness({
        initialKeys,
        completedKeys: snapshot.completedKeys,
    });
    useLoadingHold("home row sweep twins", readiness.shouldHoldLoading);
    if (snapshot.pending.length === 0) return null;
    return (
        <>
            {snapshot.pending.map((draw) => (
                <WarmRowDrawModel key={draw.key} draw={draw} />
            ))}
        </>
    );
}

/** A hidden copy of each home mesh in its sweep's twin, and of the ash,
 *  so the loading screen, or the frame after a new piece first draws,
 *  builds their programs, and the first bell compiles none. */
export function WarmFadeTwins() {
    listKnownParts();
    const parts = useSyncExternalStore(
        (listener) => {
            warmListeners.add(listener);
            return () => warmListeners.delete(listener);
        },
        () => warmList,
    );
    return (
        <WarmCopies>
            <mesh
                geometry={warmDisc}
                material={readNightGround()}
                receiveShadow
            />
            {parts.map((part) => (
                <mesh
                    key={part.key}
                    geometry={part.geometry}
                    material={part.twin}
                    castShadow={part.castShadow}
                    receiveShadow={part.receiveShadow}
                />
            ))}
            <WarmLanternPost glow={0} />
            <WarmLanternPost glow={1} />
            {firstPieceModels.map((name) => (
                <WarmPieceModel key={name} name={name} />
            ))}
            <WarmRowDraws />
            <WarmRowPrograms />
        </WarmCopies>
    );
}

/** One copy for each row a home piece can draw, where the warm copies
 *  stand. */
const rowProgramPlace: InstancePlacement[] = [{ position: [0, 0, 0] }];

/** A hidden copy of each row a home piece can draw, drawn as the kit's
 *  rows draw it: one instanced static copy of its model in its paint,
 *  casting where the row casts and concealing nothing, as a piece's draws
 *  keep to its colliders. So the loading screen builds the rows' own
 *  programs, which a plain copy does not, and a first placement builds
 *  none. It holds the screen until every copy holds its draws, and a frame
 *  past them, so the compile that follows lists them. Mounted for the
 *  page, since three lets a program go once no material uses it. */
function WarmRowPrograms() {
    const draws = useMemo(() => listRowWarmDraws(), []);
    const groupsRef = useRef<(Group | null)[]>([]);
    const isStandingRef = useRef(false);
    const [isStanding, setStanding] = useState(draws.length === 0);
    useLoadingHold("home row programs", !isStanding);
    useFrame(() => {
        if (isStanding) return;
        if (isStandingRef.current) setStanding(true);
        else
            isStandingRef.current = draws.every((_, at) =>
                holdsMesh(groupsRef.current[at]),
            );
    });
    return draws.map((draw, at) => (
        <group
            key={draw.key}
            ref={(group) => {
                groupsRef.current[at] = group;
            }}
        >
            <Suspense fallback={null}>
                <InstancedModel
                    model={draw.model}
                    {...(draw.material !== undefined && {
                        material: draw.material,
                    })}
                    instances={rowProgramPlace}
                    castShadow={draw.castShadow}
                    decoration
                    collider={false}
                />
            </Suspense>
        </group>
    ));
}

/** Whether a mesh stands under `group`, which a model still loading
 *  holds none of. */
function holdsMesh(group: Object3D | null | undefined) {
    let isHeld = false;
    group?.traverse((object) => {
        if ((object as Mesh).isMesh) isHeld = true;
    });
    return isHeld;
}

/** The models a first home draws: the lantern's post at the plant, and
 *  the first build card's first piece, whose GLBs would otherwise first
 *  load, and whose programs and twins' programs would first build, in the
 *  frames after the player stands each. The card's kiln is left out: its
 *  materials take the chest's and the boulders' painted routes, and on
 *  three built runs no pipeline under the loading screen was first built
 *  by a copy of it. */
export const firstHomeModels: {
    lantern: ModelName;
    pieces: Readonly<Partial<Record<HomePiece, ModelName>>>;
} = {
    lantern: "lantern-post",
    pieces: { [HomePiece.Chest]: "home-chest" },
};

/** The first home's piece models, each once. */
const firstPieceModels = Object.values(firstHomeModels.pieces).filter(
    (name): name is ModelName => name !== undefined,
);

/** A hidden copy of a first home's piece model, as its piece's rows draw
 *  it, which lists its meshes' twins once it holds them, so the loading
 *  screen builds both programs. It holds the screen from its mount, its
 *  model's load included, until a frame after the listing, by which the
 *  twins stand in the copies, so the compile that follows lists them. */
function WarmPieceModel({ name }: { name: ModelName }) {
    const groupRef = useRef<Group>(null);
    const isListedRef = useRef(false);
    const [isTwinned, setTwinned] = useState(false);
    useLoadingHold(`${name} sweep twins`, !isTwinned);
    useFrame(() => {
        const group = groupRef.current;
        if (isTwinned || !group) return;
        if (isListedRef.current) setTwinned(true);
        else isListedRef.current = listWarmModel(group);
    });
    return (
        <group ref={groupRef}>
            <Suspense fallback={null}>
                <ModelView name={name} />
            </Suspense>
        </group>
    );
}

/** A hidden copy of the lantern's post in its own glass at `glow`, as its
 *  view draws it: unlit glass writes no depth and lit glass does, so each
 *  keys a program of its own. The lantern never sweeps, so it lists no
 *  twin. */
function WarmLanternPost({ glow }: { glow: number }) {
    const lamp = useMemo(() => {
        const made = createLanternGlass();
        setLanternGlow(made.glass, glow);
        return made;
    }, [glow]);
    useEffect(() => () => lamp.glass.dispose(), [lamp]);
    return (
        <Suspense fallback={null}>
            <ModelView
                name={firstHomeModels.lantern}
                material={lamp.material}
            />
        </Suspense>
    );
}
/** Every sweep's ground and parted cover. */
export function SweepGrounds() {
    const world = useWorld();
    const fades = useQuery(HomeFadeTrait);
    const lanternsRef = useRef<readonly GroundLight[]>([]);
    const secondsRef = useRef(0);
    //  Once a draw, after the engine lands the room's update (at -0.25)
    //  and before any sweep's ground reads them: the lanterns, and the
    //  room's Unix clock where the page draws, to the fraction of a tick,
    //  as the wall reads it, so the ground moves on every frame and every
    //  sweep reads the same moment.
    useFrame(() => {
        if (fades.length === 0) return;
        lanternsRef.current = readGroundLanterns(world);
        secondsRef.current = readDrawnClockSeconds(world, drawnClock).unix;
    }, -0.125);
    return (
        <>
            {fades.map((entity) => (
                <SweepGround
                    key={entity}
                    entity={entity}
                    lanterns={lanternsRef}
                    seconds={secondsRef}
                />
            ))}
        </>
    );
}

/** The lanterns' own light, rung or not. */
function readGroundLanterns(world: World): GroundLight[] {
    return readLanternLights(world).map((light) => ({
        x: light.position.x,
        z: light.position.z,
        radius: light.radius,
        isLit: light.isLit,
    }));
}

/** The clocks the sweeps' ground reads, written once a draw and read at
 *  once. */
const drawnClock: ClockSeconds = { game: 0, unix: 0 };

/** Rings and spokes of the ash's disc: a ring a metre, enough to follow
 *  the ground's cells. */
const ringMetres = 1;
const spokes = 96;
/** Metres the ash lies over the ground. */
const ashLift = 0.05;

/** The night's ground behind one sweep's edge, and the cover it parts,
 *  lit by the lanterns its parent read this draw, at the Unix seconds it
 *  read them. */
function SweepGround({
    entity,
    lanterns,
    seconds: secondsRef,
}: {
    entity: Entity;
    lanterns: RefObject<readonly GroundLight[]>;
    seconds: RefObject<number>;
}) {
    const fade = useTrait(entity, HomeFadeTrait);
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const centre = fade && { x: fade.x, z: fade.z, radius: fade.radius };
    const key = centre && `${centre.x},${centre.z},${centre.radius}`;
    const geometry = useMemo(() => {
        if (!centre || !surface) return null;
        const ground = requireHeightfieldSurface(surface);
        return buildDisc(centre, (x, z) => ground.readHeightAt({ x, z }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, surface]);
    useEffect(() => () => geometry?.dispose(), [geometry]);
    const meshRef = useRef<Mesh>(null);
    const vectorRef = useRef(new Vector4());
    const beatRef = useRef(new Vector2());
    const lightsRef = useRef<Vector4[]>([]);
    //  The cover parts to the edge, in steps, so the grass gives way
    //  behind it without a clearing rebuilt every frame.
    const [parted, setParted] = useState(0);
    useFrame(() => {
        const seconds = secondsRef.current;
        //  Its own sweep's edge: another sweep may share its lantern's
        //  foot.
        const vector = vectorRef.current;
        const beat = beatRef.current;
        const live = entity.get(HomeFadeTrait);
        if (live) {
            //  A night that ends mid-arrival stops each beat where it stood.
            const since =
                (live.backAtSeconds < 0
                    ? seconds
                    : Math.min(seconds, live.backAtSeconds)) -
                live.outAtSeconds;
            const back = readBackShare(live, seconds);
            const front = writeGroundBeat(beat, since, back, live.radius);
            vector.set(live.x, live.z, readGroundEdge(live, seconds), front);
            writeGroundLights(
                lightsRef.current,
                pickGroundLights(lanterns.current, {
                    x: live.x,
                    z: live.z,
                    radius: live.radius,
                }),
            );
        }
        //  A sweep the room ended before its view unmounts covers nothing.
        else {
            vector.z = 0;
            beat.set(0, 1);
        }
        if (meshRef.current) {
            meshRef.current.userData[fadeKey] = vector;
            meshRef.current.userData[groundBeatKey] = beat;
            meshRef.current.userData[groundLightsKey] = lightsRef.current;
            meshRef.current.visible = !!live;
        }
        const edge = vector.z;
        const step = Math.ceil(edge / partStep) * partStep;
        if (step !== parted) setParted(step);
    });
    if (!fade || !geometry) return null;
    return (
        <>
            <mesh
                ref={meshRef}
                name="home-sweep-ground"
                geometry={geometry}
                material={readNightGround()}
                receiveShadow
            />
            {parted > 0 && (
                <CoverClearing
                    center={[fade.x, fade.z]}
                    radius={Math.min(parted, fade.radius)}
                    falloff={0.1}
                />
            )}
        </>
    );
}

/** Metres between two of the cover's partings as the edge moves. */
const partStep = 3;

/** A disc over the ground round `centre`, a ring a metre, laid on
 *  `readHeight`. */
function buildDisc(
    centre: { x: number; z: number; radius: number },
    readHeight: (x: number, z: number) => number,
) {
    const rings = Math.ceil(centre.radius / ringMetres);
    const positions: number[] = [
        centre.x,
        readHeight(centre.x, centre.z) + ashLift,
        centre.z,
    ];
    const indices: number[] = [];
    for (let ring = 1; ring <= rings; ring++) {
        const radius = (ring / rings) * centre.radius;
        for (let spoke = 0; spoke < spokes; spoke++) {
            const angle = (spoke / spokes) * Math.PI * 2;
            const x = centre.x + Math.cos(angle) * radius;
            const z = centre.z + Math.sin(angle) * radius;
            positions.push(x, readHeight(x, z) + ashLift, z);
        }
    }
    const at = (ring: number, spoke: number) =>
        ring === 0 ? 0 : 1 + (ring - 1) * spokes + (spoke % spokes);
    for (let ring = 0; ring < rings; ring++)
        for (let spoke = 0; spoke < spokes; spoke++) {
            if (ring === 0) {
                indices.push(0, at(1, spoke + 1), at(1, spoke));
                continue;
            }
            const a = at(ring, spoke);
            const b = at(ring, spoke + 1);
            const c = at(ring + 1, spoke);
            const d = at(ring + 1, spoke + 1);
            indices.push(a, b, c, b, d, c);
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
}

/** The warm copy's ground: one ring, which keys the same program. */
const warmDisc = buildDisc({ x: 0, z: 0, radius: 1 }, () => 0);

let ground: Material | undefined;

/** The night ground's material, one for every home and its warm copy, so
 *  the first bell builds nothing: its fields are baked as this code
 *  lands, under the loading screen. */
function readNightGround() {
    ground ??= createGroundMaterial(groundLooks.roots);
    return ground;
}

/** The beat a ground mesh draws at `since` seconds from its bell, or at
 *  `back` of its draw back: the roots' glow and the arena's radius,
 *  written into `beat`; and the front's glow, which it returns. */
function writeGroundBeat(
    beat: Vector2,
    since: number,
    back: number,
    radius: number,
): number {
    const state = readArrival(since);
    beat.set(state.glow, radius);
    //  The front burns while the edge moves, out or back.
    const moving = back > 0 ? readDeparture(back).ground : state.ground;
    return Math.min(1, 4 * moving * (1 - moving));
}
