import { useFrame } from "@react-three/fiber";
import {
    findViewTargetEntity,
    readDrawnPose,
    useActiveQualityLevel,
    useIsWarmCopy,
    useRoom,
    useWorld,
    useWorldRead,
    WarmCopies,
    type DrawnPose,
} from "@spawnite/engine";
import { cosine, measureLength, sine, type World } from "@spawnite/engine/core";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
    AdditiveBlending,
    CanvasTexture,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    InstancedMesh,
    MathUtils,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    PerspectiveCamera,
    Quaternion,
    RepeatWrapping,
    RingGeometry,
    Shape,
    ShapeGeometry,
    SRGBColorSpace,
    TorusGeometry,
    Vector3,
    BoxGeometry,
    CylinderGeometry,
    PlaneGeometry,
    type Camera,
    type Group,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
    normalWorld,
    positionWorld,
    smoothstep,
    texture,
    uv,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    CourseId,
    FlightCourseTrait,
    PracticePhase,
    PracticeActivity,
    readPracticeActivity,
    type CoursePad,
} from "../../practice/activity";
import {
    courseLayouts,
    findCourse,
    mostCourseRings,
    readRingRadius,
    ringTubeShare,
    type CourseLayout,
} from "../../practice/courses";
import { measureCourseFloor } from "../../practice/courseGround";
import { seaLevel } from "../../arena/coast";
import {
    deckPostSpacing,
    readDeckPosts,
    readDeckSkirt,
    readDrawnDecks,
    readNextDeck,
    readPadCues,
} from "./courseDecks";
import {
    isBeaconShown,
    isOutlineShown,
    createRingGuide,
    readMarkStrength,
    readRingStrength,
    ringStrength,
} from "./courseRings";
import {
    makeBeaconColumn,
    makeBeaconMaterial,
    makeDeckTrim,
    makePointerBodies,
    makePointerMaterial,
    makePointerRimMaterial,
} from "./coursePointerLook";
import { isLowQuality } from "../effects/effectLook";
import { readDrawnBody } from "../car/carBodyDev";
import {
    pointerDepth,
    pointerLean,
    pointerRoll,
    pointerSize,
    readCarInFrame,
    readBeaconStrength,
    readPointerPlace,
    readPointerTurn,
    isGoalBehindCar,
    type FrameBox,
    type PointerTurn,
} from "./coursePointer";
import { readFoldedHeading } from "../camera/chaseHeading";
import { useRigPlaced } from "../camera/rigPlaced";
import { matchLight } from "../light/matchLight";
import {
    beachHaze,
    gradedGround,
    hazed,
    muted,
    readLight,
} from "../light/seasideLight";
import { useAppliedArena } from "../court/useAppliedArena";

//  The flight course outdoors: the running circuit's decks, as solid as
//  its ground holds them, each drawn once, its rings, a mark on the sand or the sea under
//  each that tells its height, the two pads on their decks, the end one
//  checked as a finish and banded in checks round its sides so it reads
//  from the start, and an arrow through every ring lying flat. Every piece
//  but the platforms glows and adds its light, so a ring in front of the
//  car never hides it.
//  Each kind is one draw: the platforms, the rings, the marks
//  and the chevrons are instanced, their materials made once.

/** Seconds a passed ring takes to fade out. */
const fadeSeconds = 0.6;
/** The rings' glow, a lantern's warm white over the night's blue. */
const ringColor = new Color("#ffcf7a").multiplyScalar(2.2);
const markColor = new Color("#ffcf7a").multiplyScalar(0.7);
const padColor = new Color("#7fe6ff");
const endPadColor = new Color("#ffcf7a");
/** The ring to take's solid core inside its glow, so it reads solid at
 *  range where the rings after it glow faint: its tube a share of the
 *  glow's, and its colour. */
const coreShare = 0.6;
const coreColor = new Color("#ffcf7a");
/** The mark's radius on the sand or the sea under each ring, metres: its
 *  height cue, as a ball's shadow is. No post joins the two, since a
 *  line that thin reads as a seam in the frame at every distance. */
const markRadius = 0.55;
/** The outline's tube, a share of the ring's radius: a line round the
 *  hole, a third of the solid ring's. */
const outlineTube = ringTubeShare / 3;
/** The chevron through a ring, metres long. */
const chevronLength = 1.6;
/** The most rings a circuit holds: the grand lap's. */
const mostRings = mostCourseRings;
/** Over the sand, so a pad or a mark never fights it. */
const sandLift = 0.03;
/** The decks' timber: the top's boards lightest, the skirt's a little
 *  darker, so a side in shade still reads as boards and never as a slab,
 *  and the posts darker again. */
