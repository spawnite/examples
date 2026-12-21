import { measureLength } from "@spawnite/engine/core";
import { matchLight } from "../light/matchLight";
import { measureEndStands } from "../court/standLayout";
import { Box3, BufferGeometry, Matrix4, type Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    kitScale,
    measureGround,
    readDinghies,
    measureWaterline,
    road,
    seaLevel,
    seaSide,
} from "../../arena/coast";
import { bakeBeachShade } from "./beachShade";
import { flagFeet } from "./FestivalFlags";
import { paintGroundMap } from "./groundMap";
import { hangBeachStrings, warmByStrings } from "../lobby/beachStrings";
import { findLobbyModel } from "../lobby/lobbyVenue";
import {
    placeLobbyModels,
    type LobbyPlacement,
    type BeachMesh,
} from "../lobby/LobbyModels";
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
import {
    buildQuads,
    fillAttribute,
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
    type VenuePlacement,
    swingTurnSeconds,
    traffic,
    venueLayout,
} from "./venueLayout";
import {
    everyScreen,
    isBallScreen,
    type ScreenGroup,
    VenueScreen,
} from "./venueScreens";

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
export function* assembleSeaside(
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
export const haloGain = (low: boolean) => (low ? 0.6 : 0.35);

// Starting at home builds both sets during loading. A direct join builds
// home on the first return from play. Flights yield between batches.
export function composeSeaside(...args: Parameters<typeof assembleSeaside>) {
    const steps = assembleSeaside(...args);
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
}

export type SeasideSet = ReturnType<typeof composeSeaside>;

function readAt(light: Pick<FairLight, "x" | "y" | "z"> | undefined) {
    return light ? [light.x, light.y, light.z] : [];
}
