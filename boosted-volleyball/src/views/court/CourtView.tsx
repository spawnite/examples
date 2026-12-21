import { sandMapPaths } from "../venue/beachSand";
import { useFrame, useThree } from "@react-three/fiber";
import {
    readDrawnFlight,
    readGameSeconds,
    TransformTrait,
    useBeforeCapture,
    useControlled,
    useImageTexture,
    useQualitySettings,
    useQuery,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferGeometry,
    type Camera,
    Float32BufferAttribute,
    type Group,
    type Mesh,
    NoColorSpace,
    RepeatWrapping,
    Vector3,
} from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import { Side } from "../../rules/sides";
import { courtColors, createFloorMaterial } from "./courtMaterials";
import { createBoardMaterial } from "./boardMaterial";
import { createGlassMaterial } from "./glassMaterial";
import {
    ballAt,
    ballRadius,
    ballRing,
    ringRise,
    carAt,
    crowdDensity,
    endTint,
    cageFrame,
    endTintTeam,
    latticeStrength,
    sandTone,
} from "./courtTuning";
import { measureRingRise } from "../ball/ballRing";
import { buildArenaSurface, readCurveRadius } from "../../arena/surface";
import { boardHeight, readBoardTop } from "./boardRun";
import {
    buildCourtFaces,
    buildCurvedCourt,
    clipShaded,
    type CurvedCourt,
    cutFace,
    FaceKind,
    readOutsideCourt,
    type CourtFace,
    type Point,
} from "./courtShape";
import { BallTrait, findBall } from "../../ball/ball";
import { CarTrait } from "../../car/car";
import { CourtNet } from "./CourtNet";
import { lobbyView } from "../light/seasideLight";
import { CourtGlass } from "./CourtGlass";
import { tuningDefaults } from "../../tuning/defaults";
import { readTuning, TuningTrait } from "../../tuning/tuning";
import { readMatch } from "../../rules/matchState";
import { readPointRingShare } from "../effects/pointBall";
import { useAppliedArena } from "./useAppliedArena";
import {
    buildBoardBacks,
    buildBoardCap,
    createBoardBackMaterial,
    placeBackHoles,
    placeGlassHoles,
    readBackHoles,
    readBacksShown,
    readCapSight,
    readChaseHole,
    readInsideRail,
    type ChaseSight,
} from "./boardBacks";
import { createGlassChart, type ChartPoint } from "./glassChart";
import { useRigPlaced } from "../camera/rigPlaced";
import { keepBuilt } from "./keepBuilt";

//  The enclosed court: the sand floor, the base walls in each side's
//  colour with their cream rim, the glass walls, corner walls, top edges
//  and roof with the lattice on them, all alike, and the net. One thin
//  line runs all round the roof's edge, where the ends' lattice meets the
//  roof's, and closes on itself. No other line is drawn where two glass
//  faces meet, since overhead it would end in open sky at a far corner.
//  The optional cage frame line is the glass material's own. The end faces
//  read as surfaces, never as an opening: the lattice inside them and a
//  light tint on their lowest row of panels. Every surface is cut from the
//  numbers the arena's colliders stand at, and cut again when the arena is
//  rebuilt.

/** Each panel's tint, linear, and how much of what lies behind it it
 *  hides face on: all nearly clear and alike, so no face reads as a box
 *  against the others. The corner walls and the top edges a hair
 *  stronger, so a bank shot's face shows. */
const glassTints: Record<FaceKind, readonly [number, number, number, number]> =
    {
        [FaceKind.Floor]: [0, 0, 0, 0],
        [FaceKind.Wall]: [0.1, 0.16, 0.26, 0.03],
        [FaceKind.Corner]: [0.16, 0.24, 0.36, 0.04],
        [FaceKind.TopEdge]: [0.14, 0.21, 0.32, 0.04],
        [FaceKind.Roof]: [0.09, 0.14, 0.24, 0.03],
    };

/** Convex polygons as one geometry, each fanned from its first corner,
 *  with each panel's glass tint and its place on the glass's chart where
 *  `asGlass`. A polygon's corners take its one normal, or each its own
 *  from `normals` on a curve. */
