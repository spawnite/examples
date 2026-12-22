import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import {
    findViewTargetEntity,
    readDrawnFlight,
    readDrawnPose,
    readGamepadLook,
    readGameSeconds,
    readTeleportCount,
    readTickRate,
    readTrait,
    useAction,
    useActionHeld,
    isMotionReduced,
    useCamera,
    useSettings,
    useWorld,
    useWorldRead,
    type CameraFieldOfView,
    type DrawnPose,
} from "@spawnite/engine";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { MathUtils, Quaternion, Vector3 } from "three";
import { BallPlacementsTrait, BallTrait, findBall } from "../../ball/ball";
import { measureShell, makeSurfaceHit } from "../../arena/surface";
import { CarTrait } from "../../car/car";
import { readCarCourt } from "../../car/court";
import { driving } from "../../car/inputs";
import { MatchPhase, readMatch } from "../../rules/matchState";
import { readTuning } from "../../tuning/tuning";
import { createChaseHeadingHold, readChaseHeading } from "./chaseHeading";
import { createChasePitch, stepChasePitch } from "./chasePitch";
import { resetChaseRig } from "./chaseReset";
import { tellRigPlaced } from "./rigPlaced";
import { readShotSubjects } from "./shotSubjects";
import {
    followSprungBody,
    readSpringShare,
    type SpringFollow,
} from "./carFollow";
import { readDrawnBody } from "../car/carBodyDev";
import { readOutlineAt } from "../car/drawnCar";
import {
    createPlacementWatch,
    Placement,
    takePlacement,
} from "./cameraPlacement";
import {
    carLens,
    readIsBallCam,
    useCameraSettings,
} from "../../settings/cameraSettings";
import { isLessonBallParked } from "./lessonCamera";
import {
    ballCamBallPlace,
    turnSight,
    createCarEyeHold,
    settleCarEye,
    readHeadingRate,
    swingHeading,
    type CarEyeHold,
} from "./carEye";
import { createEndShot, placeEndCamera, releaseEndLens } from "./endCamera";
import { createHeldShot, placeHeldShot } from "./heldShot";
import {
    coverLobbyCamera,
    createLobbyCameraHold,
    isLobbyHome,
    readHomeLensDegrees,
    readShowroomLensDegrees,
    readPageHome,
    placeLobbyCamera,
} from "./lobbyCamera";
import { useRailTab } from "../../lobby/homeRail";
import { useIsPrivateLeaverOnMenu } from "../../lobby/useLobbyMenu";
import { createLobbyShot } from "./lobbyShot";
import {
    commitStudioCamera,
    isStudioOpening,
} from "../../hud/carPreview/studioOpening";
import { useShowroom } from "../../hud/carPreview/showroomState";
import { readStageSubjects } from "../lobby/lobbyStage";
import {
    createStageCameraHold,
    isPrivateStage,
    placePrivateStageCamera,
    stageLens,
} from "./privateStageCamera";
import { isPageBallHidden } from "../effects/pointBall";
import { readCameraKickAge } from "../ball/hitAccents";
import { readCameraKick } from "../ball/hitLook";
import { createSwivel, turnMouseLook, turnSwivel } from "./stickLook";

//  The car's camera, Rocket League's: the chase camera stands behind the
//  car at a fixed distance and height and looks a few degrees down along
//  its heading, swinging round behind it at the stiffness. The ball camera
//  stands on the line from the ball through the car and turns the rig
//  about the car toward the ball, then tilts up from the sand
//  (`carEye.ts`). The eye passes outside a wall, as Rocket League's
//  does, and a tuning switch has a wall pull it in instead. C toggles
//  between them. The middle mouse button held, or the right stick,
//  swings the boom round the car, the stick as far as it is pushed.

/** The ball camera's blend rate a second for each unit of transition. */
const transitionRate = 3;
/** A ball's placements before its record holds any. */
const noPlacements: readonly number[] = [];
/** Half the lens's height, degrees, for a camera with no field of view:
 *  90 across a 16:9 screen. */
const defaultHalfHeight = 29.4;
const defaultAspect = 16 / 9;