const boardColor = new Color("#c4a27a");
const skirtColor = new Color("#b08a60");
const postColor = new Color("#8a6a48");
/** The posts round a deck's skirt, their radius in metres, half proud of
 *  its sides. */
const postRadius = 0.3;
/** The most posts a circuit's decks stand: three of the largest, 16 m. */
const mostPosts = 3 * 4 * Math.ceil(16 / deckPostSpacing);
/** The foam round a post where it meets the water, metres across. */
const foamRadius = 1.25;

/** Keep the boards' warm grain under the same haze as the pier. */
function makeTimberMaterial(
    numbers: ArenaNumbers,
    name: string,
    color: Color,
    boards?: CanvasTexture,
) {
    const material = new MeshBasicNodeMaterial({ fog: false });
    const tint = vec3(color.r, color.g, color.b);
    const base = boards ? texture(boards, uv()).rgb.mul(tint) : tint;
    // Wet timber darkens at the waterline. Leave the landings and their
    // marks alone so a distant platform still shows its full width.
    const wet = boards
        ? base
        : base.mul(
              smoothstep(seaLevel, seaLevel + 1.25, positionWorld.y)
                  .mul(0.6)
                  .add(0.4),
          );
    const wood = wet.mul(readLight(normalWorld, positionWorld, numbers));
    material.colorNode = matchLight.sunlit
        ? beachHaze(wood, positionWorld)
        : gradedGround(hazed(muted(wood), positionWorld));
    material.name = name;
    return material;
}

/** A deck's boards, one metre wide each across a 16 m tile, with dark
 *  seams, staggered butt joints and a light grain, in grey so the
 *  material's tint sets their colour. */
function makeBoards() {
    const size = 512;
    const boards = 16;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) {
        const width = size / boards;
        for (let board = 0; board < boards; board++) {
            //  Each board a shade of its own, from a fixed walk.
            const shade = 0.82 + 0.18 * (((board * 37) % 11) / 10);
            const grey = Math.round(255 * shade);
            context.fillStyle = `rgb(${grey}, ${grey}, ${grey})`;
            context.fillRect(board * width, 0, width, size);
            context.fillStyle = "rgba(0, 0, 0, 0.08)";
            for (let line = 0; line < 3; line++)
                context.fillRect(
                    board * width + width * (0.25 + 0.22 * line),
                    0,
                    1,
                    size,
                );
            //  A butt joint where two boards meet along the deck.
            const joint = ((board * 5) % 4) * (size / 4) + size / 8;
            context.fillStyle = "rgba(0, 0, 0, 0.45)";
            context.fillRect(board * width, joint, width, 2);
        }
        context.fillStyle = "rgba(0, 0, 0, 0.55)";
        for (let board = 0; board <= boards; board++)
            context.fillRect(board * width - 1.5, 0, 3, size);
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return map;
}
/** A circuit stands at most three of the course's platforms: its two and
 *  the next circuit's end deck. */
const circuitDecks = 3;

/** What the course view needs of the world, copied out so it compares by
 *  value: null outside a circuit. */
function readShownCourse(world: World) {
    if (readPracticeActivity(world).activity !== PracticeActivity.FlightCourse)
        return null;
    const course = world.queryFirst(FlightCourseTrait)?.get(FlightCourseTrait);
    if (!course) return null;
    return {
        courseId: course.courseId,
        gateIndex: course.gateIndex,
        repEpoch: course.repEpoch,
        isWaiting: course.startTick === null,
        isResult: course.phase === PracticePhase.Result,
    };
}

/** The course on the court, while a circuit runs. */
export function CourseView() {
    const shown = useWorldRead(readShownCourse);
    const numbers = useAppliedArena();
    const layout = shown ? findCourse(shown.courseId) : null;
    if (!numbers) return null;
    return (
        <>
            {/* A hidden copy of the first circuit, mounted from the loading
                screen on, holds the course's programs built, so entering a
                circuit builds none. */}
            <WarmCopies characterFade={false}>
                <CourseScene
                    layout={courseLayouts[CourseId.BayFirstFlight]}
                    gateIndex={0}
                    repEpoch={-1}
                    isWaiting
                    isResult={false}
                    numbers={numbers}
                />
            </WarmCopies>
            {shown && layout ? (
                <CourseScene
                    layout={layout}
                    gateIndex={shown.gateIndex}
                    repEpoch={shown.repEpoch}
                    isWaiting={shown.isWaiting}
                    isResult={shown.isResult}
                    numbers={numbers}
                />
            ) : null}
        </>
    );
}

