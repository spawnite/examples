import { measureLength } from "@spawnite/engine/core";
import { useRigPlaced } from "../camera/rigPlaced";
import { matchLight } from "../light/matchLight";
import { measureEndStands } from "../court/standLayout";
import { useFrame, useThree } from "@react-three/fiber";
import {
    QualityLevel,
    useActiveQualityLevel,
    useBeforeCapture,
    useModel,
    useQuery,
    WarmCopies,
} from "@spawnite/engine";
import { useLiveReducedMotion } from "@spawnite/ui";
import {
    Suspense,
    useDeferredValue,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    Box3,
    BufferGeometry,
    type Camera,
    type Mesh,
    type Material,
    Matrix4,
    type Object3D,
    Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { readArenaNumbers, type ArenaNumbers } from "../../arena/dimensions";
import { tuningDefaults } from "../../tuning/defaults";
import {
    kitScale,
    measureGround,
    readDinghies,
    measureWaterline,
    road,
    seaLevel,
    seaSide,
} from "../../arena/coast";
import { CarTrait } from "../../car/car";
import { bakeBeachShade, paintBeachShade } from "./beachShade";
import { flagFeet } from "./FestivalFlags";
import { paintGroundMap, showGroundMap } from "./groundMap";
import { useBeachView, useSceneWhere } from "./useSceneWhere";
import { readLineup } from "../lobby/lobbyStage";
import { hangBeachStrings, warmByStrings } from "../lobby/beachStrings";
import { pickVenueDress } from "./sceneDetail";
import { HomePage, useHomePage } from "../../lobby/homePage";
import {
    dressNightPiece,
    findLobbyModel,
    keepLobbyPiece,
    keepCourtPiece,
} from "../lobby/lobbyVenue";
import {
    LobbyModels,
    placeLobbyModels,
    type LobbyPlacement,
    type BeachMesh,
} from "../lobby/LobbyModels";
import { useGarageView } from "../../hud/carPreview/showroomState";
import { setShoreLamps } from "../light/seasideLight";
import { keepBuilt } from "../court/keepBuilt";
import {
    measureRoots,
    scatterHillside,
    scatterLights,
    type TownLight,
} from "./hillside";
import {
    collectGlows,
    Fixture,
    MarkShape,
    gatherFixtures,
    type GlowPiece,
    type GlowRecord,
    type GlowSpot,
    type HaloSpot,
    type LitFace,
    placeGlows,
    readBandKind,
    type StreakSpot,
} from "../light/glowRule";
import { useAppliedArena } from "../court/useAppliedArena";
import {
    buildQuads,
    fillAttribute,
    hasTriangles,
    buildLightFace,
    type Drift,
    type FairLight,
    type Halo,
    keepTriangles,
    type KitMaterial,
    litTrim,
    lightClub,
    lightWindows,
    readFeet,
    readFixtureClass,
    readFaceLights,
    readHalos,
    readLitFaces,
    readMeshes,
    poolColor,
    readPiecePath,
    readPlacementMatrix,
    readPlain,
    buildDinghy,
    still,
    warmCorners,
} from "./venueGeometry";
import { hashPair } from "../../arena/coast";
import {
    pools,
    beamSweep,
    rides,
    uplights,
    type VenuePlacement,
    swingTurnSeconds,
    traffic,
    venueLayout,
} from "./venueLayout";
import {
    createBeamMaterial,
    createHaloMaterial,
    createKitMaterials,
    screenLight,
    createStreakMaterial,
    createTrainMaterials,
    createTurningMaterials,
} from "./venueMaterials";
import {
    everyScreen,
    groupByScreens,
    isBallScreen,
    type ScreenGroup,
    VenueScreen,
} from "./venueScreens";

//  The seaside round the court, from the venue kit: the pier and its wheel
//  out over the water, boats, the club, the coaster and the fair past the
//  road, the town and the hills. Everything that stands still, floats or
//  sways is merged into one mesh for each of the kit's three materials,
//  what turns into two, and the coaster's train into two. Their lamps draw
//  as one mesh of soft glows and one of streaks on the sea.
//  The vertex shaders do all the moving, so nothing here runs a frame.

/** Metres past the court's walls a piece must keep clear of, or it is not
 *  drawn: on a practice court larger than the fair was laid out for, the
 *  near pieces would stand inside the walls. */
const wallClearance = 1.5;

/** Whether a piece at `matrix` keeps clear of the court's walls, the
 *  walkways behind its ends and the end stands: its bounds, turned and
 *  placed, against each of them grown by the clearance. */
export function isClearOfCourt(
    bounds: Box3,
    matrix: Matrix4,
    numbers: ArenaNumbers,
) {
    const placed = bounds.clone().applyMatrix4(matrix);
    const clear = (
        x0: number,
        x1: number,
        z0: number,
        z1: number,
        margin = wallClearance,
    ) =>
        placed.min.x > x1 + margin ||
        placed.max.x < x0 - margin ||
        placed.min.z > z1 + margin ||
        placed.max.z < z0 - margin;
    const halfLength = numbers.length / 2;
    const halfWidth = numbers.width / 2;
    //  The walkways and end stands too, which a wider court moves out
    //  among the fair.
    const stands = measureEndStands(numbers);
    const across = stands.total / 2;
    return (
        clear(-halfLength, halfLength, -halfWidth, halfWidth) &&
        //  The walkway is flat ground, so a piece may stand at its edge.
        clear(halfLength, stands.front, -across, across, 0) &&
        clear(-stands.front, -halfLength, -across, across, 0) &&
        clear(stands.front, stands.outer, -across, across) &&
        clear(-stands.outer, -stands.front, -across, across)
    );
}

/** Whether a piece of the layout is drawn on a court of `numbers`: it keeps
 *  clear of the court, and so does what it stands round. */
export function isKept(
    placement: VenuePlacement,
    y: number,
    readBounds: (piece: VenuePlacement["piece"]) => Box3,
    numbers: ArenaNumbers,
): boolean {
    return (
        isClearOfCourt(
            readBounds(placement.piece),
            readPlacementMatrix(placement, y, kitScale),
            numbers,
        ) &&
        (!placement.round || isKept(placement.round, y, readBounds, numbers))
    );
}

/** The seaside, round the court the arena's record stands. */
export function Venue() {
    const numbers = useAppliedArena();
    const level = useActiveQualityLevel();
    const low = level === QualityLevel.Low || level === QualityLevel.Minimum;
    // Quality is resolved before the scene mounts. Start the shared kit
    // while the room chooses the layout. A tuned court can exclude a
    // model near its edge. The applied arena still decides what to draw.
    const waiting = !numbers;
    useEffect(() => {
        if (!waiting) return;
        const court = readArenaNumbers(tuningDefaults);
        useModel.preload(readVenueFiles(court, low, VenueScreen.Match).paths);
    }, [low, waiting]);
    if (!numbers) return null;
    return (
        <Suspense fallback={null}>
            <Seaside key={low ? "low" : "full"} numbers={numbers} low={low} />
        </Suspense>
    );
}

/** What an unlit piece's lamps and windows are multiplied by. */
const out = [0.07, 0.07, 0.09] as const;

type Standing = VenuePlacement & { y: number };

/** How high a piece of the layout stands: afloat, on the rock where that
 *  rises out of the water, or at the court's height. */
function readHeight(
    numbers: ArenaNumbers,
    { piece, x, z, sail }: VenuePlacement,
) {
    if (sail !== undefined) return seaLevel;
    const measure = /^(grove|pine)/.test(piece) ? measureRoots : measureGround;
    return Math.max(measure(numbers, x, z), 0);
}

/** Every piece the level draws, and the height each stands at. */
export function readStanding(numbers: ArenaNumbers, low: boolean): Standing[] {
    return [
        ...venueLayout
            .filter(({ isDetail }) => !low || !isDetail)
            .map((placement) => ({
                ...placement,
                y: readHeight(numbers, placement),
            })),
        ...scatterHillside(numbers, low),
    ];
}

type Parts = Record<KitMaterial, BufferGeometry[]>;

/** Test the replacement's own footprint at its new position, since
 *  the original kit and the baked model have different silhouettes. */
export function readLobbyPlacements(
    placements: readonly Standing[],
    numbers: ArenaNumbers,
): LobbyPlacement[] {
    return placements.flatMap((placement) => {
        const model = findLobbyModel(placement);
        if (!model) return [];
        const { x, z, bounds } = model;
        const box = new Box3(
            new Vector3(...bounds.min),
            new Vector3(...bounds.max),
        );
        const matrix = new Matrix4().makeTranslation(x, placement.y, z);
        return isClearOfCourt(box, matrix, numbers)
            ? [{ ...model, y: placement.y }]
            : [];
    });
}

function mergeAll(parts: readonly BufferGeometry[]) {
    const merged = parts.length > 0 ? mergeGeometries([...parts]) : null;
    for (const part of parts) part.dispose();
    return merged;
}

/** Omit only static triangles facing away from every eye in the box.
 * Keep the complete index for a camera flying outside that box. The
 * two-sided leaves and the moving pieces never take this cut. */
function cutCourtBacks(geometry: BufferGeometry, numbers: ArenaNumbers) {
    const index = geometry.getIndex();
    if (!index)
        throw new Error("Merge the indexed venue before cutting its backs");
    const bounds = new Box3(
        new Vector3(-numbers.length / 2, 0, -numbers.width / 2),
        new Vector3(numbers.length / 2, numbers.roofHeight, numbers.width / 2),
    ).expandByScalar(12);
    const position = geometry.getAttribute("position");
    const drift = geometry.getAttribute("drift");
    const isMoving = (vertex: number) =>
        drift.getX(vertex) !== 0 ||
        drift.getY(vertex) !== 0 ||
        drift.getZ(vertex) !== 0;
    const first = new Vector3();
    const normal = new Vector3();
    const edge = new Vector3();
    const kept: number[] = [];
    for (let corner = 0; corner < index.count; corner += 3) {
        const a = index.getX(corner);
        const b = index.getX(corner + 1);
        const c = index.getX(corner + 2);
        if (!isMoving(a) && !isMoving(b) && !isMoving(c)) {
            first.fromBufferAttribute(position, a);
            normal.fromBufferAttribute(position, b).sub(first);
            normal.cross(edge.fromBufferAttribute(position, c).sub(first));
            // The corner farthest along the normal is the last one
            // to cross the face's plane.
            edge.set(
                normal.x > 0 ? bounds.max.x : bounds.min.x,
                normal.y > 0 ? bounds.max.y : bounds.min.y,
                normal.z > 0 ? bounds.max.z : bounds.min.z,
            );
            if (normal.dot(edge.sub(first)) < -0.00001) continue;
        }
        kept.push(a, b, c);
    }
    const inside = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
        inside.setAttribute(name, attribute);
    inside.setIndex(kept);
    return { full: geometry, bounds, inside };
}

/** Builds the seaside's geometries from the loaded files. */
function* buildSeaside(
    placements: readonly Standing[],
    scenes: ReadonlyMap<string, Object3D | undefined>,
    numbers: ArenaNumbers,
    low: boolean,
    {
        id,
        screens,
        isEverywhere,
        nearLights,
        coastPlacements,
        night,
        town,
    }: {
        id: string;
        screens: readonly VenueScreen[];
        isEverywhere: boolean;
        nearLights: readonly FairLight[];
        coastPlacements?: readonly LobbyPlacement[];
        night: boolean;
        town?: { lamps: readonly TownLight[]; far: readonly TownLight[] };
    },
) {
    const parts: Parts = { matte: [], glow: [], leaf: [] };
    const turning: Parts = { matte: [], glow: [], leaf: [] };
    const train: Parts = { matte: [], glow: [], leaf: [] };
    //  The rides' bulbs, which some screens leave out.
    const lit = {
        parts: { matte: [], glow: [], leaf: [] } as Parts,
    };
    const lights: FairLight[] = [];
    //  Only the group shown everywhere draws its rides' bulbs, so only it
    //  lights what its bulbs light.
    const isLitDrawn = isEverywhere;
    const litScreens = screens.filter((screen) => rides.litOn.includes(screen));
    //  Every source of glows the group draws.
    const pieces: GlowPiece<VenueScreen>[] = [];
    const beamParts: BufferGeometry[] = [];
    const feet: number[] = [];
    const readBounds = (piece: VenuePlacement["piece"]) => {
        const scene = scenes.get(readPiecePath(piece, low));
        return scene ? new Box3().setFromObject(scene) : new Box3();
    };
    let coaster: { x: number; z: number; yaw: number } | null = null;
    for (const [order, placement] of placements.entries()) {
        yield;
        const scene = scenes.get(
            readPiecePath(placement.piece, low && !placement.isFull),
        );
        if (!scene) continue;
        const matrix = readPlacementMatrix(placement, placement.y, kitScale);
        if (!isKept(placement, placement.y, readBounds, numbers)) continue;
        const drift: Drift =
            placement.sail === undefined
                ? still
                : {
                      bob: 0.22,
                      sail: placement.sail,
                      phase: order * 2.4,
                  };
        //  What turns or runs is built apart.
        const spin = scene.getObjectByName("spin");
        const cars = [0, 1, 2, 3].flatMap(
            (car) => scene.getObjectByName(`car-${car}`) ?? [],
        );
        const bulbs = scene.getObjectByName("bulbs");
        const marks = scene.getObjectByName("halos");
        const beam = scene.getObjectByName("beam");
        const evening = scene.getObjectByName("evening");
        const apart = [spin, ...cars, bulbs, marks, beam, evening].filter(
            (node) => node !== undefined,
        );
        const fixtures = readFixtureClass(placement.piece);
        const pieceId = `${id}/${order}:${placement.piece}`;
        if (marks && !fixtures.marks)
            throw new Error(
                `${placement.piece} lays marks, and its fixtures name no kind for them`,
            );
        //  Marks under a ride's bulbs are its band's, which only this group
        //  draws, and marks at a piece's root each name one fixture of it.
        const isBand = !!marks && !!bulbs && marks.parent === bulbs;
        const markSpots =
            marks && (!isBand || isLitDrawn)
                ? readMarks(scene, marks, matrix, drift).map((halo) =>
                      readMarkSpot(halo, low),
                  )
                : [];
        const faces: LitFace[] = [];
        if (evening && isLitDrawn)
            pieces.push(
                addEvening(
                    lit.parts,
                    readNodeMatrix(scene, evening, matrix),
                    evening,
                    drift,
                    order,
                    { id: `${pieceId}/evening`, screens: litScreens },
                ),
            );
        if (bulbs && isLitDrawn) {
            const bulbFaces: LitFace[] = [];
            for (const { mesh, matrix: local, material } of readMeshes(
                bulbs,
                marks ? [marks] : [],
            )) {
                const geometry = readPlain(
                    mesh.geometry,
                    readNodeMatrix(scene, bulbs, matrix).multiply(local),
                    drift,
                );
                lit.parts[material].push(geometry);
                if (material === "glow")
                    bulbFaces.push(...readLitFaces(geometry));
            }
            //  Its bulbs cast no streak on the sea.
            if (marks && fixtures.marks && isBand)
                pieces.push({
                    id: `${pieceId}/bulbs`,
                    faces: bulbFaces,
                    kinds: litTrim,
                    screens: litScreens,
                    drift,
                    marks: {
                        shape: MarkShape.Band,
                        kind: readBandKind(pieceId, fixtures.marks),
                        spots: markSpots,
                    },
                });
        }
        for (const { mesh, matrix: local, material } of readMeshes(
            scene,
            apart,
        )) {
            const geometry = readPlain(
                mesh.geometry,
                matrix.clone().multiply(local),
                drift,
                material !== "glow"
                    ? placement.tint
                    : placement.isUnlit
                      ? out
                      : undefined,
            );
            if (
                night &&
                placement.piece === "lighthouse" &&
                material === "glow"
            ) {
                // The lantern stands above the gallery (27.4 m after
                // lighthouse.py scales the tower). Leave the villa alone.
                const position = geometry.getAttribute("position");
                const color = geometry.getAttribute("color");
                for (let i = 0; i < color.count; i++) {
                    if (position.getY(i) - placement.y < 27.4) continue;
                    color.setXYZ(
                        i,
                        color.getX(i) * 3,
                        color.getY(i) * 2.6,
                        color.getZ(i) * 2,
                    );
                }
            }
            if (placement.piece === "beach-bar" && material === "glow") {
                // The bar's lit drum runs from 2.1 to 4.3 m in venue/props.py.
                // Its radius is 1.5 m. The lowest string bulbs dip below
                // its top, but stand well outside the drum.
                const axis = new Vector3(3.2, 0, -0.6).applyMatrix4(matrix);
                const positions = geometry.getAttribute("position");
                const color = geometry.getAttribute("color");
                for (let i = 0; i < color.count; i++) {
                    const height = positions.getY(i) - placement.y;
                    if (
                        height > 4.31 ||
                        measureLength(
                            positions.getX(i) - axis.x,
                            positions.getZ(i) - axis.z,
                        ) > 1.6
                    )
                        continue;
                    const spill = (height - 2.1) / 2.2;
                    color.setXYZ(
                        i,
                        color.getX(i) * (0.5 + 2.1 * spill),
                        color.getY(i) * (0.46 + 1.46 * spill),
                        color.getZ(i) * (0.42 + 1.08 * spill),
                    );
                }
            }
            if (night && placement.piece === "club") {
                if (material === "glow") {
                    const frames = lightWindows(geometry, low);
                    if (frames) parts.matte.push(frames);
                } else lightClub(geometry, placement.y);
            }
            parts[material].push(geometry);
            if (material === "glow") {
                const glowFaces = readLitFaces(geometry);
                lights.push(...readFaceLights(glowFaces, 1.1, drift));
                //  An unlit copy's faces are dark, so it casts no glow.
                if (!placement.isUnlit) faces.push(...glowFaces);
            } else if (drift === still) {
                readFeet(geometry, placement.y, feet);
            }
        }
        pieces.push({
            id: pieceId,
            faces,
            kinds: fixtures,
            screens,
            drift,
            ...(fixtures.marks && markSpots.length > 0 && !isBand
                ? {
                      marks: {
                          shape: MarkShape.Lone,
                          kind: fixtures.marks,
                          spots: markSpots,
                      },
                  }
                : {}),
        });
        scene.updateWorldMatrix(true, true);
        const inverse = scene.matrixWorld.clone().invert();
        if (beam) {
            const pivot = new Vector3().setFromMatrixPosition(
                readNodeMatrix(scene, beam, matrix),
            );
            for (const { mesh, matrix: local } of readMeshes(beam))
                beamParts.push(
                    setTurning(readPlain(mesh.geometry, sized(local)), pivot, [
                        (Math.PI * 2) / beamSweep.turnSeconds,
                        0,
                        0,
                        1,
                    ]),
                );
        }
        if (spin) {
            const pivot = new Vector3().setFromMatrixPosition(
                matrix
                    .clone()
                    .multiply(inverse.clone().multiply(spin.matrixWorld)),
            );
            for (const { mesh, matrix: local, material } of readMeshes(spin)) {
                const geometry = readPlain(mesh.geometry, sized(local));
                setTurning(geometry, pivot, [
                    (Math.PI * 2) / swingTurnSeconds,
                    0,
                    0,
                    1,
                ]);
                turning[material].push(geometry);
            }
        }
        //  Two of each car, one train of eight.
        [...cars, ...cars].forEach((car, index) => {
            for (const { mesh, matrix: local, material } of readMeshes(car))
                train[material].push(
                    fillAttribute(
                        readPlain(mesh.geometry, sized(local)),
                        "car",
                        [index],
                    ),
                );
        });
        if (cars.length > 0)
            coaster = {
                x: placement.x,
                z: placement.z,
                yaw: (placement.turn * Math.PI) / 180,
            };
    }
    yield;
    let boatCorners = 0;
    const strings: GlowRecord<VenueScreen>[] = [];
    if (coastPlacements) {
        for (const { cable, bulbs, record } of hangBeachStrings(
            coastPlacements,
        )) {
            parts.matte.push(cable);
            parts.glow.push(...bulbs);
            strings.push(record);
        }
    }
    if (isEverywhere) {
        addTraffic(turning, scenes.get(readPiecePath("road-car", low)));
        // A sail on each side of the lookout, clear of a wider beach.
        const near = readDinghies(numbers).map(({ x, z, size, accent }) =>
            buildDinghy(x, seaLevel, z, size, accent),
        );
        parts.leaf.push(...near);
        // Crop the dinghies for the Garage’s beach replay.
        if (!night)
            for (const boat of near)
                boatCorners +=
                    boat.index?.count ?? boat.getAttribute("position").count;
    }
    //  The town's own lamps and the hills' far lights, each a lit face of
    //  its own, which lights no wall and no ground.
    for (const [list, into, onScreens, kind] of [
        [town?.lamps ?? [], parts.glow, screens, Fixture.Lamp],
        [
            isLitDrawn ? (town?.far ?? []) : [],
            lit.parts.glow,
            litScreens,
            Fixture.Far,
        ],
    ] as const)
        list.forEach((light, index) => {
            const face = buildLightFace(light);
            into.push(face);
            pieces.push({
                id: `${id}/${kind}-${index}`,
                faces: readLitFaces(face),
                kinds: { lamp: kind, window: kind },
                screens: onScreens,
                drift: still,
            });
        });
    yield* warmCorners(
        [...parts.matte, ...parts.leaf],
        [...lights, ...nearLights],
        pools,
    );
    yield;
    const matte = mergeAll(parts.matte);
    yield;
    return {
        boatCorners,
        parts: {
            matte,
            glow: mergeAll(parts.glow),
            leaf: mergeAll(parts.leaf),
        },
        turning: {
            matte: mergeAll(turning.matte),
            glow: mergeAll(turning.glow),
        },
        train: { matte: mergeAll(train.matte), glow: mergeAll(train.glow) },
        lit: {
            parts: {
                matte: mergeAll(lit.parts.matte),
                glow: mergeAll(lit.parts.glow),
                leaf: mergeAll(lit.parts.leaf),
            },
        },
        beams: mergeAll(beamParts),
        coaster,
        lights,
        strings,
        pieces,
        feet,
    };
}

/** The glows under a piece's node `marks`, in the frame `matrix` gives the
 *  piece's root. */
function readMarks(
    root: Object3D,
    marks: Object3D,
    matrix: Matrix4,
    drift: Drift = still,
) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    return readMeshes(marks).flatMap(({ mesh, matrix: local }) =>
        readHalos(
            readPlain(
                mesh.geometry,
                matrix
                    .clone()
                    .multiply(inverse)
                    .multiply(marks.matrixWorld)
                    .multiply(local),
            ),
            drift,
        ),
    );
}