const none = CameraControlsImpl.ACTION.NONE;
const worldUp: Readonly<Vector3> = new Vector3(0, 1, 0);
/** What the ball camera faces before there is a ball. */
const courtCentre: Readonly<Vector3> = new Vector3(0, 3, 0);

//  Scratch, written in place each frame.
const carPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const forward = new Vector3();
const wanted = new Vector3();
const at = new Vector3();
const ballTarget = new Vector3();
const lookAim = new Vector3();
const attitudeNow = new Quaternion();
const outlineAt = new Vector3();
const nose = new Vector3();
const support = new Vector3();
const standOff = new Vector3();
const surfaceHit = makeSurfaceHit();
const homeShot = createLobbyShot();
/** The chase's one subject, its car as drawn. */
const chaseSubject: Readonly<Vector3>[] = [];

/** The car's camera, on the page alone. */
export function CarCamera() {
    const world = useWorld();
    //  The home's stage keeps a lens of its own, narrower than the
    //  chase's, so the cars stand large against the beach behind them.
    //  A player who left a private match the lobby still plays sees Home
    //  too, with no car of their own.
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    const isLeaverHomeRef = useRef(isLeaverHome);
    useEffect(() => {
        isLeaverHomeRef.current = isLeaverHome;
    }, [isLeaverHome]);
    const isHome = useWorldRead(isLobbyHome) || isLeaverHome;
    //  The stage keeps the 16:9 frame's width on a narrower window.
    const screenAspect = useThree(
        (state) => state.size.width / state.size.height,
    );
    const studio = useShowroom((state) => (state.isShown ? state.setup : null));
    const homeLens = useMemo<CameraFieldOfView>(() => {
        const degrees = studio
            ? readShowroomLensDegrees(studio.fieldOfViewDegrees, screenAspect)
            : readHomeLensDegrees(screenAspect);
        return { degrees, min: degrees, max: degrees, fixed: true };
    }, [screenAspect, studio]);
    const isStageShown = useWorldRead(isPrivateStage);
    const rig = useCamera({
        through: CarCamera,
        follow: null,
        settle: false,
        fieldOfView: isHome ? homeLens : isStageShown ? stageLens : carLens,
    });
    useLayoutEffect(() => {
        if (studio && isStudioOpening()) return commitStudioCamera(studio);
        return undefined;
    }, [studio]);
    const orbitRef = useRef<CameraControlsImpl | null>(null);
    //  The eye's swung heading, level and 1 long, and the ball camera's
    //  share, 0 for the chase and 1 for the ball.
    const aimRef = useRef<Vector3 | null>(null);
    //  The car's level heading as the last frame read it.
    const headingRef = useRef(createChaseHeadingHold());
    //  The chase's pitch up a surface, taken whole when the chase comes
    //  back or the car is put somewhere.
    const pitchRef = useRef(createChasePitch());
    const blendRef = useRef(readIsBallCam() ? 1 : 0);
    const lookRef = useRef(createSwivel());
    const followRef = useRef<SpringFollow>({ eased: null });
    //  The boom's lift, length and turn for the ball the last frame.
    const holdRef = useRef<CarEyeHold>(createCarEyeHold());
    const watchRef = useRef(createPlacementWatch());
    const endRef = useRef(createEndShot());
    const heldRef = useRef(createHeldShot());
    const homeRef = useRef(createLobbyCameraHold());
    const stageRef = useRef(createStageCameraHold());
    const isLooking = useActionHeld(driving.actions.look);
    useAction(driving.actions.ballCam, {
        onPress: useCameraSettings.getState().toggleBallCam,
    });
    const canvas = useThree((state) => state.gl.domElement);

    //  The mouse turns the look within the stick's reach while the middle
    //  button is held, and on release the swivel eases it home from where
    //  it stands.
    useEffect(() => {
        if (!isLooking) return;
        const look = lookRef.current;
        const move = (event: PointerEvent) =>
            turnMouseLook(
                look,
                { x: event.movementX, y: event.movementY },
                useSettings.getState().invertLook,
            );
        canvas.addEventListener("pointermove", move);
        return () => canvas.removeEventListener("pointermove", move);
    }, [isLooking, canvas]);

    // After CarView holds a car for a cut (-0.2), before the particle
    // batch reads the eye and the passing cars' visibility (0).
    useFrame(({ camera, clock, size }, deltaSeconds) => {
        const orbit = orbitRef.current;
        if (!orbit) return;
        //  The private match's setup frames both sides from the sideline,
        //  cut in with its screen, and the chase comes back behind the car
        //  as after the home. It reads first, so it sees every frame.
        const wasStage = stageRef.current.isShown;
        const isStage = placePrivateStageCamera(
            world,
            stageRef.current,
            {
                fieldOfViewDegrees:
                    "fov" in camera ? camera.fov : defaultHalfHeight * 2,
                aspect: "aspect" in camera ? camera.aspect : defaultAspect,
            },
            homeShot,
        );
        if (isStage) {
            //  The setup reads first and returns, so the shots after it
            //  learn here that they are not shown, and each eases in
            //  afresh when the setup closes. It reads before the held
            //  shot: the setup draws no rail, so no Shop or Garage
            //  preview belongs beside it.
            homeRef.current.isShown = false;
            if (endRef.current.frame && "filmOffset" in camera) {
                releaseEndLens(camera);
                void orbit.zoomTo(camera.zoom);
            }
            endRef.current.frame = null;
            heldRef.current.isHeld = false;
            heldRef.current.isReleased = false;
            void orbit.setLookAt(
                homeShot.eye.x,
                homeShot.eye.y,
                homeShot.eye.z,
                homeShot.target.x,
                homeShot.target.y,
                homeShot.target.z,
                false,
            );
            orbit.update(0);
            tellRigPlaced(
                camera,
                readShotSubjects(world, homeShot.target),
                null,
            );
            return;
        }
        //  The chase comes back behind the car with nothing eased from a
        //  shot or retained from an earlier round's ball placement.
        const releaseChase = () =>
            resetChaseRig(
                {
                    follow: followRef,
                    hold: holdRef,
                    aim: aimRef,
                    pitch: pitchRef,
                    heading: headingRef,
                    watch: watchRef,
                    blend: blendRef,
                    look: lookRef,
                },
                readIsBallCam(),
            );
        if (wasStage) releaseChase();
        //  The showroom or the match's end takes the camera, and the chase
        //  comes back behind the car with nothing eased from the shot.
        const fov = "fov" in camera ? camera.fov : defaultHalfHeight * 2;
        const aspect = "aspect" in camera ? camera.aspect : defaultAspect;
        const record = readMatch(world);
        //  A player who left a private match the lobby still plays keeps
        //  Home through the match's end, which never takes their camera.
        const page = readPageHome(world, isLeaverHomeRef.current);
        const previousZoom = camera.zoom;
        if (
            !page.isEndShown &&
            endRef.current.frame &&
            "filmOffset" in camera
        ) {
            releaseEndLens(camera);
            endRef.current.frame = null;
        }
        const end =
            page.isEndShown &&
            (record?.phase === MatchPhase.Over ||
                endRef.current.frame !== null) &&
            "filmOffset" in camera
                ? placeEndCamera(world, {
                      record,
                      shot: endRef.current,
                      camera,
                      isStill: isMotionReduced(useSettings.getState()),
                  })
                : null;
        if (previousZoom !== camera.zoom) void orbit.zoomTo(camera.zoom);
        const held = placeHeldShot(heldRef.current, {
            end,
            lens: { fieldOfViewDegrees: fov, aspect },
            phase: record?.phase ?? MatchPhase.Off,
            tab: page.isHome ? useRailTab.getState().tab : null,
        });
        if (held) {
            if (coverLobbyCamera(homeRef.current, page.isHome)) releaseChase();
            void orbit.setLookAt(
                held.eye.x,
                held.eye.y,
                held.eye.z,
                held.target.x,
                held.target.y,
                held.target.z,
                false,
            );
            orbit.update(0);
            tellRigPlaced(camera, readShotSubjects(world, held.target), null);
            return;
        }
        //  The lobby's home frames the parked party where no held shot
        //  does, such as the showroom of a Shop or Garage screen, and the
        //  chase comes back behind the car with nothing eased from either.
        const wasHome = homeRef.current.isShown;
        const isHome = placeLobbyCamera(
            world,
            homeRef.current,
            {
                frameHeight: Math.min(size.height, size.width * (9 / 16)),
                deltaSeconds,
                isLeaverHome: isLeaverHomeRef.current,
                isStill: isMotionReduced(useSettings.getState()),
            },
            homeShot,
        );
        if (isHome) {
            void orbit.setLookAt(
                homeShot.eye.x,
                homeShot.eye.y,
                homeShot.eye.z,
                homeShot.target.x,
                homeShot.target.y,
                homeShot.target.z,
                false,
            );
            orbit.update(0);
            tellRigPlaced(camera, readStageSubjects(homeShot.target), null);
            return;
        }
        if (heldRef.current.isReleased || wasHome) releaseChase();
        //  The player's view target, the car: the rig follows nothing of
        //  its own, since it aims itself.
        const car = findViewTargetEntity(world);
        const carState = car?.get(CarTrait);
        const attitude = carState?.rotation;
        if (!car || !carState || !attitude) return;
        if (!readDrawnPose(world, car, carPose)) return;
        const settings = useCameraSettings.getState();
        //  The car as its view draws it: its body over its centre of mass.
        attitudeNow.set(attitude.x, attitude.y, attitude.z, attitude.w);
        attitudeNow.normalize();
        const tuning = readTuning(world);
        const ball = isLessonBallParked(world) ? undefined : findBall(world);
        const hasBall = !!ball && !!readDrawnPose(world, ball, ballPose);
        //  With no ball on the court, as in the flight course, the ball
        //  camera has nothing to turn to: the chase camera holds.
        const isBallCam = readIsBallCam() && hasBall;
        //  A drill's reset, or any other placement: nothing eases from where
        //  the car or the ball stood.
        const placement = takePlacement(watchRef.current, {
            car: { entity: car, teleports: readTeleportCount(car) },
            ball: hasBall
                ? {
                      entity: ball,
                      drawnAt: ballPose.position,
                      placedAtSeconds:
                          readTrait(ball, BallPlacementsTrait)?.atSeconds ??
                          noPlacements,
                      drawnAtSeconds:
                          readDrawnFlight(world, ball)?.atSeconds ??
                          readGameSeconds(world),
                      //  The dead ball hops on out of sight. The view stays
                      //  on the impact until the next ball.
                      isHidden: isPageBallHidden(world, ball),
                  }
                : null,
            isBallCam,
            stepSeconds: 1 / readTickRate(world),
        });
        const isPlaced = placement !== Placement.None;
        if (isPlaced) {
            followRef.current.eased = null;
            holdRef.current = createCarEyeHold();
            blendRef.current = isBallCam ? 1 : 0;
        }
        followSprungBody(
            followRef.current,
            {
                centre: carPose.position,
                attitude: attitudeNow,
                share: readSpringShare(world, {
                    centre: carPose.position,
                    rotation: attitudeNow,
                }),
                rate: tuning.cameraSpringRate,
            },
            deltaSeconds,
            at,
        );
        //  The body the car's view draws, whose outline holds a skin's roof
        //  parts.
        const body = readDrawnBody(world, car);
        readOutlineAt(body, carPose.position, attitudeNow, outlineAt);
        const ballStands = hasBall ? watchRef.current.ballStands : courtCentre;
        const ballRadius = ball?.get(BallTrait)?.radius || tuning.ballRadius;

        //  What the eye swings toward: the heading, or the line from the
        //  ball through the car. A car put somewhere starts its heading
        //  afresh.
        if (placement === Placement.Car)
            headingRef.current = createChaseHeadingHold();
        readChaseHeading(
            attitudeNow,
            {
                hold: headingRef.current,
                isGrounded: carState.isGrounded,
            },
            forward,
        );
        wanted.copy(forward);
        const rate = readHeadingRate(
            settings.stiffness,
            isBallCam ? ballTarget.subVectors(ballStands, at) : null,
            wanted,
        );
        const aim = (aimRef.current ??= wanted.clone());
        swingHeading(aim, wanted, {
            rate,
            isBallCam,
            blend: blendRef.current,
            ballCamFastestTurn: tuning.ballCamFastestTurn,
            isPlaced,
            deltaSeconds,
        });
        blendRef.current = MathUtils.damp(
            blendRef.current,
            isBallCam ? 1 : 0,
            settings.ballCamTransition * transitionRate,
            deltaSeconds,
        );

        //  On a surface the chase pitches up by its tilt and stands off a
        //  wall, the court's normal under the car read from the court's
        //  shell. Outdoors the ground's boxes stand on the open ground, so
        //  the pitch stays level there.
        const court = carState.isGrounded
            ? readCarCourt(world, carPose.position.x)
            : null;
        const isSupported = !!court && !court.surface.open;
        if (isSupported) {
            measureShell(court.surface, carPose.position, surfaceHit);
            support.fromArray(surfaceHit.normal);
        }
        const chasePitch = stepChasePitch(pitchRef.current, {
            support: isSupported ? support : null,
            nose: nose.set(0, 0, -1).applyQuaternion(attitudeNow),
            car: carState,
            isPlaced: placement === Placement.Car,
            deltaSeconds,
        });

        //  The look orbits the boom about the car, the mouse's while its
        //  button is held, else the right stick's swivel: its yaw turns the
        //  view off the heading or the ball's line, and its pitch tips it
        //  up or down, so the car stays in the frame.
        const look = lookRef.current;
        if (!isLooking)
            turnSwivel(
                look,
                readGamepadLook(),
                useSettings.getState().gamepadLookSensitivity,
                deltaSeconds,
            );
        lookAim.copy(aim).applyAxisAngle(worldUp, look.yaw);

        //  Where the camera meets walls, the boom stops short of a wall
        //  behind the car, as a spring arm does, and lifts the eye over the
        //  car where the wall leaves no room behind it.
        const eyePlace = endRef.current.chase;
        const { eye, target } = eyePlace;
        settleCarEye(world, {
            input: {
                at,
                outlineAt,
                attitude: attitudeNow,
                body,
                aim: lookAim,
                ballAim: aim,
                ballCamFastestTurn: tuning.ballCamFastestTurn,
                ball: ballStands,
                ballRadius,
                rows: size.height,
                blend: blendRef.current,
                distance: settings.distance,
                height: settings.height,
                angleDegrees: settings.angleDegrees,
                highestDegrees: tuning.ballCamHighest,
                ballPlace: ballCamBallPlace,
                tiltPastCarDegrees: tuning.ballCamTiltPastCar,
                chasePitch,
                chaseStandOff: standOff.set(
                    pitchRef.current.standOff.x,
                    0,
                    pitchRef.current.standOff.z,
                ),
                chaseWall: pitchRef.current.wall,
                lookPitch: look.pitch,
                halfHeightDegrees:
                    "fov" in camera ? camera.fov / 2 : defaultHalfHeight,
                aspect: "aspect" in camera ? camera.aspect : defaultAspect,
            },
            place: eyePlace,
            hold: holdRef.current,
            meetsWalls: tuning.cameraMeetsWalls === 1,
            deltaSeconds,
        });

        //  A heavy hit of the player's own lifts the line of sight a
        //  moment, about the eye.
        const kick = MathUtils.degToRad(
            readCameraKick(
                readCameraKickAge(clock.elapsedTime),
                settings.isCameraShake,
            ),
        );
        //  Held short of straight up or down, where the camera would turn
        //  over, on the chase's steep pitch up a wall.
        turnSight(eye, target, kick);
        void orbit.setLookAt(
            eye.x,
            eye.y,
            eye.z,
            target.x,
            target.y,
            target.z,
            false,
        );
        //  The controls updated before this frame's rig: the eye lands this
        //  frame rather than the next.
        orbit.update(0);
        chaseSubject[0] = carPose.position;
        tellRigPlaced(camera, chaseSubject, {
            car: carPose.position,
            ball: hasBall ? ballPose.position : null,
            ballRadius,
            heading: forward,
        });
    }, -0.1);

    return (
        <CameraControls
            makeDefault
            {...rig}
            ref={(instance: CameraControlsImpl | null) => {
                rig.ref(instance);
                orbitRef.current = instance;
            }}
            mouseButtons={{
                left: none,
                middle: none,
                right: none,
                wheel: none,
            }}
            touches={{ one: none, two: none, three: none }}
        />
    );
}