interface CourseSceneProps {
    layout: CourseLayout;
    gateIndex: number;
    repEpoch: number;
    /** The clock waits for the first input. */
    isWaiting: boolean;
    /** The circuit is cleared and its result shows. */
    isResult: boolean;
    /** The arena the venue's light is read against. */
    numbers: ArenaNumbers;
}

/** The landing deck's beacon, how tall and wide it stands, metres: it
 *  clears the pier's roofs and the court's lamps from far off. */
const beaconHeight = 70;
const beaconRadius = 3;

//  Scratch, written in place.
const placer = new Object3D();
const matrix = new Matrix4();
const tint = new Color();
const axis = new Vector3();
const forward = new Vector3(0, 0, 1);
const place = new Vector3();
const carNose = new Vector3();
const goalAt = new Vector3();
const carPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const carInFrame: FrameBox = { left: 0, right: 0, bottom: 0, top: 0 };

/** Writes into `carInFrame` where the player's car stands in `camera`'s
 *  frame as the page draws it, or null with no car in view. */
function readViewedCarInFrame(world: World, camera: Camera) {
    const car = findViewTargetEntity(world);
    if (!car || !readDrawnPose(world, car, carPose)) return null;
    return readCarInFrame(
        {
            body: readDrawnBody(world, car),
            centre: carPose.position,
            attitude: carPose.rotation,
            camera,
        },
        carInFrame,
    );
}

/** A chevron 1 long along +x in the xy plane, its tip at the origin. */
function makeChevron(width: number) {
    const shape = new Shape();
    shape.moveTo(0, 0);
    shape.lineTo(-0.7, 0.55);
    shape.lineTo(-0.7 - width, 0.55);
    shape.lineTo(-width * 1.2, 0);
    shape.lineTo(-0.7 - width, -0.55);
    shape.lineTo(-0.7, -0.55);
    shape.closePath();
    return new ShapeGeometry(shape);
}

/** Two chevrons crossed along +z, tips forward, so one reads from any side. */
function makeCrossedChevron() {
    const flat = makeChevron(0.35);
    //  Along +z, its tip at +1.
    flat.rotateY(-Math.PI / 2);
    flat.translate(0, 0, 1);
    const upright = flat.clone().rotateZ(Math.PI / 2);
    const merged = mergeGeometries([flat, upright]);
    flat.dispose();
    upright.dispose();
    return merged;
}

/** A pad's outline: a frame of `inset` metres inside its edge, with three
 *  chevrons along `yaw` on a start pad, and an end pad checked as a
 *  finish, as the clock's last segment is. Drawn on a canvas once. */