/** The matrix that places `node`, under the piece `root` placed at
 *  `matrix`. */
function readNodeMatrix(root: Object3D, node: Object3D, matrix: Matrix4) {
    root.updateWorldMatrix(true, true);
    return matrix
        .clone()
        .multiply(root.matrixWorld.clone().invert())
        .multiply(node.matrixWorld);
}

/** A part's matrix in its own frame, at the world's size. */
function sized(matrix: Matrix4) {
    return new Matrix4()
        .makeScale(kitScale, kitScale, kitScale)
        .multiply(matrix);
}

function setTurning(
    geometry: BufferGeometry,
    pivot: Vector3,
    turn: readonly number[],
) {
    fillAttribute(geometry, "pivot", pivot.toArray());
    fillAttribute(geometry, "turn", turn);
    return geometry;
}

/** A terrace's evening, `node` placed at `matrix`: one to three of its
 *  rooms, picked by the piece's `order` among those its kit draws, lit in
 *  `into` and nowhere else. Returns them as one source of glows. */
function addEvening(
    into: Parts,
    matrix: Matrix4,
    node: Object3D,
    drift: Drift,
    order: number,
    { id, screens }: { id: string; screens: readonly VenueScreen[] },
): GlowPiece<VenueScreen> {
    const parts = readMeshes(node).map(({ mesh, matrix: local }) =>
        readPlain(mesh.geometry, matrix.clone().multiply(local), drift),
    );
    const merged = mergeAll(parts);
    const faces = merged ? readLitFaces(merged) : [];
    const rooms = gatherFixtures(faces);
    const count = 1 + Math.floor(hashPair(order + 31, 17) * 3);
    const kept = rooms
        .map((room, index) => ({ room, rank: hashPair(order, index + 7) }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, count)
        .flatMap(({ room }) => room.faces);
    if (merged) {
        into.glow.push(keepTriangles(merged, kept));
        merged.dispose();
    }
    return {
        id,
        faces: kept.flatMap((face) => faces[face] ?? []),
        kinds: { lamp: Fixture.Room, window: Fixture.Room },
        screens,
        drift,
    };
}

/** The glow a piece's mark stands for: a lit face of its `size`, in a
 *  light the same in the air at every level, where the lamps' own halos are
 *  fainter with bloom. */
function readMarkSpot(halo: Halo, low: boolean): GlowSpot {
    const gain = 0.5 / haloGain(low);
    return {
        x: halo.x,
        y: halo.y,
        z: halo.z,
        color: halo.color.map((value) => value * gain),
        faceHalf: halo.size,
        drift: halo.drift,
        ...(halo.orbit ? { orbit: halo.orbit } : {}),
    };
}

/** The cars on the coast road past the fair, each way in its own lane. They
 *  keep to the stretch beside the court, so none drives behind an end. */
function addTraffic(turning: Parts, scene: Object3D | undefined) {
    if (!scene) return;
    for (let i = 0; i < traffic.cars; i++) {
        const way = i % 2 ? -1 : 1;
        const pivot = new Vector3(0, 0, road.out + way * 1.9);
        const turn = new Matrix4().makeRotationY(way > 0 ? 0 : Math.PI);
        for (const { mesh, matrix, material } of readMeshes(scene))
            turning[material].push(
                setTurning(
                    readPlain(
                        mesh.geometry,
                        turn.clone().multiply(sized(matrix)),
                        still,
                        material === "glow"
                            ? undefined
                            : traffic.paints[i % traffic.paints.length],
                    ),
                    pivot,
                    [
                        way * (way > 0 ? 11 : 9.5),
                        (i * 0.618) % 1,
                        1,
                        traffic.halfRun,
                    ],
                ),
            );
    }
}

const readDrift = ({ drift }: GlowSpot) => [
    drift.wind ?? 0,
    drift.bob,
    drift.sail,
    drift.phase,
];

/** The whole seaside from the loaded files, and the lights it lays on the
 *  ground. */
//  ponytail: a piece some screens leave out is built static, its bulbs
//  dropped, its lamps
//  lighting only its own corners and no ground, and a swing or a
//  train on it turns with the fair everywhere; a turning piece of its own
//  per group lifts that when one is wanted.
function* assembleSeaside(
    groups: readonly ScreenGroup<Standing>[],
    scenes: ReadonlyMap<string, Object3D | undefined>,
    numbers: ArenaNumbers,
    low: boolean,
    coast?: {
        placements: readonly LobbyPlacement[];
        screen: VenueScreen;
        shared?: readonly BeachMesh[];
    },
) {
    const screen = coast?.screen ?? VenueScreen.Match;
    const home = screen === VenueScreen.Home;
    const course = screen === VenueScreen.Course;
    const [everywhere, ...dressing] = groups;
    const {
        feet: commonFeet,
        strings,
        ...seaside
    } = yield* buildSeaside(everywhere?.members ?? [], scenes, numbers, low, {
        id: "all",
        screens: everywhere?.screens ?? everyScreen,
        isEverywhere: true,
        nearLights: [],
        coastPlacements: home ? coast?.placements : undefined,
        night: !home,
        town: scatterLights(numbers, matchLight.sunlit),
    });
    const courtBacks =
        low && isBallScreen(screen) && seaside.parts.matte
            ? cutCourtBacks(seaside.parts.matte, numbers)
            : undefined;
    if (courtBacks) seaside.parts.matte = courtBacks.inside;
    const extras = [];
    for (const group of dressing)
        extras.push({
            screens: group.screens,
            ...(yield* buildSeaside(group.members, scenes, numbers, low, {
                id: group.screens.join("-"),
                screens: group.screens,
                isEverywhere: false,
                nearLights: seaside.lights,
                night: !home,
            })),
        });
    yield;
    const beach = yield* placeLobbyModels(
        coast?.placements ?? [],
        scenes,
        screen,
        coast?.shared,
    );
    const feet = commonFeet.concat(
        beach.feet,
        ...extras.map(({ feet }) => feet),
    );
    yield;
    const ground = yield* paintGroundMap(
        seaside.lights,
        feet,
        pools.flatMap(({ x, z, ground }) =>
            ground ? [{ x, z, color: poolColor, reach: ground }] : [],
        ),
    );
    yield;
    const records = [...strings];
    if (home) {
        const lamps = strings.flatMap(({ halos }) => halos);
        for (const mesh of beach.meshes) warmByStrings(mesh, lamps);
    }
    const faults: string[] = [];
    const rules = {
        litOn: rides.litOn,
        order: everyScreen,
        isOverSea: (x: number, z: number) =>
            z * seaSide >= measureWaterline(numbers, x) + 4,
    };
    for (const piece of [
        seaside.pieces,
        ...extras.map(({ pieces }) => pieces),
    ].flat()) {
        yield;
        const group = collectGlows([piece], rules);
        records.push(...group.records);
        faults.push(...group.faults);
    }
    if (beach.bulbs.length)
        records.push({
            id: home ? "lobby:bulbs" : "court:bulbs",
            kind: Fixture.Bulb,
            halos: beach.bulbs,
            haloScreens: home
                ? [VenueScreen.Home]
                : course
                  ? [VenueScreen.Course]
                  : [VenueScreen.Match, VenueScreen.Practice],
            streaks: [],
            streakScreens: [],
        });
    // On the course the four long streaks are quads on the sea.
    // Home instead shades the rollers from the same four anchors.
    if (course && beach.shoreLamps) records.push(...beach.shoreLamps);
    yield;
    const placed = placeGlows(records, everyScreen);
    return {
        ...seaside,
        courtBacks,
        // The live court camera cannot see the beach over
        // the boards. Keep the static mask only with the home kit.
        shade: home ? bakeBeachShade(feet, flagFeet) : undefined,
        ground,
        beach: beach.meshes,
        shoreLamps: beach.shoreLamps ?? [],
        dressing: extras.map(({ screens, parts }) => ({ screens, parts })),
        records,
        faults,
        placed,
        glows: placed.map(({ screens, halos, streaks }) => ({
            screens,
            ...composeLights(halos, streaks),
        })),
    };
}

/** One set of screens' halos and the sea's streaks, as quads. */
function composeLights(
    lamps: readonly HaloSpot[],
    streaked: readonly StreakSpot[],
) {
    const halos = buildQuads(lamps.length, {
        at: { size: 3, read: (i) => readAt(lamps[i]) },
        color: { size: 3, read: (i) => lamps[i]?.color ?? [0, 0, 0] },
        size: { size: 1, read: (i) => [lamps[i]?.size ?? 0] },
        drift: {
            size: 4,
            read: (i) => (lamps[i] ? readDrift(lamps[i]) : []),
        },
        orbit: { size: 4, read: (i) => lamps[i]?.orbit ?? [0, 0, 0, 0] },
    });
    const streaks = buildQuads(streaked.length, {
        at: { size: 3, read: (i) => readAt(streaked[i]) },
        color: { size: 3, read: (i) => streaked[i]?.color ?? [0, 0, 0] },
        size: { size: 1, read: (i) => [streaked[i]?.size ?? 0] },
        reach: { size: 1, read: (i) => [streaked[i]?.reach ?? 0] },
        drift: {
            size: 4,
            read: (i) => (streaked[i] ? readDrift(streaked[i]) : []),
        },
    });
    return { halos, streaks };
}

/** How bright the halos are drawn: brighter on Low, which has no bloom. */
const haloGain = (low: boolean) => (low ? 0.6 : 0.35);

// Starting at home builds both sets during loading. A direct join builds
// home on the first return from play. Flights yield between batches.
export function composeSeaside(...args: Parameters<typeof assembleSeaside>) {
    const steps = assembleSeaside(...args);
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
}

type SeasideSet = ReturnType<typeof composeSeaside>;
const keepPlay = keepBuilt<SeasideSet>();
const keepHome = keepBuilt<SeasideSet>();

/** Load the fair with the court. The launch and sloop load at home,
 *  the wider fleet on a flight. */
export function readVenueFiles(
    numbers: ArenaNumbers,
    low: boolean,
    screen: VenueScreen,
) {
    const home = screen === VenueScreen.Home;
    const layout = readStanding(numbers, low);
    const all = layout.filter(keepLobbyPiece);
    // Match and practice share a dedicated kit. Fold the dark promenade
    // into its permanent batches rather than loading two copies per end.
    const playScreen = home ? VenueScreen.Match : screen;
    const inPlay = layout
        .filter((row) => keepCourtPiece(row, playScreen))
        .filter(({ screens }) => !screens || screens.includes(playScreen))
        .map((row) => {
            const dressed = dressNightPiece(row);
            return {
                ...dressed,
                y: row.y,
                screens: isBallScreen(playScreen) ? undefined : dressed.screens,
            };
        });
    const models = readLobbyPlacements(layout, numbers);
    const court = models.filter(({ motion }) => motion !== "waves");
    const paths = [
        ...new Set([
            ...inPlay.map(({ piece, isFull }) =>
                readPiecePath(piece, low && !isFull),
            ),
            readPiecePath("road-car", low),
            ...court.map(({ path }) => path),
        ]),
    ];
    const kitCount = paths.length;
    const lobby = home ? models : undefined;
    if (lobby) {
        const extra = new Set([
            ...all.map(({ piece, isFull }) =>
                readPiecePath(piece, low && !isFull),
            ),
            ...lobby.map(({ path }) => path),
        ]);
        for (const path of extra) if (!paths.includes(path)) paths.push(path);
    }
    return { all, inPlay, paths, kitCount, lobby, court };
}

/** Merge the court before the player can leave home. Keep both sets
 *  across screen changes, including their ground light and shade. */
export function prepareSeaside(
    {
        all,
        inPlay,
        paths,
        kitCount,
        lobby,
        court,
    }: ReturnType<typeof readVenueFiles>,
    files: readonly Object3D[],
    numbers: ArenaNumbers,
    low: boolean,
) {
    const scenes = new Map(paths.map((path, i) => [path, files[i]]));
    const play = keepPlay(numbers, low, files.slice(0, kitCount), () =>
        composeSeaside(groupByScreens(inPlay), scenes, numbers, low, {
            placements: court,
            screen: VenueScreen.Match,
        }),
    );
    const home =
        lobby &&
        keepHome(numbers, low, files, () =>
            composeSeaside(groupByScreens(all), scenes, numbers, low, {
                placements: lobby,
                screen: VenueScreen.Home,
                shared: play.beach,
            }),
        );
    return { play, home };
}

function readGeometries(built: SeasideSet) {
    return [
        ...Object.values(built.parts),
        built.courtBacks?.full,
        ...built.beach.map(({ geometry }) => geometry),
        ...Object.values(built.turning),
        ...Object.values(built.train),
        ...Object.values(built.lit.parts),
        built.beams,
        ...built.dressing.flatMap((group) => Object.values(group.parts)),
        ...built.glows.flatMap(({ halos, streaks }) => [halos, streaks]),
    ];
}

function disposeSeaside(built: SeasideSet) {
    for (const { still, moving } of built.beach) {
        still.dispose();
        if (moving !== still) moving.dispose();
    }
    for (const geometry of readGeometries(built)) geometry?.dispose();
}

/** Keep one track and its train materials through every screen change. */
export function useVenueResources(
    play: SeasideSet,
    home: SeasideSet | undefined,
    numbers: ArenaNumbers,
    low: boolean,
    reducedMotion = false,
    course?: SeasideSet,
) {
    const lastHomeRef = useRef<SeasideSet | undefined>(undefined);
    useEffect(
        () => () => {
            disposeSeaside(play);
            if (lastHomeRef.current) disposeSeaside(lastHomeRef.current);
            lastHomeRef.current = undefined;
        },
        [play],
    );
    useEffect(() => {
        if (!home || lastHomeRef.current === home) return;
        if (lastHomeRef.current) disposeSeaside(lastHomeRef.current);
        lastHomeRef.current = home;
    }, [play, home]);
    useEffect(
        () => () => {
            if (course) disposeSeaside(course);
        },
        [course],
    );
    const coaster = play.coaster;
    const train = useMemo(
        () =>
            coaster
                ? createTrainMaterials(numbers, coaster, { reducedMotion })
                : null,
        [numbers, coaster, reducedMotion],
    );
    useEffect(
        () => () => {
            if (train) for (const made of Object.values(train)) made.dispose();
        },
        [train],
    );
    const materials = useMemo(() => {
        const options = { reducedMotion };
        return {
            kit: createKitMaterials(numbers, options),
            turning: createTurningMaterials(numbers, options),
            halos: createHaloMaterial(haloGain(low), options),
            streaks: createStreakMaterial(options),
            beams: createBeamMaterial(
                haloGain(low),
                beamSweep.stretch,
                options,
            ),
        };
    }, [numbers, low, reducedMotion]);
    useEffect(
        () => () => {
            const { kit, turning, halos, streaks, beams } = materials;
            for (const made of [
                ...Object.values(kit),
                ...Object.values(turning),
                halos,
                streaks,
                beams,
            ])
                made.dispose();
        },
        [materials],
    );

    return { ...materials, train };
}

function BeachShadows({ base, parked }: { base: Uint8Array; parked: boolean }) {
    const count = useQuery(CarTrait).length;
    const lineup = useThree(({ size }) =>
        readLineup(parked ? count : 0, size.width / size.height),
    );
    useLayoutEffect(() => {
        paintBeachShade(base, lineup);
    }, [base, lineup]);
    return null;
}

export function* assembleFlight(
    { paths, inPlay, court }: ReturnType<typeof readVenueFiles>,
    files: readonly Object3D[],
    numbers: ArenaNumbers,
    low: boolean,
    play: SeasideSet,
) {
    const course = yield* assembleSeaside(
        groupByScreens(inPlay),
        new Map(paths.map((path, i) => [path, files[i]])),
        numbers,
        low,
        {
            placements: court,
            screen: VenueScreen.Course,
            shared: play.beach,
        },
    );
    // Three otherwise scans the whole course in the first frame that
    // projects its meshes, even for a hidden warm copy.
    for (const geometry of readGeometries(course)) {
        yield;
        geometry?.computeBoundingSphere();
    }
    return course;
}

interface Flight {
    play: SeasideSet;
    course: SeasideSet;
}

interface FlightProps {
    numbers: ArenaNumbers;
    low: boolean;
    play: SeasideSet;
    publish: (ready: Flight) => void;
}

// Loading the fair must never suspend a return to the parked cars.
// Keep the previous view until the full course, including ground light,
// is ready. A quality change discards work for the old court.
export function FlightLoader(props: FlightProps) {
    return (
        <Suspense fallback={null}>
            <FlightModels {...props} />
        </Suspense>
    );
}

function FlightModels({ numbers, low, play, publish }: FlightProps) {
    const files = useMemo(
        () => readVenueFiles(numbers, low, VenueScreen.Course),
        [numbers, low],
    );
    const loaded = useModel(files.paths);
    useEffect(() => {
        const steps = assembleFlight(
            files,
            loaded.map(({ scene }) => scene),
            numbers,
            low,
            play,
        );
        function advance() {
            const until = performance.now() + 4;
            do {
                const next = steps.next();
                if (next.done) {
                    publish({ play, course: next.value });
                    return;
                }
            } while (performance.now() < until);
            timer = setTimeout(advance, 0);
        }
        let timer = setTimeout(advance, 0);
        return () => clearTimeout(timer);
    }, [files, loaded, numbers, low, play, publish]);
    return null;
}

function Seaside({ numbers, low }: { numbers: ArenaNumbers; low: boolean }) {
    const { screen: view, isLeaverHome } = useBeachView();
    const { kit: requested, isParked } = pickVenueDress(
        view,
        useSceneWhere(),
        isLeaverHome,
    );
    const deferred = useDeferredValue(requested);
    const screen = requested === VenueScreen.Home ? deferred : requested;
    const showHome = screen === VenueScreen.Home;
    const flying = screen === VenueScreen.Course;
    const training = useHomePage((state) => state.page === HomePage.Training);
    const [visited, setVisited] = useState(false);
    if (!visited && (training || flying)) setVisited(true);
    const [flight, setFlight] = useState<Flight>();
    // A direct join can visit home for the first time on its way out.
    // Setup has the same sky and beach as home, without parked cars.
    const files = useMemo(
        () =>
            readVenueFiles(
                numbers,
                low,
                showHome ? VenueScreen.Home : VenueScreen.Match,
            ),
        [numbers, low, showHome],
    );
    const loaded = useModel(files.paths);
    const { play, home } = useMemo(
        () =>
            prepareSeaside(
                files,
                loaded.map(({ scene }) => scene),
                numbers,
                low,
            ),
        [files, loaded, numbers, low],
    );
    const course = flight?.play === play ? flight.course : undefined;
    const built = (flying ? course : showHome ? home : undefined) ?? play;
    const garage = useGarageView();
    useLayoutEffect(() => {
        const {
            boatCorners,
            parts: { leaf },
        } = built;
        if (!boatCorners || !leaf?.index) return;
        const count = leaf.index.count;
        leaf.setDrawRange(0, garage ? count - boatCorners : count);
    }, [built, garage]);
    const reducedMotion = useLiveReducedMotion();
    const materials = useVenueResources(
        play,
        home,
        numbers,
        low,
        reducedMotion,
        course,
    );
    useLayoutEffect(() => {
        showGroundMap(built.ground);
        setShoreLamps(built.shoreLamps);
        return () => setShoreLamps([]);
    }, [built]);
    const homeHalos = useMemo(
        () => createHaloMaterial(haloGain(low), { reducedMotion, home: true }),
        [low, reducedMotion],
    );
    useEffect(() => () => homeHalos.dispose(), [homeHalos]);
    useEffect(() => {
        screenLight.uplit.value = uplights.shownOn.includes(screen) ? 1 : 0;
        screenLight.quiet.value = isBallScreen(screen) ? 1 : 0;
    }, [screen]);
    return (
        <group name="venue">
            {visited && (
                <FlightLoader
                    numbers={numbers}
                    low={low}
                    play={play}
                    publish={setFlight}
                />
            )}
            {home?.shade && (
                <BeachShadows base={home.shade} parked={isParked} />
            )}
            <VenueMeshes
                built={built}
                screen={screen}
                materials={
                    showHome ? { ...materials, halos: homeHalos } : materials
                }
            />
            {/* Warm the court's own buffers and shaders, even when the
                home camera looks away from the court. */}
            {built !== play && (
                <WarmCopies characterFade={false}>
                    <VenueMeshes
                        built={play}
                        screen={VenueScreen.Match}
                        materials={materials}
                    />
                </WarmCopies>
            )}
            {course && !flying && (
                <WarmCopies characterFade={false}>
                    <VenueMeshes
                        built={course}
                        screen={VenueScreen.Course}
                        materials={materials}
                    />
                </WarmCopies>
            )}
        </group>
    );
}

function VenueMeshes({
    built,
    screen,
    materials,
}: {
    built: SeasideSet;
    screen: VenueScreen;
    materials: ReturnType<typeof useVenueResources>;
}) {
    const { kit, halos, streaks, turning, train } = materials;
    // The shaders move the corners, so nothing is culled by where they stood.
    return (
        <>
            <LobbyModels meshes={built.beach} />
            <KitMeshes
                parts={built.parts}
                kit={kit}
                courtBacks={built.courtBacks}
            />
            <group name="venue-bulbs" visible={rides.litOn.includes(screen)}>
                <KitMeshes parts={built.lit.parts} kit={kit} />
            </group>
            {built.glows.map((set) => (
                <group
                    key={set.screens.join()}
                    name={`venue-glows-${set.screens.join("-")}`}
                    visible={set.screens.includes(screen)}
                >
                    <Lamps
                        halos={set.halos}
                        streaks={set.streaks}
                        materials={{ halos, streaks }}
                    />
                </group>
            ))}
            {built.beams && (
                <mesh
                    name="venue-beams"
                    geometry={built.beams}
                    material={materials.beams}
                    visible={beamSweep.shownOn.includes(screen)}
                    renderOrder={0.7}
                    frustumCulled={false}
                />
            )}
            {built.dressing.map((group) => (
                <group
                    key={group.screens.join()}
                    name={`venue-${group.screens.join("-")}`}
                    visible={group.screens.includes(screen)}
                >
                    <KitMeshes parts={group.parts} kit={kit} />
                </group>
            ))}
            {(["matte", "glow"] as const).map((name) => {
                const geometry = built.turning[name];
                return (
                    geometry && (
                        <mesh
                            key={name}
                            geometry={geometry}
                            material={turning[name]}
                            frustumCulled={false}
                        />
                    )
                );
            })}
            {train &&
                (["matte", "glow"] as const).map((name) => {
                    const geometry = built.train[name];
                    return (
                        geometry && (
                            <mesh
                                key={name}
                                geometry={geometry}
                                material={train[name]}
                                frustumCulled={false}
                            />
                        )
                    );
                })}
        </>
    );
}

/** One group's still pieces, a mesh for each of the kit's materials. */
function KitMeshes({
    parts,
    kit,
    courtBacks,
}: {
    courtBacks?: SeasideSet["courtBacks"];
    parts: Partial<Record<KitMaterial, BufferGeometry | null>>;
    kit: Partial<Record<KitMaterial, Material>>;
}) {
    return (["matte", "glow", "leaf"] as const).map((name) => {
        const geometry = parts[name];
        const material = kit[name];
        return (
            geometry &&
            material &&
            (name === "matte" && courtBacks ? (
                <CourtBackdrop
                    key={name}
                    courtBacks={courtBacks}
                    material={material}
                />
            ) : (
                <mesh
                    key={name}
                    geometry={geometry}
                    material={material}
                    frustumCulled={false}
                />
            ))
        );
    });
}

/** The close and wide indices share their vertices and the same draw. */
export function CourtBackdrop({
    courtBacks,
    material,
}: {
    courtBacks: NonNullable<SeasideSet["courtBacks"]>;
    material: Material;
}) {
    const ref = useRef<Mesh>(null);
    const eye = useMemo(() => new Vector3(), []);
    const placedAt = useRef(-1);
    const clock = useThree((state) => state.clock);
    const show = (camera: Camera) => {
        if (ref.current)
            ref.current.geometry = courtBacks.bounds.containsPoint(
                camera.getWorldPosition(eye),
            )
                ? courtBacks.inside
                : courtBacks.full;
    };
    useRigPlaced((camera) => {
        placedAt.current = clock.elapsedTime;
        show(camera);
    });
    useFrame(({ camera }) => {
        if (placedAt.current !== clock.elapsedTime) show(camera);
    });
    useBeforeCapture((camera) => {
        const mesh = ref.current;
        const previous = mesh?.geometry;
        show(camera);
        return () => {
            if (mesh && previous) mesh.geometry = previous;
        };
    });
    return (
        <mesh
            ref={ref}
            geometry={courtBacks.inside}
            material={material}
            frustumCulled={false}
        />
    );
}

/** One group's lamps: their soft glows, and their streaks on the sea. */
function Lamps({
    halos,
    streaks,
    materials,
}: {
    halos: BufferGeometry;
    streaks: BufferGeometry;
    materials: { halos: Material; streaks: Material };
}) {
    return (
        [
            ["streaks", streaks, materials.streaks, 0.6],
            ["halos", halos, materials.halos, 0.7],
        ] as const
    ).map(
        ([name, geometry, material, order]) =>
            hasTriangles(geometry) && (
                <mesh
                    key={name}
                    geometry={geometry}
                    material={material}
                    //  After the sky, which would cover them, and before
                    //  the court's glass.
                    renderOrder={order}
                    frustumCulled={false}
                />
            ),
    );
}

function readAt(light: Pick<FairLight, "x" | "y" | "z"> | undefined) {
    return light ? [light.x, light.y, light.z] : [];
}
