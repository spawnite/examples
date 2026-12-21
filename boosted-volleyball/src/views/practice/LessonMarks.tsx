import { useFrame } from "@react-three/fiber";
import { useWorld, useWorldRead, WarmCopies } from "@spawnite/engine";
import {
    measureLength,
    readFlight,
    readGameSeconds,
    readRoomSeconds,
    readTrait,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useRef } from "react";
import {
    AdditiveBlending,
    BoxGeometry,
    CanvasTexture,
    CircleGeometry,
    Color,
    CylinderGeometry,
    DoubleSide,
    FrontSide,
    Mesh,
    MeshBasicMaterial,
    RingGeometry,
    SRGBColorSpace,
    type Group,
} from "three";
import { findBall } from "../../ball/ball";
import { CarTrait, isJumpedOff, readLocalCar } from "../../car/car";
import { isStrikeOpen } from "../../car/air";
import { isCarStrikeCued } from "../../car/cars";
import { FlipMode } from "../../car/flipAssist";
import { useLessonProgress } from "../../hud/lessonProgress";
import { measureTurn, noTurn } from "../../practice/lessonChecklist";
import {
    LessonId,
    LessonTrait,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../practice/activity";
import {
    boostGate,
    driveRingRadius,
    driveRings,
} from "../../practice/lessonPose";
import { readTuning } from "../../tuning/tuning";
import { useControlSettings } from "../../settings/controlSettings";

//  The lesson's marks on the court, what the chase camera sees of each
//  step's task: the drive's rings on the sand with a tall light beacon
//  over the one to take, the boost's gate with its beacon, lit mint once
//  the car has boosted, a ring on the sand under a held ball, a ring round
//  the smash's ball that a second one closes on as the car climbs and that
//  lights green while a press would strike it, and a target
//  on the far sand where a flip or a smash should land. Each glows and
//  adds its light, as the flight course's rings do, so nothing hides the
//  car. The view also samples the player's car each frame for the
//  checklist, which ticks on the frame of the press.

/** Over the sand, so a mark never fights it. */
const sandLift = 0.04;
/** A mark's glow: the kit's gold, lifted for the night. */
const gold = new Color("#ffcf7a").multiplyScalar(2.2);
const mint = new Color("#5fe3a1").multiplyScalar(2.2);
const white = new Color("#ffffff").multiplyScalar(2.4);
/** The beacon's height and radius, metres: tall enough to stand over the
 *  car in the chase camera from across the half. */
const beaconHeight = 18;
const beaconRadius = 0.22;
/** The beacon fades out as the camera comes within these metres of it,
 *  so it guides from across the half and never washes the screen as the
 *  car drives through its ring or gate. */
const beaconFade = { gone: 5, full: 14 };
/** The beacon's brightness against the marks on the sand. */
const beaconStrength = 0.7;
/** Each ring's brightness: the one to take, the ones after, and a passed
 *  one as it fades over `fadeSeconds`. */
const ringStrength = { target: 1, later: 0.28 };
const fadeSeconds = 0.6;
/** The gate's posts: their height, and the bar across their tops. */
const gateHeight = 4;
const postWidth = 0.3;
/** The target on the far sand: its middle, metres past the net, and its
 *  radius. */
const targetFromNet = 9;
const targetRadius = 5;

/** The ring round the smash's ball: its inner and outer radius, metres, a
 *  little off the ball's own. */
const strikeRing = { inner: 1.45, outer: 1.7 };
/** The ring that closes on it as the car climbs, so the press is seen
 *  coming: how much wider it starts, and how far under the ball, metres, a
 *  car the lift raises comes within the strike, where it has closed. */
const closingRing = { width: 1.1, strikeRise: 2.3 };

/** What the marks need of the world, copied out so it compares by value:
 *  null outside a lesson. */
function readShownLesson(world: World) {
    const activity = readPracticeActivity(world);
    if (activity.activity !== PracticeActivity.Lesson) return null;
    const lesson = world.queryFirst(LessonTrait)?.get(LessonTrait);
    if (!lesson) return null;
    return {
        lessonId: lesson.lessonId,
        repEpoch: lesson.repEpoch,
        beat: lesson.beat,
        phase: lesson.phase,
        outcome: lesson.outcome,
        reason: lesson.reason,
    };
}

type ShownLesson = NonNullable<ReturnType<typeof readShownLesson>>;

/** The lesson's marks while a lesson runs. */
export function LessonMarks() {
    const shown = useWorldRead(readShownLesson);
    return (
        <>
            {/* A hidden copy, mounted from the loading screen on, holds the
                marks' programs built, so entering a lesson builds none. */}
            <WarmCopies characterFade={false}>
                <LessonScene shown={warmShown} isWarm />
            </WarmCopies>
            {shown ? <LessonScene shown={shown} /> : null}
        </>
    );
}

const warmShown: ShownLesson = {
    lessonId: LessonId.Drive,
    repEpoch: -1,
    beat: 0,
    phase: PracticePhase.Running,
    outcome: RepOutcome.None,
    reason: RepReason.None,
};

function makeGlow() {
    return new MeshBasicMaterial({
        color: gold.clone(),
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
    });
}

/** A beam's fade: full at its foot, nothing at its top, drawn once. */
function makeBeamFade() {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (context) {
        const fade = context.createLinearGradient(0, 0, 0, canvas.height);
        fade.addColorStop(0, "rgba(255, 255, 255, 0)");
        fade.addColorStop(0.6, "rgba(255, 255, 255, 0.35)");
        fade.addColorStop(1, "rgba(255, 255, 255, 0.9)");
        context.fillStyle = fade;
        context.fillRect(0, 0, canvas.width, canvas.height);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

/** A flat ring on the sand, `inner` to `outer` metres. */
function makeSandRing(inner: number, outer: number) {
    return new RingGeometry(inner, outer, 64).rotateX(-Math.PI / 2);
}

interface SceneProps {
    shown: ShownLesson;
    /** The hidden copy that builds the programs, which samples no car. */
    isWarm?: boolean;
}

function LessonScene({ shown, isWarm = false }: SceneProps) {
    const world = useWorld();
    const assets = useMemo(() => {
        const beamFade = makeBeamFade();
        const beamMaterial = makeGlow();
        beamMaterial.alphaMap = beamFade;
        //  Seen from outside alone: a camera inside the column sees none.
        beamMaterial.side = FrontSide;
        return {
            ring: makeSandRing(driveRingRadius - 0.35, driveRingRadius),
            ringFill: new CircleGeometry(driveRingRadius - 0.35, 48).rotateX(
                -Math.PI / 2,
            ),
            beam: new CylinderGeometry(
                beaconRadius,
                beaconRadius,
                beaconHeight,
                16,
                1,
                true,
            ).translate(0, beaconHeight / 2, 0),
            post: new BoxGeometry(postWidth, gateHeight, postWidth).translate(
                0,
                gateHeight / 2,
                0,
            ),
            bar: new BoxGeometry(postWidth, postWidth, boostGate.width),
            heldRing: makeSandRing(1.7, 2),
            strikeRing: new RingGeometry(
                strikeRing.inner,
                strikeRing.outer,
                48,
            ),
            target: makeSandRing(targetRadius - 0.4, targetRadius),
            targetFill: new CircleGeometry(targetRadius - 0.4, 64).rotateX(
                -Math.PI / 2,
            ),
            beamFade,
            beamMaterial,
            ringMaterials: driveRings.map(makeGlow),
            fillMaterial: makeGlow(),
            gateMaterial: makeGlow(),
            heldMaterial: makeGlow(),
            strikeMaterial: makeGlow(),
            closingMaterial: makeGlow(),
            targetMaterial: makeGlow(),
            targetFillMaterial: makeGlow(),
        };
    }, []);
    useEffect(
        () => () => {
            for (const value of Object.values(assets)) {
                if (Array.isArray(value))
                    for (const each of value) each.dispose();
                else value.dispose();
            }
        },
        [assets],
    );
    const ringsRef = useRef<(Mesh | null)[]>([]);
    const fillRef = useRef<Mesh>(null);
    const beamRef = useRef<Mesh>(null);
    const gateRef = useRef<Group>(null);
    const heldRef = useRef<Mesh>(null);
    const strikeRef = useRef<Mesh>(null);
    const closingRef = useRef<Mesh>(null);
    const targetRef = useRef<Group>(null);
    //  When each change was seen on the frame clock: the rings passed and
    //  the gate's last pass.
    const marksRef = useRef({
        repEpoch: shown.repEpoch,
        beat: shown.beat,
        passedAt: [] as number[],
        isBoosted: false,
        turn: noTurn,
    });
    const sample = useLessonProgress((state) => state.sample);
    useFrame((state, delta) => {
        const now = state.clock.elapsedTime;
        const marks = marksRef.current;
        if (marks.repEpoch !== shown.repEpoch) {
            marks.repEpoch = shown.repEpoch;
            marks.beat = shown.beat;
            //  A retry keeps the rings taken, which stay out.
            marks.passedAt = driveRings
                .slice(0, shown.beat)
                .map(() => -Infinity);
            marks.isBoosted = false;
        }
        for (; marks.beat < shown.beat; marks.beat++)
            marks.passedAt[marks.beat] = now;
        const isDrive = shown.lessonId === LessonId.Drive;
        const isRunning = shown.phase === PracticePhase.Running;
        //  The rings: the one to take lit with its beacon, the rest dim, a
        //  passed one flashing out.
        driveRings.forEach((ring, index) => {
            const mesh = ringsRef.current[index];
            if (!mesh) return;
            const passedAt = marks.passedAt[index];
            const fade =
                passedAt === undefined
                    ? index === shown.beat
                        ? ringStrength.target
                        : ringStrength.later
                    : Math.max(0, 1 - (now - passedAt) / fadeSeconds) * 1.6;
            mesh.visible = isDrive && fade > 0;
            mesh.position.set(ring.x, sandLift, ring.z);
            assets.ringMaterials[index]?.color
                .copy(passedAt === undefined ? gold : white)
                .multiplyScalar(fade);
        });
        const target = isDrive && isRunning ? driveRings[shown.beat] : null;
        const fill = fillRef.current;
        if (fill) {
            fill.visible = target !== null;
            if (target) fill.position.set(target.x, sandLift, target.z);
            assets.fillMaterial.color
                .copy(gold)
                .multiplyScalar(0.12 + 0.06 * Math.sin(now * 4));
        }
        //  The gate: gold, then mint once the car has boosted, when a pass
        //  clears it.
        const isBoost = shown.lessonId === LessonId.Boost;
        const car = isWarm ? undefined : readLocalCar(world);
        const carState = car ? readTrait(car, CarTrait) : undefined;
        const speed = carState
            ? measureLength(carState.velocity.x, carState.velocity.z)
            : 0;
        marks.isBoosted ||= isRunning && !!carState?.isBoosting;
        const isLit = marks.isBoosted;
        const gate = gateRef.current;
        if (gate) {
            gate.visible = isBoost;
            gate.position.set(boostGate.x, 0, boostGate.z);
            assets.gateMaterial.color.copy(isLit ? mint : gold);
        }
        const beam = beamRef.current;
        if (beam) {
            const at = isBoost ? { x: boostGate.x, z: boostGate.z } : target;
            beam.visible = at !== null && isRunning;
            if (at) beam.position.set(at.x, 0, at.z);
            const near = at
                ? measureLength(
                      state.camera.position.x - at.x,
                      state.camera.position.z - at.z,
                  )
                : 0;
            const closeness = Math.min(
                1,
                Math.max(
                    0,
                    (near - beaconFade.gone) /
                        (beaconFade.full - beaconFade.gone),
                ),
            );
            assets.beamMaterial.color
                .copy(isBoost && isLit ? mint : gold)
                .multiplyScalar(beaconStrength * closeness);
        }
        //  The ring under a held ball, and the target across the net.
        const ball = findBall(world);
        const flight = ball
            ? readFlight(world, ball, { atSeconds: readRoomSeconds(world) })
            : null;
        const ballAt = ball ? readTrait(ball, TransformTrait)?.position : null;
        const isHeldStep =
            shown.lessonId === LessonId.Set ||
            (shown.lessonId === LessonId.Flip && shown.beat > 0) ||
            shown.lessonId === LessonId.Lift ||
            shown.lessonId === LessonId.Smash;
        const held = heldRef.current;
        if (held) {
            held.visible =
                isHeldStep && isRunning && !!flight?.isHeld && !!ballAt;
            if (ballAt) held.position.set(ballAt.x, sandLift, ballAt.z);
            assets.heldMaterial.color
                .copy(gold)
                .multiplyScalar(0.7 + 0.3 * Math.sin(now * 3));
        }
        const strike = strikeRef.current;
        if (strike) {
            strike.visible =
                shown.lessonId === LessonId.Smash &&
                isRunning &&
                !!flight?.isHeld &&
                !!ballAt;
            if (ballAt) strike.position.copy(ballAt);
            strike.quaternion.copy(state.camera.quaternion);
            //  The cue is true of the Assisted press alone.
            const isCued =
                strike.visible &&
                useControlSettings.getState().flipMode === FlipMode.Assisted;
            const isReady =
                isCued &&
                !!car &&
                isCarStrikeCued(world, car, readGameSeconds(world));
            const closing = closingRef.current;
            if (closing) {
                const left =
                    carState && ballAt
                        ? ballAt.y - carState.centre.y - closingRing.strikeRise
                        : 0;
                //  It closes only on a ring that can still turn green.
                closing.visible =
                    isCued &&
                    !!carState &&
                    isStrikeOpen(carState, readTuning(world)) &&
                    left > 0;
                closing.position.copy(strike.position);
                closing.quaternion.copy(strike.quaternion);
                const share = ballAt
                    ? Math.min(1, left / (ballAt.y - closingRing.strikeRise))
                    : 0;
                closing.scale.setScalar(1 + closingRing.width * share);
                assets.closingMaterial.color
                    .copy(white)
                    .multiplyScalar(0.35 + 0.65 * (1 - share));
            }
            strike.scale.setScalar(isReady ? 1.15 : 1);
            assets.strikeMaterial.color
                .copy(isReady ? mint : gold)
                .multiplyScalar(isReady ? 1.6 : 0.35);
        }
        const targetGroup = targetRef.current;
        if (targetGroup) {
            targetGroup.visible =
                (shown.lessonId === LessonId.Flip && shown.beat > 0) ||
                shown.lessonId === LessonId.Smash;
            targetGroup.position.set(targetFromNet, sandLift, 0);
            const isScored =
                shown.phase === PracticePhase.Result &&
                shown.outcome === RepOutcome.Clear &&
                //  A flip that met the ball short of the net clears the
                //  step, and lights no target across it.
                shown.reason === RepReason.Crossed;
            assets.targetMaterial.color
                .copy(isScored ? mint : gold)
                .multiplyScalar(isScored ? 1 : 0.55);
            assets.targetFillMaterial.color
                .copy(isScored ? mint : gold)
                .multiplyScalar(isScored ? 0.3 : 0.08);
        }
        if (isWarm || !carState) return;
        //  The checklist's sample of the player's own car.
        marks.turn = measureTurn(marks.turn, carState.velocity, delta);
        sample({
            seconds: delta,
            isGrounded: carState.isGrounded,
            speed,
            headingRate: marks.turn.rate,
            isBoosting: carState.isBoosting,
            isLifting: carState.isLifting,
            flipsSpent: carState.flipsSpent,
            isJumped: isJumpedOff(carState),
        });
    });
    return (
        <>
            {driveRings.map((ring, index) => (
                <mesh
                    key={`${ring.x}:${ring.z}`}
                    ref={(mesh) => {
                        ringsRef.current[index] = mesh;
                    }}
                    geometry={assets.ring}
                    material={assets.ringMaterials[index]}
                    renderOrder={2}
                />
            ))}
            <mesh
                ref={fillRef}
                geometry={assets.ringFill}
                material={assets.fillMaterial}
                renderOrder={2}
            />
            <mesh
                ref={beamRef}
                geometry={assets.beam}
                material={assets.beamMaterial}
                renderOrder={3}
            />
            <group ref={gateRef}>
                <mesh
                    geometry={assets.post}
                    material={assets.gateMaterial}
                    position={[0, 0, -boostGate.width / 2]}
                />
                <mesh
                    geometry={assets.post}
                    material={assets.gateMaterial}
                    position={[0, 0, boostGate.width / 2]}
                />
                <mesh
                    geometry={assets.bar}
                    material={assets.gateMaterial}
                    position={[0, gateHeight, 0]}
                />
            </group>
            <mesh
                ref={heldRef}
                geometry={assets.heldRing}
                material={assets.heldMaterial}
                renderOrder={2}
            />
            <mesh
                ref={closingRef}
                geometry={assets.strikeRing}
                material={assets.closingMaterial}
                renderOrder={3}
            />
            <mesh
                ref={strikeRef}
                geometry={assets.strikeRing}
                material={assets.strikeMaterial}
                renderOrder={3}
            />
            <group ref={targetRef}>
                <mesh
                    geometry={assets.target}
                    material={assets.targetMaterial}
                    renderOrder={2}
                />
                <mesh
                    geometry={assets.targetFill}
                    material={assets.targetFillMaterial}
                    renderOrder={2}
                />
            </group>
        </>
    );
}