function makePadSheet(
    size: readonly [number, number],
    facing: readonly [number, number] | null,
) {
    const perMetre = 32;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(size[0] * perMetre);
    canvas.height = Math.round(size[1] * perMetre);
    const context = canvas.getContext("2d");
    if (context) {
        const line = 0.18 * perMetre;
        context.strokeStyle = "#ffffff";
        context.lineWidth = line;
        context.strokeRect(
            line,
            line,
            canvas.width - 2 * line,
            canvas.height - 2 * line,
        );
        context.fillStyle = "rgba(255, 255, 255, 0.12)";
        context.fillRect(0, 0, canvas.width, canvas.height);
        if (!facing) {
            const check = 1.25 * perMetre;
            context.fillStyle = "rgba(255, 255, 255, 0.5)";
            for (let y = 0; y * check < canvas.height; y++)
                for (let x = y % 2; x * check < canvas.width; x += 2)
                    context.fillRect(x * check, y * check, check, check);
        }
        //  The canvas lies with its x along the world's x and its y along
        //  the world's z, so a chevron points the way the car starts.
        if (facing) {
            const [x, y] = facing;
            context.setTransform(
                x,
                y,
                -y,
                x,
                canvas.width / 2,
                canvas.height / 2,
            );
            context.lineWidth = line * 0.9;
            const step = perMetre * 0.9;
            for (let index = -1; index <= 1; index++) {
                const along = index * step;
                context.beginPath();
                context.moveTo(along - step * 0.35, -step * 0.55);
                context.lineTo(along + step * 0.25, 0);
                context.lineTo(along - step * 0.35, step * 0.55);
                context.stroke();
            }
        }
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

/** Light added over the scene, both faces drawn in one pass: added light
 *  with no depth written sums the same in any order, where a transparent
 *  two-sided material otherwise draws its back faces and its front faces
 *  as two passes. */
function makeGlow(color: Color, vertexColors = false) {
    return new MeshBasicMaterial({
        color,
        vertexColors,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
        forceSinglePass: true,
    });
}

/** Shades a torus as a lit tube, once: brightest where its surface faces
 *  along the ring's axis, the way a car flies at it, and dim at its inner
 *  and outer edges, so the rim reads round rather than as a flat band. */
function shadeTube(geometry: TorusGeometry) {
    const normals = geometry.getAttribute("normal");
    const shades = new Float32Array(normals.count * 3);
    for (let index = 0; index < normals.count; index++) {
        const facing = Math.abs(normals.getZ(index));
        const shade = 0.25 + 0.75 * facing * facing;
        shades.set([shade, shade, shade], index * 3);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(shades, 3));
    return geometry;
}

/** A passed ring's brightness as it fades, from when it was passed. */
function readFadeStrength(passedAt: number | undefined, now: number) {
    const age = passedAt === undefined ? fadeSeconds : now - passedAt;
    return ringStrength.target * MathUtils.clamp(1 - age / fadeSeconds, 0, 1);
}

function markColorsChanged(mesh: InstancedMesh) {
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function CourseScene({
    layout,
    gateIndex,
    repEpoch,
    isWaiting,
    isResult,
    numbers,
}: CourseSceneProps) {
    const isLow = isLowQuality(useActiveQualityLevel());
    const world = useWorld();
    const ringsRef = useRef<InstancedMesh>(null);
    const marksRef = useRef<InstancedMesh>(null);
    const chevronsRef = useRef<InstancedMesh>(null);
    const framesRef = useRef<InstancedMesh>(null);
    const boardsRef = useRef<InstancedMesh>(null);
    const postsRef = useRef<InstancedMesh>(null);
    const foamRef = useRef<InstancedMesh>(null);
    const arrowRef = useRef<Group>(null);
    const outlineRef = useRef<Mesh>(null);
    const coreRef = useRef<Mesh>(null);
    /** The chase camera's heading as its rig last placed the eye, null
     *  before it has, or since a Retry or another circuit. */
    const headingRef = useRef<Vector3 | null>(null);
    useRigPlaced((_, __, chase) => {
        if (chase)
            headingRef.current = (headingRef.current ?? new Vector3()).copy(
                chase.heading,
            );
    });
    useLayoutEffect(() => {
        headingRef.current = null;
    }, [layout, repEpoch]);
    const beaconRef = useRef<Mesh>(null);
    const bodyRef = useRef<Mesh>(null);
    const rimRef = useRef<Mesh>(null);
    const look = useMemo(
        () => ({
            bodies: makePointerBodies(),
            pointer: makePointerMaterial(),
            rim: makePointerRimMaterial(),
            beacon: makeBeaconMaterial(endPadColor.clone().multiplyScalar(0.8)),
        }),
        [],
    );
    useEffect(
        () => () => {
            for (const { body, rim } of look.bodies.values()) {
                body.dispose();
                rim.dispose();
            }
            look.pointer.material.dispose();
            look.rim.dispose();
            look.beacon.material.dispose();
        },
        [look],
    );
    const assets = useMemo(() => {
        const boardsMap = makeBoards();
        return {
            ring: shadeTube(
                new TorusGeometry(
                    1,
                    ringTubeShare,
                    isLow ? 8 : 14,
                    isLow ? 40 : 72,
                ),
            ),
            outline: new TorusGeometry(1, outlineTube, 3, isLow ? 40 : 72),
            outlineMaterial: makeGlow(
                ringColor.clone().multiplyScalar(ringStrength.after),
            ),
            mark: new RingGeometry(markRadius * 0.55, markRadius, 24).rotateX(
                -Math.PI / 2,
            ),
            chevron: makeCrossedChevron(),
            ringMaterial: makeGlow(new Color(1, 1, 1), true),
            core: shadeTube(
                new TorusGeometry(
                    1,
                    ringTubeShare * coreShare,
                    isLow ? 8 : 14,
                    isLow ? 40 : 72,
                ),
            ),
            coreMaterial: new MeshBasicMaterial({
                color: coreColor,
                vertexColors: true,
                toneMapped: false,
            }),
            markMaterial: makeGlow(markColor),
            chevronMaterial: makeGlow(new Color(1, 1, 1)),
            frame: new BoxGeometry(1, 1, 1).translate(0, -0.5, 0),
            frameMaterial: makeTimberMaterial(
                numbers,
                "Course deck skirt",
                skirtColor,
                boardsMap,
            ),
            boards: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
            boardsMap,
            boardsMaterial: makeTimberMaterial(
                numbers,
                "Course deck boards",
                boardColor,
                boardsMap,
            ),
            post: new CylinderGeometry(
                postRadius,
                postRadius * 1.1,
                1,
                isLow ? 6 : 10,
            ).translate(0, -0.5, 0),
            postMaterial: makeTimberMaterial(
                numbers,
                "Course deck posts",
                postColor,
            ),
            foam: new RingGeometry(
                postRadius * 1.05,
                foamRadius,
                isLow ? 12 : 20,
            ).rotateX(-Math.PI / 2),
            foamMaterial: makeGlow(new Color("#9fb7c8").multiplyScalar(0.32)),
            beacon: makeBeaconColumn(),
        };
    }, [isLow, numbers]);
    useEffect(
        () => () => {
            for (const value of Object.values(assets))
                if ("dispose" in value) value.dispose();
        },
        [assets],
    );
    //  Each ring's place and its mark, once a circuit.
    useLayoutEffect(() => {
        const rings = ringsRef.current;
        const marks = marksRef.current;
        const chevrons = chevronsRef.current;
        if (!rings || !marks || !chevrons) return;
        for (let index = 0; index < layout.gates.length; index++) {
            const gate = layout.gates[index];
            placer.position.fromArray(gate.center);
            axis.fromArray(gate.normal).normalize();
            placer.quaternion.setFromUnitVectors(forward, axis);
            placer.scale.setScalar(readRingRadius(gate.aperture));
            placer.updateMatrix();
            rings.setMatrixAt(index, placer.matrix);
            const foot =
                measureCourseFloor(gate.center[0], gate.center[2]) + sandLift;
            matrix.makeTranslation(gate.center[0], foot, gate.center[2]);
            marks.setMatrixAt(index, matrix);
        }
        //  Every instance's colour set before the first draw, so the hidden
        //  copy compiles the program with instance colours that play draws.
        for (let index = 0; index < mostRings; index++) {
            rings.setColorAt(index, ringColor);
            marks.setColorAt(index, ringColor);
            chevrons.setColorAt(index, ringColor);
        }
        rings.count = layout.gates.length;
        marks.count = layout.gates.length;
        rings.instanceMatrix.needsUpdate = true;
        marks.instanceMatrix.needsUpdate = true;
    }, [layout, assets]);
    //  The circuit's decks, each once: a planked top on a timber skirt
    //  down past the water, as solid as the deck is, posts round its sides
    //  and foam where each meets the water. The next circuit's end deck
    //  stands too, and no other circuit's deck is drawn or solid.
    useLayoutEffect(() => {
        const frames = framesRef.current;
        const tops = boardsRef.current;
        const posts = postsRef.current;
        const foam = foamRef.current;
        if (!frames || !tops || !posts || !foam) return;
        const decks = readDrawnDecks(layout);
        let postCount = 0;
        let foamed = 0;
        for (const [index, pad] of decks.entries()) {
            const { center, size } = pad;
            const skirt = readDeckSkirt(pad);
            matrix.makeScale(size[0], skirt.top - skirt.bottom, size[1]);
            matrix.setPosition(center[0], skirt.top, center[2]);
            frames.setMatrixAt(index, matrix);
            matrix.makeScale(size[0], 1, size[1]);
            matrix.setPosition(center[0], center[1] + 0.005, center[2]);
            tops.setMatrixAt(index, matrix);
            for (const [x, z] of readDeckPosts(pad)) {
                //  Just under the boards, so no post stands on the landing.
                const top = skirt.top - 0.02;
                matrix.makeScale(1, top - skirt.bottom, 1);
                matrix.setPosition(x, top, z);
                posts.setMatrixAt(postCount++, matrix);
                if (measureCourseFloor(x, z) <= seaLevel) {
                    matrix.makeTranslation(x, seaLevel + 0.04, z);
                    foam.setMatrixAt(foamed++, matrix);
                }
            }
        }
        frames.count = decks.length;
        frames.instanceMatrix.needsUpdate = true;
        tops.count = decks.length;
        tops.instanceMatrix.needsUpdate = true;
        posts.count = postCount;
        posts.instanceMatrix.needsUpdate = true;
        foam.count = foamed;
        foam.instanceMatrix.needsUpdate = true;
    }, [layout, assets]);

    //  When each ring was passed, by the page's clock, for its fade.
    const passedAtRef = useRef<number[]>([]);
    const shownEpochRef = useRef(repEpoch);
    const shownGateRef = useRef(gateIndex);
    const guide = useMemo(() => createRingGuide(), []);
    useEffect(() => {
        if (shownEpochRef.current !== repEpoch) {
            passedAtRef.current = [];
            shownEpochRef.current = repEpoch;
        } else if (gateIndex > shownGateRef.current) {
            const now = performance.now() / 1000;
            for (let index = shownGateRef.current; index < gateIndex; index++)
                passedAtRef.current[index] = now;
        }
        shownGateRef.current = gateIndex;
    }, [gateIndex, repEpoch]);

    const cues = readPadCues(layout, gateIndex, isWaiting);
    const nextDeck = readNextDeck(layout);
    const isWarmCopy = useIsWarmCopy();
    useFrame(({ camera }) => {
        if (isWarmCopy) return;
        const rings = ringsRef.current;
        const marks = marksRef.current;
        const chevrons = chevronsRef.current;
        if (!rings || !marks || !chevrons) return;
        const now = performance.now() / 1000;
        const turn =
            camera instanceof PerspectiveCamera
                ? readPointerTurn(layout, gateIndex, isResult, camera)
                : null;
        const isBehind = readIsGoalBehind(turn?.isTurnRound ?? false);
        const link = useRoom.getState();
        const { isTurnBack: isGoalBehind, isPointerHidden } = guide({
            gateIndex,
            repEpoch,
            isBehind,
            nowSeconds: now,
            roundTripMilliseconds: link.roundTripMilliseconds,
            jitterMilliseconds: link.jitterMilliseconds,
        });
        let chevronCount = 0;
        for (let index = 0; index < layout.gates.length; index++) {
            const gate = layout.gates[index];
            const strength =
                index >= gateIndex
                    ? readRingStrength(index, gateIndex, isGoalBehind)
                    : readFadeStrength(passedAtRef.current[index], now);
            rings.setColorAt(
                index,
                tint.copy(ringColor).multiplyScalar(strength),
            );
            const isAhead = index >= gateIndex;
            marks.setColorAt(
                index,
                tint.setScalar(
                    readMarkStrength(index, gateIndex, isGoalBehind),
                ),
            );
            //  An arrow through the ring to take and the next where it lies
            //  flat, whose way through the hole does not show from its face.
            const isFlat = Math.abs(gate.normal[1]) > 0.9;
            const isChevron =
                index === gateIndex ||
                (index === gateIndex + 1 && !isGoalBehind);
            if (isFlat && isAhead && isChevron) {
                axis.fromArray(gate.normal).normalize();
                placer.position
                    .fromArray(gate.center)
                    .addScaledVector(axis, -chevronLength / 2);
                placer.quaternion.setFromUnitVectors(forward, axis);
                placer.scale.setScalar(chevronLength);
                placer.updateMatrix();
                chevrons.setMatrixAt(chevronCount, placer.matrix);
                chevrons.setColorAt(
                    chevronCount,
                    tint
                        .copy(ringColor)
                        .multiplyScalar(index === gateIndex ? 0.9 : 0.35),
                );
                chevronCount++;
            }
        }
        chevrons.count = chevronCount;
        chevrons.instanceMatrix.needsUpdate = true;
        markColorsChanged(rings);
        markColorsChanged(chevrons);
        markColorsChanged(marks);
        placeOutline(rings, isGoalBehind);
        placeCore(rings);
        placePointer(camera, isPointerHidden ? null : turn);
        const beacon = beaconRef.current;
        if (beacon) {
            const [x, , z] = layout.endPad.center;
            const strength = readBeaconStrength(
                measureLength(camera.position.x - x, camera.position.z - z),
            );
            look.beacon.strength.value = strength;
            beacon.visible = strength > 0;
        }
    });

    /** Whether the ring to take stands behind the car, from the car's
     *  drawn heading, or behind the camera as the pointer turns round. */
    function readIsGoalBehind(isPointerTurnRound: boolean) {
        const goal = layout.gates[gateIndex];
        const car = findViewTargetEntity(world);
        if (!goal || !car || !readDrawnPose(world, car, carPose))
            return isPointerTurnRound;
        //  The chase camera's own heading, so a ring reads as behind the
        //  car where the eye stands behind it, or the car's on a surface
        //  before the rig has placed the eye.
        const heading = headingRef.current
            ? carNose.copy(headingRef.current)
            : readFoldedHeading(carPose.rotation, carNose);
        return isGoalBehindCar({
            at: carPose.position,
            forward: heading,
            goal: goalAt.fromArray(goal.center),
            isPointerTurnRound,
        });
    }

    /** The thin outline on the ring after the next. */
    function placeOutline(rings: InstancedMesh, isGoalBehind: boolean) {
        const outline = outlineRef.current;
        if (!outline) return;
        outline.visible = isOutlineShown(
            gateIndex,
            layout.gates.length,
            isGoalBehind,
        );
        if (!outline.visible) return;
        rings.getMatrixAt(gateIndex + 2, matrix);
        matrix.decompose(outline.position, outline.quaternion, outline.scale);
    }

    /** The solid core of the ring to take. */
    function placeCore(rings: InstancedMesh) {
        const core = coreRef.current;
        if (!core) return;
        core.visible = gateIndex < layout.gates.length && !isResult;
        if (!core.visible) return;
        rings.getMatrixAt(gateIndex, matrix);
        matrix.decompose(core.position, core.quaternion, core.scale);
    }

    /** The pointer toward the ring to take, or the landing deck after the
     *  last, while that goal is out of the frame: a chevron facing the
     *  camera just over the car, turned the way to go, in the frame's
     *  middle, so it never meets the HUD at the edges, and moved off the
     *  car where the player's boom draws it larger. */
    function placePointer(camera: Camera, turn: PointerTurn | null) {
        const arrow = arrowRef.current;
        const body = bodyRef.current;
        const rim = rimRef.current;
        if (!arrow || !body || !rim) return;
        arrow.visible = false;
        if (!(camera instanceof PerspectiveCamera) || turn === null) return;
        const tanHalfHeight = 1 / camera.projectionMatrix.elements[5];
        const at = readPointerPlace(
            turn,
            camera.aspect,
            tanHalfHeight,
            readViewedCarInFrame(world, camera),
        );
        if (!at) return;
        const shapes = look.bodies.get(turn.outline);
        if (!shapes) return;
        body.geometry = shapes.body;
        rim.geometry = shapes.rim;
        look.pointer.landing.value = turn.isLanding ? 1 : 0;
        const half = pointerDepth * tanHalfHeight;
        place
            .set(at.x * half * camera.aspect, at.y * half, -pointerDepth)
            .applyMatrix4(camera.matrixWorld);
        arrow.position.copy(place);
        arrow.quaternion.copy(camera.quaternion);
        arrow.rotateZ(turn.angle);
        //  Leaned and rolled so its body shows: the arrow's tip into the
        //  frame toward a goal ahead, the turn round glyph back, in the
        //  order readDrawnPointerBox turns its bound.
        if (turn.isTurnRound) arrow.rotateX(-pointerLean);
        else arrow.rotateY(pointerLean).rotateX(pointerRoll);
        arrow.scale.setScalar(pointerSize * half);
        arrow.visible = true;
    }

    return (
        <group>
            <instancedMesh
                ref={framesRef}
                args={[assets.frame, assets.frameMaterial, circuitDecks]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={boardsRef}
                args={[assets.boards, assets.boardsMaterial, circuitDecks]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={postsRef}
                args={[assets.post, assets.postMaterial, mostPosts]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={foamRef}
                args={[assets.foam, assets.foamMaterial, mostPosts]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={ringsRef}
                args={[assets.ring, assets.ringMaterial, mostRings]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={marksRef}
                args={[assets.mark, assets.markMaterial, mostRings]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={chevronsRef}
                args={[assets.chevron, assets.chevronMaterial, mostRings]}
                frustumCulled={false}
            />
            <mesh
                ref={coreRef}
                geometry={assets.core}
                material={assets.coreMaterial}
                visible={false}
                frustumCulled={false}
            />
            <mesh
                ref={outlineRef}
                geometry={assets.outline}
                material={assets.outlineMaterial}
                visible={false}
                frustumCulled={false}
            />
            {cues.start ? (
                <CoursePadView
                    pad={layout.startPad}
                    yaw={layout.startPad.yaw}
                />
            ) : null}
            {cues.end ? (
                <>
                    <CoursePadView pad={layout.endPad} yaw={null} />
                    <FinishBand pad={layout.endPad} />
                    <DeckTrim pad={layout.endPad} />
                </>
            ) : null}
            {nextDeck ? (
                <DeckTrim pad={nextDeck} color={nextDeckColor} />
            ) : null}
            {isBeaconShown(layout, gateIndex) && !isResult ? (
                <mesh
                    ref={beaconRef}
                    geometry={assets.beacon}
                    material={look.beacon.material}
                    position={layout.endPad.center}
                    scale={[beaconRadius, beaconHeight, beaconRadius]}
                    frustumCulled={false}
                />
            ) : null}
            <group ref={arrowRef} visible={false}>
                <mesh
                    ref={bodyRef}
                    material={look.pointer.material}
                    renderOrder={1001}
                    frustumCulled={false}
                />
                <mesh
                    ref={rimRef}
                    material={look.rim}
                    renderOrder={1000}
                    frustumCulled={false}
                />
            </group>
        </group>
    );
}

/** One pad on its deck: its frame, and chevrons along `yaw` on a start
 *  pad. */
/** The finish band's checks, metres, and its rows under the lit rim. */
const bandCheck = 0.7;
const bandRows = 2;
const bandRim = 0.22;
/** How far out from the deck's sides the band stands, metres. */
const bandOut = 0.03;

/** The finish band along a side `along` metres long: a tile of a lit rim
 *  over two rows of checks, two checks wide, repeated down the side. */
function makeFinishBand(along: number) {
    const perMetre = 32;
    const canvas = document.createElement("canvas");
    const check = bandCheck * perMetre;
    const rim = bandRim * perMetre;
    canvas.width = Math.round(2 * check);
    canvas.height = Math.round(rim + bandRows * check);
    const context = canvas.getContext("2d");
    if (context) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, rim);
        for (let row = 0; row < bandRows; row++)
            context.fillRect(
                (row % 2) * check,
                rim + row * check,
                check,
                check,
            );
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.repeat.set(along / (2 * bandCheck), 1);
    return texture;
}

/** The finish deck's band: its top edge lit and checks down each side,
 *  which the start sees where the deck's top is out of sight. */
function FinishBand({ pad }: { pad: CoursePad }) {
    const [width, depth] = pad.size;
    const bands = useMemo(
        () => ({ width: makeFinishBand(width), depth: makeFinishBand(depth) }),
        [width, depth],
    );
    useEffect(
        () => () => {
            bands.width.dispose();
            bands.depth.dispose();
        },
        [bands],
    );
    const height = bandRim + bandRows * bandCheck;
    const y = pad.center[1] - height / 2;
    const sides = [
        {
            along: width,
            band: bands.width,
            at: [0, depth / 2 + bandOut],
            turn: 0,
        },
        {
            along: width,
            band: bands.width,
            at: [0, -depth / 2 - bandOut],
            turn: Math.PI,
        },
        {
            along: depth,
            band: bands.depth,
            at: [width / 2 + bandOut, 0],
            turn: Math.PI / 2,
        },
        {
            along: depth,
            band: bands.depth,
            at: [-width / 2 - bandOut, 0],
            turn: -Math.PI / 2,
        },
    ] as const;
    return (
        <group position={[pad.center[0], y, pad.center[2]]}>
            {sides.map(({ along, band, at, turn }) => (
                <mesh
                    key={turn}
                    position={[at[0], 0, at[1]]}
                    rotation={[0, turn, 0]}
                >
                    <planeGeometry args={[along, height]} />
                    <meshBasicMaterial
                        map={band}
                        color={endPadColor}
                        transparent
                        blending={AdditiveBlending}
                        depthWrite={false}
                        toneMapped={false}
                    />
                </mesh>
            ))}
        </group>
    );
}

/** The landing deck's trim, brighter than its pad. */
const landingTrimColor = endPadColor.clone().multiplyScalar(1.4);
/** The next circuit's deck's trim: the start pad's colour, dimmer than a
 *  landing's, so it reads as a deck ahead and never as the one to take. */
const nextDeckColor = padColor.clone().multiplyScalar(0.6);

interface DeckTrimProps {
    pad: CoursePad;
    color?: Color;
}

/** A deck's lit edge and corner lamps, the landing deck's by default. */
function DeckTrim({ pad, color = landingTrimColor }: DeckTrimProps) {
    const geometry = useMemo(() => makeDeckTrim(pad), [pad]);
    const material = useMemo(() => makeGlow(color), [color]);
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
        },
        [geometry, material],
    );
    return (
        <mesh
            geometry={geometry}
            material={material}
            position={[pad.center[0], pad.center[1] + trimLift, pad.center[2]]}
        />
    );
}

/** How far the trim's middle stands over the deck's top, metres. */
const trimLift = 0.02;

function CoursePadView({ pad, yaw }: { pad: CoursePad; yaw: number | null }) {
    const sheet = useMemo(
        () =>
            makePadSheet(
                pad.size,
                yaw === null ? null : [-sine(yaw), -cosine(yaw)],
            ),
        [pad.size, yaw],
    );
    useEffect(() => () => sheet.dispose(), [sheet]);
    return (
        <mesh
            position={[pad.center[0], pad.center[1] + sandLift, pad.center[2]]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={2}
        >
            <planeGeometry args={[pad.size[0], pad.size[1]]} />
            <meshBasicMaterial
                map={sheet}
                color={yaw === null ? endPadColor : padColor}
                transparent
                blending={AdditiveBlending}
                depthWrite={false}
                toneMapped={false}
                polygonOffset
                polygonOffsetFactor={-2}
            />
        </mesh>
    );
}