function joinPolygons(
    polygons: readonly {
        corners: readonly Point[];
        normal: Point;
        normals?: readonly Point[];
        tint?: readonly number[];
        chart?: readonly ChartPoint[];
    }[],
    asGlass = false,
) {
    const positions: number[] = [];
    const normals: number[] = [];
    const tints: number[] = [];
    const charts: number[] = [];
    for (const { corners, normal, normals: own, tint, chart } of polygons) {
        const first = corners[0];
        if (!first) continue;
        for (let i = 1; i + 1 < corners.length; i++)
            for (const at of [0, i, i + 1]) {
                const p = corners[at];
                if (!p) continue;
                positions.push(...p);
                normals.push(...(own?.[at] ?? normal));
                if (tint) tints.push(...tint);
                const place = chart?.[at];
                if (place) charts.push(...place);
            }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    if (asGlass) {
        geometry.setAttribute(
            "glassTint",
            new Float32BufferAttribute(tints, 4),
        );
        geometry.setAttribute(
            "glassChart",
            new Float32BufferAttribute(charts, 2),
        );
    }
    geometry.computeBoundingSphere();
    return geometry;
}

/** The normal pointing into the court, for a face seen from inside. */
function inward(face: CourtFace): Point {
    return [-face.normal[0], -face.normal[1], -face.normal[2]];
}

/** A face's corners wound to face into the court: the faces come wound
 *  outward. */
function turnInward(corners: readonly Point[]): Point[] {
    return [...corners].reverse();
}

/** Everything drawn for `numbers`, built once a rebuild: the curved
 *  court where the walls curve, the flat court's faces otherwise. */
function buildCourt(numbers: ArenaNumbers) {
    const curved = buildCurvedCourt(numbers);
    return curved ? buildCurved(numbers, curved) : buildFlat(numbers);
}

const keepCourt = keepBuilt<ReturnType<typeof buildCourt>>();

/** The court for `numbers`, built once however often the scene renders
 *  again from the start while it waits on its files. */
export function readCourt(numbers: ArenaNumbers) {
    return keepCourt(numbers, false, [], () => buildCourt(numbers));
}

/** The curved court: the sand ends where the curves start, each foot
 *  curve and anything under the boards' height is board in its half's
 *  colour, and the rest is glass. It has no frame: its edges are curves. */
function buildCurved(numbers: ArenaNumbers, curved: CurvedCourt) {
    const boardTop = readBoardTop(numbers);
    const chart = createGlassChart(numbers);
    const glass = joinPolygons(
        curved.pieces
            .filter((piece) => !piece.isFoot)
            .map((piece) => ({
                ...clipShaded(piece, [0, -1, 0], -boardTop),
                kind: piece.kind,
            }))
            .filter(({ corners }) => corners.length >= 3)
            .flatMap((piece) => chart.place(piece))
            .map(({ corners, normals, kind, at }) => ({
                corners,
                normals,
                normal: normals[0] ?? ([0, 1, 0] as Point),
                tint: glassTints[kind],
                chart: at,
            })),
        true,
    );
    const boards = Object.fromEntries(
        [Side.Orange, Side.Blue].map((side) => [
            side,
            joinPolygons(
                curved.pieces
                    .map((piece) =>
                        clipShaded(
                            piece.isFoot
                                ? piece
                                : clipShaded(piece, [0, 1, 0], boardTop),
                            [side === Side.Orange ? 1 : -1, 0, 0],
                            0,
                        ),
                    )
                    .filter(({ corners }) => corners.length >= 3)
                    .map(({ corners, normals }) => ({
                        corners,
                        normals,
                        normal: normals[0] ?? ([0, 1, 0] as Point),
                    })),
            ),
        ]),
    ) as Record<Side, BufferGeometry>;
    const floor = joinPolygons([
        { corners: turnInward(curved.floor), normal: [0, 1, 0] },
    ]);
    return {
        glass,
        boards,
        floor,
        boardHeight: boardTop,
    };
}

/** The flat court's faces and their boards. */
function buildFlat(numbers: ArenaNumbers) {
    const faces = buildCourtFaces(numbers);
    const floor = faces.find((face) => face.kind === FaceKind.Floor);
    const vertical = faces.filter(
        (face) => face.kind === FaceKind.Wall || face.kind === FaceKind.Corner,
    );
    const chart = createGlassChart(numbers);
    const glass = joinPolygons(
        faces
            .filter((face) => face.kind !== FaceKind.Floor)
            .map((face) => {
                const corners = turnInward(
                    vertical.includes(face)
                        ? cutFace(face, { above: boardHeight })
                        : face.corners,
                );
                const normal = inward(face);
                const { kind } = face;
                return {
                    corners,
                    normal,
                    tint: glassTints[kind],
                    chart: chart.read({ corners, normals: [normal], kind }),
                };
            }),
        true,
    );
    const boards = Object.fromEntries(
        [Side.Orange, Side.Blue].map((side) => [
            side,
            joinPolygons(
                vertical.map((face) => ({
                    corners: turnInward(
                        cutFace(face, { below: boardHeight, side }),
                    ),
                    normal: inward(face),
                })),
            ),
        ]),
    ) as Record<Side, BufferGeometry>;
    //  The floor on its collider's top, over the dunes' ground under it.
    const floorGeometry = joinPolygons(
        floor
            ? [
                  {
                      corners: turnInward(
                          floor.corners.map(([x, , z]) => [x, 0, z] as Point),
                      ),
                      normal: [0, 1, 0],
                  },
              ]
            : [],
    );
    return {
        glass,
        boards,
        floor: floorGeometry,
        boardHeight,
    };
}

/** Writes the court look's uniforms from the tuning record and the ball,
 *  each frame. */
function useCourtTuning(numbers: ArenaNumbers) {
    const surface = useMemo(() => buildArenaSurface(numbers), [numbers]);
    const world = useWorld();
    const [car] = useControlled(CarTrait);
    useFrame(() => {
        const tuning = readTuning(world);
        latticeStrength.value = tuning.courtLattice;
        crowdDensity.value = tuning.courtCrowd;
        sandTone.value = tuning.courtSandTone;
        endTint.value = tuning.courtEndTint;
        endTintTeam.value = tuning.courtEndTintTeam;
        cageFrame.value = tuning.courtCageFrame;
        ballRing.value =
            tuning.courtBallRing *
            readPointRingShare(readMatch(world), readGameSeconds(world));
        //  Where the ball is drawn, as its shadow is, so the ring and the
        //  lattice's reveal follow the flight the page shows.
        const ball = findBall(world);
        const at = ball
            ? (readDrawnFlight(world, ball)?.position ??
              ball.get(TransformTrait)?.position)
            : undefined;
        if (at) ballAt.value.copy(at);
        else ballAt.value.set(0, -1000, 0);
        ringRise.value = at ? measureRingRise(surface, at) : 0;
        ballRadius.value =
            ball?.get(BallTrait)?.radius || tuningDefaults.ballRadius;
        const own = car?.get(TransformTrait)?.position;
        if (own) carAt.value.copy(own);
        else carAt.value.set(0, -1000, 0);
    });
}

/** The photographed sand's maps, tiling: its brightness and its normal,
 *  both read as data. */

function useSandMaps() {
    const [shade, normal] = useImageTexture(sandMapPaths);
    return useMemo(() => {
        for (const map of [shade, normal]) {
            map.wrapS = RepeatWrapping;
            map.wrapT = RepeatWrapping;
            map.anisotropy = 8;
            map.colorSpace = NoColorSpace;
            map.needsUpdate = true;
        }
        return { shade, normal };
    }, [shade, normal]);
}

/** The floodlit court, drawn from the arena's record. */
export function CourtView() {
    const numbers = useAppliedArena();
    if (!numbers) return null;
    return <Court numbers={numbers} />;
}

function Court({ numbers }: { numbers: ArenaNumbers }) {
    useCourtTuning(numbers);
    const court = useMemo(() => readCourt(numbers), [numbers]);
    const sandMaps = useSandMaps();
    const curve = readCurveRadius(numbers);
    const detail = useQualitySettings((level) => level.groundDetail);
    const floor = useMemo(
        () =>
            createFloorMaterial(
                numbers,
                sandMaps,
                curve,
                { detail },
                lobbyView,
            ),
        [numbers, sandMaps, curve, detail],
    );
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const isFrameEnabled = tuning.courtCageFrame > 0;
    const glass = useMemo(
        () =>
            createGlassMaterial(court.boardHeight, numbers, {
                frame: isFrameEnabled,
                hole: readChaseHole(),
            }),
        [court.boardHeight, numbers, isFrameEnabled],
    );
    //  The base wall's rim runs along its top: a curve's where it rises
    //  higher than the flat court's base wall.
    const bandHeight = court.boardHeight;
    const boards = useMemo(
        () => ({
            [Side.Orange]: createBoardMaterial(
                courtColors.orange,
                bandHeight,
                curve,
                numbers,
            ),
            [Side.Blue]: createBoardMaterial(
                courtColors.blue,
                bandHeight,
                curve,
                numbers,
            ),
        }),
        [bandHeight, curve, numbers],
    );
    useEffect(
        () => () => {
            court.glass.dispose();
            court.floor.dispose();
            court.boards[Side.Orange].dispose();
            court.boards[Side.Blue].dispose();
        },
        [court],
    );
    useEffect(() => () => floor.material.dispose(), [floor]);
    //  Each material goes with its own inputs, so the frame slider
    //  replaces the glass alone.
    useEffect(() => () => glass.dispose(), [glass]);
    useEffect(
        () => () => {
            boards[Side.Orange].dispose();
            boards[Side.Blue].dispose();
        },
        [boards],
    );
    return (
        <group>
            {/* Only the flat sand takes the vertical contact patches.
                A live key shadow would give a second landing point. */}
            <mesh geometry={court.floor} material={floor.material} />
            {[Side.Orange, Side.Blue].map((side) => (
                <mesh
                    key={side}
                    geometry={court.boards[side]}
                    material={boards[side]}
                />
            ))}
            <BoardBacks numbers={numbers} />
            <CourtNet numbers={numbers} />
            <CourtGlass geometry={court.glass} material={glass} />
        </group>
    );
}

const backEye = new Vector3();

/** The boards' backs, drawn only while the camera, the player's or a
 *  capture's, stands outside the court. For the player's own shots, only
 *  while every subject the rig frames stands outside too, read where the
 *  rig placed it; for the chase, holed round its car and ball. */
function BoardBacks({ numbers }: { numbers: ArenaNumbers }) {
    const groupRef = useRef<Group>(null);
    const backs = useMemo(
        () =>
            [Side.Orange, Side.Blue].map((side) => ({
                side,
                geometry: buildBoardBacks(numbers, side),
                material: createBoardBackMaterial(
                    side === Side.Orange
                        ? courtColors.orange
                        : courtColors.blue,
                    numbers,
                ),
            })),
        [numbers],
    );
    //  The cap is the rail's colour whatever the half, so one mesh rings
    //  the court.
    const cap = useMemo(
        () => ({
            geometry: buildBoardCap(numbers),
            material: createBoardBackMaterial(courtColors.orange, numbers),
        }),
        [numbers],
    );
    const capRef = useRef<Mesh>(null);
    useEffect(
        () => () => {
            for (const back of [...backs, cap]) {
                back.geometry.dispose();
                back.material.dispose();
            }
        },
        [backs, cap],
    );
    const outside = useMemo(() => readOutsideCourt(numbers), [numbers]);
    const insideRail = useMemo(() => readInsideRail(numbers), [numbers]);
    const readLive = useThree((state) => state.get);
    //  The subjects the rig frames, the chase's ball beside its car, and
    //  the frame it last placed the camera in.
    const framedRef = useRef({
        subjects: [] as [number, number, number][],
        pool: [] as [number, number, number][],
        chase: null as ChaseSight | null,
        frame: -1,
    });
    const show = (camera: Camera) => {
        const shown = groupRef.current;
        if (!shown) return;
        camera.getWorldPosition(backEye);
        const framed = framedRef.current;
        const eye = [backEye.x, backEye.y, backEye.z] as const;
        const isOwnView = camera === readLive().camera;
        shown.visible = readBacksShown(outside, {
            eye,
            framed: framed.subjects,
            isOwnView,
            isChase: framed.chase !== null,
        });
        const capped = capRef.current;
        const capSight = readCapSight(insideRail, {
            eye,
            isBacksShown: shown.visible,
            isChase: isOwnView && framed.chase !== null,
        });
        if (capped) capped.visible = capSight.isShown;
        placeGlassHoles(readBackHoles({ eye, chase: framed.chase, isOwnView }));
        //  The cap shares the backs' holes: the chase's wherever either
        //  stands in front of the court, none from inside the rail.
        if (shown.visible || capSight.isShown)
            placeBackHoles(
                readBackHoles({
                    eye,
                    chase:
                        shown.visible || capSight.isHoled ? framed.chase : null,
                    isOwnView,
                }),
            );
    };
    useRigPlaced((camera, subjects, chase) => {
        const framed = framedRef.current;
        framed.subjects.length = 0;
        for (const { x, y, z } of subjects) {
            const point = framed.pool[framed.subjects.length] ?? [0, 0, 0];
            framed.pool[framed.subjects.length] = point;
            point[0] = x;
            point[1] = y;
            point[2] = z;
            framed.subjects.push(point);
        }
        const car = subjects[0];
        framed.chase =
            chase && car
                ? {
                      car: [car.x, car.y, car.z],
                      ball: chase.ball && [
                          chase.ball.x,
                          chase.ball.y,
                          chase.ball.z,
                      ],
                      ballRadius: chase.ballRadius,
                  }
                : null;
        framed.frame = readLive().clock.elapsedTime;
        show(camera);
    });
    //  A frame the rig placed nothing in keeps the camera where it stood.
    useFrame(({ camera, clock }) => {
        if (framedRef.current.frame !== clock.elapsedTime) show(camera);
    });
    useBeforeCapture((camera) => {
        const shown = groupRef.current;
        const was = shown?.visible ?? false;
        const wasCapped = capRef.current?.visible ?? false;
        show(camera);
        return () => {
            //  The live view's holes again, as its next frame would place.
            show(readLive().camera);
            if (shown) shown.visible = was;
            if (capRef.current) capRef.current.visible = wasCapped;
        };
    });
    return (
        <>
            <group ref={groupRef} visible={false}>
                {backs.map(({ side, geometry, material }) => (
                    <mesh key={side} geometry={geometry} material={material} />
                ))}
            </group>
            <mesh
                ref={capRef}
                geometry={cap.geometry}
                material={cap.material}
                visible={false}
            />
        </>
    );
}
