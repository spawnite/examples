import { useFrame } from "@react-three/fiber";
import {
    WarmCopies,
    isMotionReduced,
    useControlled,
    useQuery,
    useActiveQualityLevel,
    useQualitySettings,
    useSettings,
    useTrait,
    useWorld,
    useWorldRead,
    type EntityViewProps,
} from "@spawnite/engine";
import {
    readGameSeconds,
    readTeleportCount,
    type World,
} from "@spawnite/engine/core";
import {
    Suspense,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    type Group,
    Box3,
    Matrix4,
    Quaternion,
    Vector3,
    type Mesh,
    type Object3D,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { CarTrait, carSize, readLocalCar, type CarState } from "../../car/car";
import { sprungSpawnHeight } from "../../car/rideHeight";
import {
    paintColors,
    readCarBodyKey,
    readCarNumber,
    readCarPaint,
} from "../../car/carLook";
import { readCarCourt } from "../../car/court";
import { readRestTravel, readWheelTravel } from "../../car/sprung";
import {
    readColorSide,
    Side,
    SideTrait,
    TeamColorTrait,
} from "../../rules/sides";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { TuningTrait } from "../../tuning/tuning";
import { ParkedHeadlamp } from "./ParkedHeadlamp";
import {
    CarBody,
    carBody,
    readBaseBody,
    readCarSeat,
    readKeyBody,
} from "./carBodies";
import { readBoostDev, useCarBodyDev } from "./carBodyDev";
import {
    createCarMotion,
    readCarEffectTuning,
    stepCarMotion,
} from "./carMotion";
import {
    lightTailLamps,
    lightThroats,
    placeParkedWheels,
    turnWheels,
} from "./carParts";
import {
    buildCarGround,
    carShadowGeometry,
    createCarShadowMaterial,
    growCarShadowForEye,
    placeCarShadow,
    readAirCue,
    readHubs,
    readWheelPlaces,
    readDrawnHeight,
} from "./carShadow";
import models from "../../models.json";
import { createCarFade, stepCarFade } from "./carNear";
import { createCarDither } from "./carDither";
import { readIsBallCam } from "../../settings/cameraSettings";
import { useRigPlaced } from "../camera/rigPlaced";
import { StageSand } from "../lobby/homeSand";
import { readVenueScreen, VenueScreen } from "../venue/venueScreens";
import { areCoilsMerged } from "./carMerge";
import { playMoves } from "../../sound/courtSounds";
import { readPageHullStrike } from "../../car/hullStrikes";
import { readCarRumble } from "../ball/hitLook";
import { playRumble } from "../ball/padRumble";
import { CarEngine } from "./CarEngine";
import { ShownBodyFile, useShownBody } from "./shownBody";
import { CarFlashes, type CarFlashesHandle } from "../carEffects/CarFlashes";
import { CarModel, type CarModelParts } from "./CarModel";
import {
    addStageSway,
    followPracticeCamera,
    readParkingHeight,
    readCourtPose,
    readStageMatrix,
} from "../lobby/lobbyStage";
import { CarSand, type CarSandHandle } from "../carEffects/CarSand";
import {
    standInWheelRadius,
    readStandInWheels,
    standInWheelWidth,
    wheelSteerRadians,
} from "./drawnCar";
import { easeDrawnSteer } from "./drawnTurn";
import { isLineUpAwaited } from "../effects/endLineUp";
import { readPoseHoldAge } from "../ball/hitAccents";
import { courtColors } from "../court/courtMaterials";
import { Plumes, setPlumes, type PlumeMeshes } from "../carEffects/Plumes";
import {
    CarSkin,
    findCarSkin,
    isSkinStartFireShown,
    readBackfire,
    readCarPlumeColor,
    readSkinPlumeCore,
    readSkinPlumeKind,
} from "../carEffects/carSkins";
import { sidePaint, stripeColor } from "./sidePaint";
import { isLowQuality } from "../effects/effectLook";
import { skinBloomedGlow, useSkinLayer } from "../carEffects/skinLayer";
import {
    readSkinFrame,
    readTrailWheels,
    useExhaustMounts,
} from "./carSkinFrame";
import { useSpeedTrails } from "../carEffects/speedTrails";

//  A car as its body, turned by its full attitude inside the heading
//  the body carries, so a roll draws its whole turn, its wheels spinning
//  with its speed and the front pair steering. A flame out of the tail while
//  it boosts and one under the floor while it lifts. A grey box with a dark
//  nose stands in while the model loads.

/** The most play one frame steps a skin's trails by, seconds, so a page
 *  that comes back to a running game does not age them in one jump. */
const maxPlaySeconds = 0.1;

/** How deep the nose's stripe is, metres. */
const noseDepth = 0.15;

//  Scratch, written in place each frame.
const drawnBody = new Quaternion();
const attitudeNow = new Quaternion();
const forward = new Vector3();
const standing = new Vector3();

/** How far each of the sprung car's wheels hangs below where the body
 *  holds it: its spring's length at the drawn pose less its length at rest,
 *  the stance the body was built on. The drawn place runs between two
 *  ticks, so a wheel stays on the court as the car lands. */
function readWheelDrops(
    world: World,
    car: { readonly centre: Vector3Like; readonly rotation: QuaternionLike },
) {
    const court = readCarCourt(world, car.centre.x);
    if (!court) return undefined;
    readWheelTravel(car, court, drops);
    const rest = readRestTravel();
    for (let index = 0; index < drops.length; index++)
        drops[index] = (drops[index] ?? 0) - (rest[index] ?? 0);
    return drops;
}
/** Scratch for the lift's jet, which leaves its mount along -y. */
const liftJet = { origin: new Vector3(), direction: new Vector3() };

/** Where the lift's jet leaves `mount` and which way, in the world. */
function readLiftJet(mount: Object3D) {
    mount.updateWorldMatrix(true, false);
    liftJet.origin.setFromMatrixPosition(mount.matrixWorld);
    liftJet.direction.set(0, -1, 0).transformDirection(mount.matrixWorld);
    return liftJet;
}

/** Scratch for a pose hold. */
const heldAt = new Vector3();
/** The sprung car's pose as drawn, for its wheels. */
const drawnCar = { centre: standing, rotation: attitudeNow };
/** The staged car's pose on the court, where its wheels trace. */
const courtCar = { centre: new Vector3(), rotation: new Quaternion() };

/** How bright a held throttle lights the booster's throat, as a share of
 *  the boost's. */
const throttleThroat = 0.22;
/** The front wheels' drawn steer, left positive: the physics' own, which a
 *  fast car turns a few degrees, and a share of the rest of the keys' full
 *  steer, so a turn shows from behind. */
function readDrawnSteer(
    car: Pick<CarState, "wheelSteer">,
    tuning: Readonly<Tuning>,
) {
    if (car.wheelSteer === 0) return 0;
    const full = Math.sign(car.wheelSteer) * wheelSteerRadians;
    const rest =
        Math.abs(car.wheelSteer) < wheelSteerRadians
            ? full - car.wheelSteer
            : 0;
    return -(car.wheelSteer + tuning.motionWheelSteer * rest);
}
//  One per wheel, FL, FR, RL, RR: a literal, since the solver's wheels
//  may not be built yet when this module loads.
const drops = [0, 0, 0, 0];

/** Metres over the floor the contact shadow lies, clear of the sand. */
const shadowLift = 0.012;
/** One shadow mesh for every car until its model has loaded, with no
 *  contact patches; each car's material holds its fade. */
let shadowGeometry: ReturnType<typeof carShadowGeometry> | undefined;

/** The car's view, which the car's prefab names. */
export function CarView({ entity }: EntityViewProps) {
    const world = useWorld();
    const isLeaverHome = useWorldRead(readPrivateLeave).isOnMenu;
    //  Where the drawn car stood as a pose hold began, in the world.
    const heldPose = useMemo(
        () => ({
            isHeld: false,
            position: new Vector3(),
            rotation: new Quaternion(),
        }),
        [],
    );
    const attitudeRef = useRef<Group>(null);
    const stageRef = useRef<Group>(null);
    //  Whether the car stands on the home's stage this frame, and the
    //  transform from its court spot to its slot.
    const isStagedRef = useRef(false);
    const stageMatrixRef = useRef(new Matrix4());
    //  Whether the car waits for the match's end to cut, and where it was
    //  last drawn before.
    const isCutAwaitedRef = useRef(false);
    const drawnMatrixRef = useRef<Matrix4 | null>(null);
    const plumesRef = useRef<PlumeMeshes>(null);
    const shadowRef = useRef<Mesh>(null);
    const shadowSizeRef = useRef(1);
    //  The blob fades and grows by its own values, and the tyres' contact
    //  patches, whose vertices carry red, fade by theirs.
    const shadowLook = useMemo(() => createCarShadowMaterial(), []);
    const shadowMaterial = shadowLook.material;
    useEffect(() => () => shadowMaterial.dispose(), [shadowMaterial]);
    const coilsMerged = useQualitySettings(areCoilsMerged);
    //  The body its driver wears, the stock car's or a skin's, or the one a
    //  proof puts on every car.
    const wornKey = useWorldRead((read) => readCarBodyKey(read, entity));
    const proof = useCarBodyDev();
    const worn = readKeyBody(proof ?? wornKey);
    const body = useShownBody(worn);
    const botBody = readKeyBody(proof ?? "stock");
    //  The plumes mount on the model's exits once it has loaded.
    const [parts, setParts] = useState<CarModelParts | null>(null);
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const effectTuning = useMemo(() => readCarEffectTuning(tuning), [tuning]);
    //  Metres rolled before the drawn motion runs, from which each axle
    //  spins by its own radius, and the drawn motion, which keeps its own.
    const rolledRef = useRef(0);
    //  The front wheels' steer as drawn, eased each frame toward the tick's.
    const steerRef = useRef(0);
    const shellRef = useRef<Group>(null);
    const motion = useMemo(() => createCarMotion(), []);
    const hubs = useMemo(() => (parts ? readHubs(parts) : []), [parts]);
    //  The shadow with a contact patch under each tyre, at the hubs' rest
    //  places once the model has loaded.
    const screen = useWorldRead(readVenueScreen);
    const isParked = screen === VenueScreen.Home;
    const [ownCar] = useControlled(CarTrait);
    const ownSlot = isParked && ownCar === entity;
    const seat = readCarSeat(body);
    const shellBounds = useMemo(() => {
        const { min, max } = models[body].bounds;
        return new Box3(new Vector3(...min), new Vector3(...max)).translate(
            new Vector3(...seat),
        );
    }, [body, seat]);

    const fade = useMemo(() => createCarFade(), []);
    const dither = useMemo(() => createCarDither(), []);
    const canFade = !!parts && !!ownCar && ownCar !== entity && !isParked;
    // The driver supplies the bots' programs before the bots join. For
    // each other skin only its first passing car needs a hidden sample.
    const isSample = useWorldRead((read) => {
        if (!ownCar) return false;
        if (body === botBody) return entity === ownCar;
        if (entity === ownCar) return false;
        return (
            read
                .query(CarTrait)
                .find(
                    (car) =>
                        car !== ownCar && readCarBodyKey(read, car) === wornKey,
                ) === entity
        );
    });
    const isFadeSample = !!parts && isSample;
    const isFadePrepared = canFade || isFadeSample;
    useLayoutEffect(() => {
        const shell = shellRef.current;
        if (!isFadePrepared || !shell) return;
        dither.prepare(shell, isFadeSample);
        return () => dither.dispose();
    }, [dither, parts, isFadePrepared, isFadeSample]);
    const secondsRef = useRef(0);
    const isPlacedRef = useRef(false);
    useRigPlaced((camera, _subjects, chase) => {
        if (!chase?.ball || !ownCar || ownCar === entity || !readIsBallCam())
            return;
        const shell = shellRef.current;
        const attitude = attitudeRef.current;
        if (!shell || !attitude) return;
        // The exhaust and flashes go with the full hide. The contact shadow stays.
        shell.updateWorldMatrix(true, false);
        isPlacedRef.current = true;
        const shown = stepCarFade(camera, {
            matrix: shell.matrixWorld,
            bounds: shellBounds,
            driver: chase.car,
            seconds: secondsRef.current,
            fade,
        });
        attitude.visible = shown > 0;
        if (shown > 0 && shown < 1) dither.draw(shown);
    });
    const wheels = useMemo(() => readWheelPlaces(seat, hubs), [seat, hubs]);
    const flatShadow = useMemo(
        () =>
            wheels.length
                ? carShadowGeometry(wheels)
                : (shadowGeometry ??= carShadowGeometry()),
        [wheels],
    );
    const carShadow = useMemo(
        () => (isParked ? buildCarGround(wheels, ownSlot) : flatShadow),
        [wheels, isParked, ownSlot, flatShadow],
    );
    useEffect(
        () => () => {
            if (carShadow !== flatShadow) carShadow.dispose();
        },
        [carShadow, flatShadow],
    );
    useEffect(
        () => () => {
            if (flatShadow !== shadowGeometry) flatShadow.dispose();
        },
        [flatShadow],
    );
    const sandRef = useRef<CarSandHandle>(null);
    //  The trails off the rear wheels at top speed, laid in the world, and
    //  a skin's wake off its booster.
    const trails = useSpeedTrails();
    const skin = findCarSkin(body);
    //  A sold skin's own effects, in the scene's shared skin layer.
    const skinLayer = useSkinLayer();
    //  Bloom dims the tips, pools and sparks. Trails keep their light.
    const isLow = isLowQuality(useActiveQualityLevel());
    const skinGlow = isLow ? 1 : skinBloomedGlow;
    //  The game's seconds when the boost lit, or -1 while it does not
    //  burn, which a skin's sparks run from.
    const litAtRef = useRef(-1);
    //  Seconds since the boost lit, for a skin's backfire, or -1 while it
    //  does not burn.
    const boostLitRef = useRef(-1);
    //  The game's seconds on the frame before, which a skin's trails age
    //  by.
    const playedToRef = useRef<number | null>(null);
    //  A drawn body with two side exits boosts out of both, as Predator's
    //  closed silencer does: a plume at each, on mounts on the model, the
    //  second plume's lift never lit. Any other body boosts from its
    //  booster.
    const twinRef = useRef<PlumeMeshes>(null);
    const exitParts = useExhaustMounts(parts);
    const flashesRef = useRef<CarFlashesHandle>(null);
    useFrame((_, seconds) => {
        // Restore the body before the rig runs, even on a frame it skips.
        dither.restore();
        if (attitudeRef.current) attitudeRef.current.visible = true;
        if (!isPlacedRef.current) {
            fade.isPlaced = false;
            fade.shown = 1;
        }
        isPlacedRef.current = false;
        secondsRef.current = seconds;
    }, -1);
    // A join recenters the cars on the court. Read their new poses after
    // the engine draws them (-0.25) and before the end shot checks Home (-0.2).
    useFrame(({ clock, size }) => {
        const stage = stageRef.current;
        const holder = stage?.parent;
        if (!stage || !holder) return;
        const matrix = readStageMatrix(
            world,
            entity,
            clock.elapsedTime,
            size.width / size.height,
        );
        isStagedRef.current = matrix !== null;
        // The stage owns its local matrix. Even with an identity matrix
        // on court, its parent moves. Refresh before the effects read
        // wheel and exhaust positions, ahead of the render pass.
        stage.matrixWorldNeedsUpdate = true;
        if (!matrix) {
            stage.matrix.identity();
            return;
        }
        stageMatrixRef.current = matrix;
    }, -0.21);
    // The Home camera moves at -0.1, and the tags project at -0.05.
    useFrame(({ camera }) => {
        if (!isStagedRef.current) return;
        const stage = stageRef.current;
        const holder = stage?.parent;
        if (!stage || !holder) return;
        const matrix = stageMatrixRef.current;
        followPracticeCamera(matrix, camera.position.x);
        holder.updateWorldMatrix(true, false);
        stage.matrix
            .copy(holder.matrixWorld)
            .invert()
            .multiply(matrix)
            .multiply(holder.matrixWorld);
        stage.matrixWorldNeedsUpdate = true;
    }, -0.09);
    //  The room sets the player's own car on its mark some frames before
    //  this page draws the other winners on theirs and the camera cuts to
    //  them: until the cut the car stays as it was. After the engine
    //  places the cars in the frame, and before the camera reads them.
    useFrame(() => {
        const stage = stageRef.current;
        const holder = stage?.parent;
        const wasAwaited = isCutAwaitedRef.current;
        isCutAwaitedRef.current = false;
        if (!stage || !holder || ownCar !== entity) return;
        if (isStagedRef.current) {
            drawnMatrixRef.current = null;
            return;
        }
        holder.updateWorldMatrix(true, false);
        const drawnMatrix = (drawnMatrixRef.current ??=
            holder.matrixWorld.clone());
        isCutAwaitedRef.current = isLineUpAwaited(world);
        if (wasAwaited || isCutAwaitedRef.current)
            stage.matrixWorldNeedsUpdate = true;
        if (isCutAwaitedRef.current)
            stage.matrix
                .copy(holder.matrixWorld)
                .invert()
                .multiply(drawnMatrix);
        else drawnMatrix.copy(holder.matrixWorld);
    }, -0.2);
    useFrame(({ clock, camera }, frameSeconds) => {
        const car = entity.get(CarTrait);
        const attitude = attitudeRef.current;
        if (!car || !attitude || isCutAwaitedRef.current) return;
        //  Turned as the engine eases the body between ticks, so the car
        //  and its wheels turn on every frame the screen draws.
        const parent = attitude.parent;
        if (parent) {
            parent.getWorldQuaternion(drawnBody);
            attitude.quaternion.identity();
        } else {
            const { x, y, z, w } = car.rotation;
            drawnBody.identity();
            attitude.quaternion.set(x, y, z, w);
        }
        attitudeNow.copy(drawnBody).multiply(attitude.quaternion);
        //  The car's own hull keeps it out of the floor.
        if (parent) {
            parent.getWorldPosition(standing);
            attitude.position.set(0, 0, 0);
        }
        //  A heavy hit's pose hold, a trial: the drawn car stays where it
        //  struck for a moment while its body and the camera move on.
        const holdAge = readPoseHoldAge(entity, clock.elapsedTime);
        const isHeld =
            !!parent && holdAge !== null && holdAge < tuning.hitPoseHoldSeconds;
        if (isHeld && parent) {
            if (!heldPose.isHeld) {
                attitude.updateWorldMatrix(true, false);
                attitude.getWorldPosition(heldPose.position);
                attitude.getWorldQuaternion(heldPose.rotation);
                heldPose.isHeld = true;
            }
            attitude.position.copy(
                parent.worldToLocal(heldAt.copy(heldPose.position)),
            );
            parent.getWorldQuaternion(drawnBody);
            attitude.quaternion
                .copy(drawnBody.invert())
                .multiply(heldPose.rotation);
        } else heldPose.isHeld = false;
        if (isStagedRef.current) {
            if (!isMotionReduced(useSettings.getState()))
                addStageSway(
                    attitude.quaternion,
                    entity.id(),
                    clock.elapsedTime,
                );
            attitudeNow.copy(drawnBody).multiply(attitude.quaternion);
        }
        const shell = shellRef.current;
        const isMotionDrawn = !!parts && !!shell;
        const steer = easeDrawnSteer(
            steerRef.current,
            readDrawnSteer(car, tuning),
            frameSeconds,
        );
        steerRef.current = steer;
        const now = readGameSeconds(world);
        if (isMotionDrawn) {
            stepCarMotion(
                motion,
                car,
                {
                    attitude: attitudeNow,
                    isStaged: isStagedRef.current,
                    springs: readWheelDrops(
                        world,
                        isStagedRef.current
                            ? readCourtPose(
                                  stageMatrixRef.current,
                                  drawnCar,
                                  courtCar,
                              )
                            : drawnCar,
                    ),
                    hubs,
                    travel: parts.travel,
                    teleports: readTeleportCount(entity),
                    tickSeconds: now,
                    tuning,
                    strike: readPageHullStrike(world, entity),
                },
                frameSeconds,
            );
            playMoves(world, entity, motion);
            const rumble = readCarRumble(motion);
            if (rumble && entity === readLocalCar(world)) playRumble(rumble);
            if (isStagedRef.current) {
                const height = placeParkedWheels(parts, {
                    seat,
                    attitude: attitudeNow,
                    floor: readParkingHeight(camera.position.x),
                });
                const up = 1 - 2 * (attitudeNow.x ** 2 + attitudeNow.z ** 2);
                shell.rotation.set(0, 0, 0);
                shell.position.y = (height - standing.y) / up;
            } else {
                const { pitch, roll, heave } = motion.drawn;
                shell.rotation.set(pitch, 0, roll);
                shell.position.y = heave;
                turnWheels(parts, {
                    rolled: motion.rolledFront,
                    rolledRear: motion.rolledRear,
                    steerRadians: steer,
                    drops: motion.drops,
                });
            }
        } else if (parts) {
            //  The nose is along -z, so the forward speed is the velocity
            //  along the turned -z.
            forward.set(0, 0, -1).applyQuaternion(attitudeNow);
            const speed = car.isGrounded ? forward.dot(car.velocity) : 0;
            rolledRef.current += speed * frameSeconds;
            turnWheels(parts, {
                rolled: rolledRef.current,
                steerRadians: steer,
            });
        }
        const boost = readBoostDev()
            ? 1
            : isMotionDrawn
              ? motion.boost
              : car.isBoosting
                ? 1
                : 0;
        const flash = isMotionDrawn ? motion.flash * tuning.motionExhaust : 0;
        const flipAmount = isMotionDrawn ? tuning.motionFlip : 0;
        flashesRef.current?.set({
            isBodyShown: attitude.visible,
            isSetDown: motion.isSetDown,
            hasFlipped: motion.hasFlipped,
            hasJumped: motion.hasJumped,
            hasAirJumped: motion.hasAirJumped,
            wasBoostLit: motion.wasBoostLit,
            flipAmount,
            jumpAmount: isMotionDrawn ? tuning.motionJump : 0,
            boostAmount:
                isMotionDrawn && isSkinStartFireShown(skin)
                    ? effectTuning.motionBoostStart
                    : 0,
            velocity: car.velocity,
            flipDirection: car.rollWorldDirection,
            frameSeconds,
        });
        const lift = car.isLifting ? 1 : 0;
        if (parts)
            lightThroats(parts, {
                boost: Math.max(
                    boost,
                    flash,
                    isMotionDrawn
                        ? throttleThroat * motion.power * tuning.motionExhaust
                        : 0,
                ),
                lift,
            });
        if (parts) lightTailLamps(parts, isMotionDrawn ? motion.brake : 0);
        // The parked stage has its own sand, outside the court's limits.
        shadowLook.setSurface(
            isStagedRef.current
                ? undefined
                : readCarCourt(world, standing.x)?.surface,
        );
        const shadow = shadowRef.current;
        if (shadow && isParked && !isStagedRef.current) shadow.visible = false;
        else if (shadow && parent)
            shadowSizeRef.current = placeCarShadow(
                { ...shadowLook, shadow, parent },
                {
                    attitude: attitudeNow,
                    height: standing.y - sprungSpawnHeight,
                    isAirCue: readAirCue(tuning),
                    floorY: isParked ? 0 : shadowLift,
                },
            );
        boostLitRef.current =
            boost > 0
                ? boostLitRef.current < 0
                    ? 0
                    : boostLitRef.current + frameSeconds
                : -1;
        const pop =
            skin === CarSkin.ApexGt && boostLitRef.current >= 0
                ? readBackfire(boostLitRef.current)
                : 0;
        const plumes = plumesRef.current;
        if (plumes)
            setPlumes(plumes, {
                boost,
                lift,
                flash,
                seconds: now,
                isLiftAlongRoof: tuning.liftAlongRoof === 1,
                pop,
            });
        const twin = twinRef.current;
        if (twin)
            setPlumes(twin, {
                boost,
                lift: 0,
                flash,
                //  Its own flicker, so the two flames never breathe as one.
                seconds: now + 0.37,
                pop,
            });
        if (parts) {
            if (motion.isSetDown) trails.clear();
            const trailWheels = readTrailWheels(parts, attitudeNow);
            const speed = car.velocity.length();
            const playSeconds = Math.min(
                Math.max(now - (playedToRef.current ?? now), 0),
                maxPlaySeconds,
            );
            playedToRef.current = now;
            trails.update(
                {
                    wheels: trailWheels,
                    speed,
                    from: effectTuning.motionSpeedTrailFrom,
                    lifeSeconds: effectTuning.motionSpeedTrailSeconds,
                    frameSeconds,
                },
                camera,
            );
            const isBoostShown =
                (plumes?.boost.visible ?? false) &&
                (plumes?.thrust.boost ?? 0) > 0;
            litAtRef.current = isBoostShown
                ? litAtRef.current < 0
                    ? now
                    : litAtRef.current
                : -1;
            if (skin !== CarSkin.Stock) {
                const frame = readSkinFrame({
                    skin,
                    seconds: now,
                    playSeconds,
                    wheels: trailWheels,
                    speed,
                    glow: skinGlow,
                    litSeconds:
                        litAtRef.current < 0 ? -1 : now - litAtRef.current,
                    parts,
                    exitParts,
                    attitude: attitudeNow,
                    plumes,
                    twin,
                    isBoostShown,
                });
                frame.body = attitude;
                if (motion.isSetDown) skinLayer.clear();
                skinLayer.update(frame, camera, isLow);
            } else skinLayer.rest();
        }
        if (isMotionDrawn)
            sandRef.current?.update({
                car,
                motion,
                place: standing,
                attitude: attitudeNow,
                hubs,
                court: readCarCourt(world, standing.x),
                liftJet: plumes ? readLiftJet(plumes.liftMount) : null,
                amount: tuning.motionSand,
                strike: tuning.motionStrike,
                trackSeconds: tuning.motionTrackSeconds,
                seconds: now,
                frameSeconds,
            });
    });
    //  The same on every page.
    const side = readColorSide(
        useTrait(entity, SideTrait),
        useTrait(entity, TeamColorTrait),
    );
    const glowColor =
        side === Side.Orange ? courtColors.orange : courtColors.blue;
    const bodyColor = side === Side.Orange ? sidePaint.orange : sidePaint.blue;
    //  The booster's throat glows in its plume's colour, a skin's where it
    //  burns its own.
    const plumeColor = readCarPlumeColor(skin, glowColor);
    const plumeCore = readSkinPlumeCore(skin);
    //  A skin whose model has no side exits burns the stock flame.
    const plumeKind =
        skin === CarSkin.ApexGt && !exitParts
            ? "flame"
            : readSkinPlumeKind(skin);
    //  The driver's saved look: the paint on the marks and the trim, and
    //  the door number, on either side's body. Read by value, so a car
    //  that changes drivers draws the new driver's.
    const paintColor =
        paintColors[useWorldRead((read) => readCarPaint(read, entity))];
    const number = useWorldRead((read) => readCarNumber(read, entity));
    return (
        <group ref={stageRef} matrixAutoUpdate={false}>
            {isParked ? (
                <Suspense fallback={null}>
                    {ownSlot && (
                        <WarmCopies characterFade={false}>
                            <mesh
                                geometry={flatShadow}
                                material={shadowMaterial}
                            />
                        </WarmCopies>
                    )}
                    <StageSand geometry={carShadow} shadowRef={shadowRef} />
                </Suspense>
            ) : (
                <mesh
                    ref={shadowRef}
                    geometry={carShadow}
                    material={shadowMaterial}
                    renderOrder={-1}
                    //  It grows as it draws, past the bounds the renderer's
                    //  culling test reads at its laid size.
                    frustumCulled={false}
                    onBeforeRender={(renderer, _scene, camera) => {
                        const shadow = shadowRef.current;
                        if (shadow)
                            growCarShadowForEye(
                                { shadow, blobScale: shadowLook.blobScale },
                                {
                                    size: shadowSizeRef.current,
                                    camera,
                                    viewHeight: readDrawnHeight(renderer),
                                },
                            );
                    }}
                />
            )}
            <group ref={attitudeRef}>
                <Suspense fallback={<CarBox />}>
                    <group ref={shellRef}>
                        <group position={seat}>
                            <CarModel
                                body={body}
                                coilsMerged={coilsMerged}
                                bodyColor={bodyColor}
                                paintColor={paintColor}
                                decalColor={stripeColor}
                                glowColor={plumeColor}
                                markColor={paintColor}
                                number={number}
                                ref={setParts}
                            />
                            {isParked &&
                                readBaseBody(body) === CarBody.RallyBuggy && (
                                    <ParkedHeadlamp />
                                )}
                        </group>
                    </group>
                    {parts && (
                        <>
                            <Plumes
                                parts={exitParts?.[0]?.parts ?? parts}
                                color={plumeColor}
                                core={plumeCore}
                                kind={plumeKind}
                                ref={plumesRef}
                            />
                            {exitParts?.[1] && (
                                <Plumes
                                    parts={exitParts[1].parts}
                                    color={plumeColor}
                                    core={plumeCore}
                                    kind={plumeKind}
                                    ref={twinRef}
                                />
                            )}
                            <CarFlashes parts={parts} ref={flashesRef} />
                        </>
                    )}
                </Suspense>
            </group>
            {isFadePrepared && (
                <WarmCopies characterFade={false}>
                    <primitive object={dither.warm} />
                </WarmCopies>
            )}
            {ownCar === entity && body !== botBody && (
                <Suspense fallback={null}>
                    <WarmStockCar coilsMerged={coilsMerged} />
                </Suspense>
            )}
            <ShownBodyFile worn={worn} />
            <CarSand ref={sandRef} />
            {!isLeaverHome && ownCar !== entity && (
                <CarEngine car={entity} isOwn={false} />
            )}
        </group>
    );
}

/** A driver wearing a skin has no stock shell to sample. Keep the
 *  bots' solid and masked programs together across the first serve. */
function WarmStockCar({ coilsMerged }: { coilsMerged: boolean }) {
    const shellRef = useRef<Group>(null);
    const dither = useMemo(() => createCarDither(), []);
    useLayoutEffect(() => {
        if (!shellRef.current) return;
        dither.prepare(shellRef.current, true);
        return () => dither.dispose();
    }, [coilsMerged, dither]);
    return (
        <WarmCopies characterFade={false}>
            <group ref={shellRef}>
                <CarModel
                    body={carBody}
                    coilsMerged={coilsMerged}
                    bodyColor={sidePaint.orange}
                    paintColor={stripeColor}
                />
            </group>
            <primitive object={dither.warm} />
        </WarmCopies>
    );
}

/** The grey box the car draws while its model loads. */
function CarBox() {
    const [width, height, length] = carSize;
    return (
        <>
            <mesh castShadow>
                <boxGeometry args={[width, height, length]} />
                <meshStandardMaterial color="#9aa0a6" />
            </mesh>
            {/*  The nose's stripe, painted on the box's top face. */}
            <mesh
                position={[0, height / 2, -length / 2 + noseDepth / 2]}
                rotation={[-Math.PI / 2, 0, 0]}
            >
                <planeGeometry args={[width, noseDepth]} />
                <meshStandardMaterial
                    color="#2b2f33"
                    polygonOffset
                    polygonOffsetFactor={-1}
                />
            </mesh>
            {readStandInWheels().map(([x, y, z]) => (
                <mesh
                    key={`${x},${z}`}
                    position={[x, y, z]}
                    rotation={[0, 0, Math.PI / 2]}
                    castShadow
                >
                    <cylinderGeometry
                        args={[
                            standInWheelRadius,
                            standInWheelRadius,
                            standInWheelWidth,
                            12,
                        ]}
                    />
                    <meshStandardMaterial color="#1d1f22" />
                </mesh>
            ))}
        </>
    );
}
