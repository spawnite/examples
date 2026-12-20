import {
    FlightLaunchedEvent,
    FlightTrait,
    PointLight,
    readFlight,
    readGameSeconds,
    readRoomSeconds,
    readTickRate,
    readDrawnPose,
    readTrait,
    TransformTrait,
    useActiveQualityLevel,
    useDrawnFlight,
    useEvent,
    useParticles,
    useQuery,
    useWorld,
    type DrawnPose,
    type Entity,
    type ParticleHandle,
    type ParticleSpawner,
    type PointLightObject,
    type World,
} from "@spawnite/engine";
import { trackLandingMarker } from "./landingMarker";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Line,
    LineBasicMaterial,
    MathUtils,
    Mesh,
    Object3D,
    Quaternion,
    Vector3,
    type Camera,
    type Group,
    type MeshBasicMaterial,
    type Texture,
    type Vector3Like,
} from "three";
import {
    BallPlacementsTrait,
    BallTrait,
    findBall,
    RallyPhase,
    RallyTrait,
} from "../../ball/ball";
import {
    BallHitEvent,
    readLocalHitGuess,
    readLocalHitGuessBall,
} from "../../ball/hits";
import { HitTier, measureStrength, readTierShare } from "../../ball/hitTier";
import { readPathAhead, type PathAhead } from "../../ball/landing";
import { readCarBox } from "../../ball/contact";
import type { SetTier } from "../../ball/set";
import { CarTrait, readLocalCar } from "../../car/car";
import { findSideAt, Side } from "../../rules/sides";
import { BounceSurface, type HeardBounce } from "../../sound/bounce";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { playBounce, playHit, playThud } from "../../sound/courtSounds";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";
import { readTuning } from "../../tuning/tuning";
import { isLandingGuideShown } from "../../practice/landingGuide";
import { useControlSettings } from "../../settings/controlSettings";
import {
    readFlightSparks,
    readHitGlints,
    readHitSparks,
    readSandKick,
    readStrikeRing,
} from "../effects/courtEffects";
import {
    createGlowCard,
    isLowQuality,
    writeSideGlow,
} from "../effects/effectLook";
import { createBallRim, writeRimHue, type BallRim } from "./ballRim";
import {
    ballTrailLook,
    createBallTrail,
    createBallTrailRibbon,
    readBallTrailLength,
    stepBallTrail,
    type BallTrail,
} from "./ballTrail";
import {
    readBlob,
    readGlow,
    readHotCore,
    readRing,
} from "../effects/effectSprites";
import {
    createFlameRibbon,
    flamePointsMost,
    writeFlameRibbon,
    type FlameRibbon,
} from "./flameRibbon";
import {
    createHeldFlame,
    isRimOnFlight,
    readFlameLook,
    sampleFlame,
    stepHeldFlame,
    type HeldFlame,
} from "./flightFlame";
import {
    createPlacementWatch,
    takeBallPlacement,
    type PlacementWatch,
} from "../camera/cameraPlacement";
import { startCameraKick, startPoseHold } from "./hitAccents";
import { findHitAnchor, placeTouch, readLaunchLog } from "./hitAnchor";
import { createContactCard } from "./contactCard";
import { createHitRingCard } from "./hitRing";
import {
    createFlashClock,
    FlashKind,
    isOverContact,
    readPlayingContact,
    readLauncher,
    startFlash,
    takeRumble,
    tickFlash,
    type FlashClock,
} from "./hitFlashes";
import {
    airRing,
    ContactKind,
    type ContactLook,
    landingLight,
    landingMarkerScale,
    readContactLook,
    readFlightGlow,
    readHitRumble,
    readLandingTier,
} from "./hitLook";
import { playRumble } from "./padRumble";
import {
    createFlameScan,
    createHitWatch,
    isContactOwned,
    isContested,
    readBallFlame,
    readHitLook,
    readHitterSide,
    readLaunchSide,
    watchGuess,
    watchRoomHit,
    watchRoomLaunch,
    type FlameRecord,
    type FlameScan,
    type FlashedHit,
    type HitWatch,
} from "./hitWatch";
import {
    ContactPart,
    isContactPartShown,
    isPageBallHidden,
} from "../effects/pointBall";
import { SetRing } from "../set/SetRing";
import {
    createSetLiftCard,
    placeColumn,
    writeSetterRoof,
} from "../set/setColumn";
import { SetRangeView } from "../set/SetRangeView";
import {
    createSetPresses,
    noteSetPress,
    placeColumnFoot,
    readColumnShape,
    readCueTier,
    readSetTier,
    reconcileSetTier,
    setLift,
    setTierColors,
    type SetPresses,
} from "../set/setCues";
import { useBallBounces } from "./useBallBounces";

//  What a player reads the ball by: its soft shadow straight under it, the
//  marker where it will land and a dot where it will first turn off a wall
//  while the tuning's `landingMarker` is on, a rim and a tail on it after a
//  hard hit, a burst at each hit by its tier, and the ball's bounces, heard,
//  with the dust of a hard landing. The marks read the page's own flight, so
//  they show where the ball goes, not where the drawn ball lags.

/** A hair above the floor, so the marks never flicker into it. */
const markLift = 0.02;
const shadowOpacity = 0.6;
/** How the shadow spreads and fades as the ball rises. */
const shadowSpread = 0.08;
const shadowFade = 0.15;
/** The shadow's size against the ball's radius: past it, so its soft
 *  edge reaches out from under the ball.
 *  ponytail: the engine's blob shadows only support characters. Support
 *  for any body would replace the game's ball shadow. */
const shadowSize = 1.5;
/** The landing marker: a ring the ball's footprint wide and an approach
 *  ring that closes on it as the landing nears, from `approachFar` times
 *  the footprint at `approachSeconds` or more out. Both are the colour of
 *  the half the ball lands on. Sizes are of the ring sprite, whose bright
 *  band sits at 80% of it. */
const footprintScale = landingMarkerScale;
const approachFar = 2.6;
const approachSeconds = 1.5;
const markerGlow = { footprint: 0.7, approach: 1.1, heat: 0.35 };
const wallDotRadius = 0.35;
const markColor = "#ffffff";
/** The path with both landing guides off: nothing sampled. */
const noPath: Readonly<PathAhead> = {
    arc: [],
    landing: null,
    landingSeconds: null,
    wall: null,
    wallSeconds: null,
};
/** Seconds ahead the landing is looked for. */
const horizonSeconds = 4;
/** The flight arc, drawn beside the marker while the tuning's `flightArc`
 *  is on: its colour and the seconds of flight it traces. */
const arcColor = "#d8d8d8";
const arcSeconds = 1.5;
/** Seconds between the path's samples: two ticks at 60 a second. */
const sampleSeconds = 1 / 30;
/** The lit flight's tail: its half width at the ball, against the ball's
 *  radius. */
const tailWidth = 1;
/** The glow of a hit with no car, which has no side: amber. */
const noSideGlow = new Color(1, 0.3, 0.035);
/** The halo round a hit's core: how it swells from its share of its
 *  width and how far its colour is lifted toward white, little, so the
 *  side's colour is the light's edge. The white-hot core's colour, which
 *  the contact's look makes brighter. */
const haloSwell = { from: 0.8, to: 1 };
const haloHeat = 0.1;
const coreColor = new Color(1, 0.96, 0.9);
/** The glints' brightness and lift toward white: hot streaks with the
 *  side's colour in them. */
const glintGlow = { brightness: 4, heat: 0.4 };
/** The contact's light: how far it reaches, metres, how it falls off,
 *  three's, and how far its colour is lifted toward white. */
const contactLight = { distance: 12, decay: 2, heat: 0.15 };
/** A lit ball's sparks: their brightness and lift toward white, and Low's
 *  share of their rate. */
const flightSparkGlow = { brightness: 3, heat: 0.15 };
const flightSparkLowShare = 0.5;
/** A light touch's puff: a pale glow of the hitter's side's colour, this
 *  bright, that swells from this share of the ball's radius to the
 *  look's width and fades from this opacity. */
const puffBrightness = 1.4;
const puffSwellFrom = 0.6;
const puffOpacity = 0.7;
/** The camera's distance from the hit, in the ball's radii, at which the
 *  flash starts to fade, and where it is whole. */
const clearRadii = { from: 1.5, to: 3 };
/** The contested guess's cue: a small, dim burst and no sparks. */
const cueSwell = 1.6;
const cueBrightness = 0.6;
/** A hit's sparks' brightness and lift toward white. */
const hitSparkGlow = { brightness: 2.6, heat: 0.3 };
/** The ball's own trail: its colour's lift toward white, its most
 *  opacity and its brightness, under a lit flight's tail so a hit's glow
 *  still stands out over it. */
const trailPale = 0.15;
const trailOpacity = 0.8;
const trailBrightness = 1.2;
/** A landing's dust: the fan's particles and its size against the
 *  effect's own for a medium and a heavy landing, the ring a heavy one adds,
 *  and Low's share. */
const dustFan = {
    medium: { count: 16, scale: 1.2 },
    heavy: { count: 26, scale: 1.8 },
};
const dustRingCount = 40;
const dustLowShare = 0.5;
/** A heavy landing's light on the sand, as `landingLight` sizes it: a
 *  white touchdown, then a hot sand's colours. */
const landingTouchdown = {
    seconds: landingLight.touchdown.seconds,
    swell: {
        from: landingLight.touchdown.widths * 2,
        to: landingLight.touchdown.widths * 2.3,
    },
    color: new Color(1, 0.97, 0.92).multiplyScalar(
        landingLight.touchdown.brightness,
    ),
};
const landingFlash = {
    ...landingLight.flash,
    color: new Color(1, 0.78, 0.48).multiplyScalar(
        landingLight.flash.brightness,
    ),
};
const landingRing = {
    ...landingLight.ring,
    color: new Color(1, 0.6, 0.26).multiplyScalar(landingLight.ring.brightness),
};
const dustAt = new Vector3();
/** The drawn ball, for the placement's watch. */
const drawnAt = new Vector3();
const noPlacements: readonly number[] = [];

/** A line of up to `count` points, drawn from the start of its buffer. */
function createLine(count: number, color: string, opacity: number) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(count * 3), 3),
    );
    geometry.setDrawRange(0, 0);
    const line = new Line(
        geometry,
        new LineBasicMaterial({
            color,
            transparent: true,
            opacity,
            depthWrite: false,
        }),
    );
    //  Its points move in world space each frame while its bounds stay
    //  where they were first measured, so culling would hide it.
    line.frustumCulled = false;
    return line;
}

/** Writes `points` into `line` and draws that many. */
function writeLine(line: Line, points: readonly Vector3[]) {
    const attribute = line.geometry.getAttribute("position") as BufferAttribute;
    const count = Math.min(points.length, attribute.count);
    for (let index = 0; index < count; index++) {
        const point = points[index];
        if (point) attribute.setXYZ(index, point.x, point.y, point.z);
    }
    attribute.needsUpdate = true;
    line.geometry.setDrawRange(0, count);
}

/** The ball's flight on `world` at `seconds`, copied, for the path. */
function sampleFlight(world: World, ball: Entity, seconds: number) {
    const state = readFlight(world, ball, { atSeconds: seconds });
    if (!state) return null;
    return {
        position: state.position.clone(),
        velocity: state.velocity.clone(),
        landedAtSeconds: state.landedAtSeconds,
        isHeld: state.isHeld,
    };
}

/** A flat glow card on the sand, its material held through the
 *  exposure. */
function createGroundCard(map: Texture) {
    const mesh = createGlowCard(map, { renderOrder: 2 });
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
}

/** Writes into `out` the glow of a hit by `side`'s car, in the rim's hot
 *  hue, which stands off the sand where the court's orange pales,
 *  `intensity` bright and lifted toward white by `heat`: amber for a hit
 *  with no car. */
function writeHitGlow(
    out: Color,
    side: Side | null,
    intensity: number,
    heat = 0,
) {
    return writeRimHue(out, side, noSideGlow)
        .lerp(white, heat)
        .multiplyScalar(intensity);
}

const white = new Color(1, 1, 1);

/** A colour's lift toward white of `heat`, made paler by a hit's `pale`,
 *  as its look gives it. */
function readPaler(heat: number, pale: number) {
    return 1 - (1 - heat) * (1 - pale);
}

/** One ball's shadow, landing marker, wall dot, rim and tail, bounces and
 *  the dust and light its landings throw. */
function BallMarks({ ball, watch }: { ball: Entity; watch: HitWatch }) {
    const world = useWorld();
    const particles = useParticles();
    const isLow = isLowQuality(useActiveQualityLevel());
    const readDrawn = useDrawnFlight(ball);
    const takeBounces = useBallBounces(ball);
    const shadowRef = useRef<Mesh>(null);
    const shadowMaterialRef = useRef<MeshBasicMaterial>(null);
    const wallRef = useRef<Mesh>(null);
    const attachedRef = useRef<Group>(null);
    const marker = useMemo(
        () => ({
            footprint: createGroundCard(readRing()),
            approach: createGroundCard(readRing()),
            landingTouchdown: createGroundCard(readGlow()),
            landingFlash: createGroundCard(readGlow()),
            landingRing: createGroundCard(readRing()),
        }),
        [],
    );
    useEffect(
        () => trackLandingMarker({ world, ball, ring: marker.approach }),
        [world, ball, marker],
    );
    const ribbon = useMemo(() => createFlameRibbon(), []);
    //  The ball's own trail, thin, from behind the ball.
    const trailRibbon = useMemo(() => createBallTrailRibbon(), []);
    const trailRef = useRef<BallTrail | null>(null);
    const trail = (trailRef.current ??= createBallTrail());
    const trailPoints = useMemo(
        () => Array.from({ length: flamePointsMost }, () => new Vector3()),
        [],
    );
    const rim = useMemo(() => createBallRim({ isLow }), [isLow]);
    //  The lit ball's sparks, shed from a mount that follows the drawn
    //  ball, at no rate until a glow burns.
    const sparkMount = useMemo(() => new Object3D(), []);
    const sparksRef = useRef<{
        handle: ParticleHandle;
        side: Side | null | undefined;
        pale: number;
        radius: number;
    } | null>(null);
    useEffect(() => {
        const handle = particles.follow(readFlightSparks(), sparkMount, {
            rateMultiplier: 0,
        });
        sparksRef.current = { handle, side: undefined, pale: 0, radius: 0 };
        return () => {
            handle.stop();
            sparksRef.current = null;
        };
    }, [particles, sparkMount]);
    const arc = useMemo(
        () =>
            createLine(
                Math.ceil(arcSeconds / sampleSeconds) + 2,
                arcColor,
                0.7,
            ),
        [],
    );
    useEffect(
        () => () => {
            for (const mesh of Object.values(marker)) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
            arc.geometry.dispose();
            arc.material.dispose();
        },
        [marker, arc],
    );
    //  The tail's and the rim's materials are shared ones, which no ball
    //  disposes. A change of quality builds the rim again.
    useEffect(
        () => () => {
            ribbon.mesh.geometry.dispose();
        },
        [ribbon],
    );
    useEffect(
        () => () => {
            trailRibbon.mesh.geometry.dispose();
        },
        [trailRibbon],
    );
    useEffect(
        () => () => {
            rim.mesh.geometry.dispose();
        },
        [rim],
    );
    //  The heavy landing's light: when it started on the frame clock, and
    //  where.
    const landingRef = useRef({ startedAt: -Infinity, at: new Vector3() });
    const heldRef = useRef<HeldFlame | null>(null);
    const held = (heldRef.current ??= createHeldFlame());
    //  The flame's window on the flight record, as far as it was read.
    const scanRef = useRef<FlameScan | null>(null);
    const scan = (scanRef.current ??= createFlameScan());
    //  The simulated flight at a moment, for the scan.
    const flyAt = useMemo(
        () => (seconds: number) =>
            readFlight(world, ball, { atSeconds: seconds }),
        [world, ball],
    );
    const flamePoints = useMemo(
        () => Array.from({ length: flamePointsMost }, () => new Vector3()),
        [],
    );
    const placementRef = useRef<PlacementWatch | null>(null);
    const placement = (placementRef.current ??= createPlacementWatch());
    const markerSideRef = useRef<Side | null>(null);
    useFrame((state, delta) => {
        const radius = ball.get(BallTrait)?.radius || tuningDefaults.ballRadius;
        const now = readRoomSeconds(world);
        const drawnFlight = readDrawn();
        const drawn =
            drawnFlight?.position ?? ball.get(TransformTrait)?.position;
        //  A dead ball after a point plays no part: no guides and no
        //  trail, and a point's effect may take it from view.
        const isDead = readTrait(ball, RallyTrait)?.phase === RallyPhase.Dead;
        const isHidden = isPageBallHidden(world, ball);
        const shadow = shadowRef.current;
        const shadowMaterial = shadowMaterialRef.current;
        if (shadow) shadow.visible = !isHidden;
        //  What rides on the ball goes with it: its flame, rim, sparks and
        //  trail.
        const attached = attachedRef.current;
        if (attached) attached.visible = !isHidden;
        if (shadow && shadowMaterial && drawn) {
            const height = Math.max(drawn.y - radius, 0);
            shadow.position.set(drawn.x, markLift, drawn.z);
            shadow.scale.setScalar(
                radius * shadowSize * (1 + height * shadowSpread),
            );
            shadowMaterial.opacity = shadowOpacity / (1 + height * shadowFade);
        }
        const tuning = readTuning(world);
        //  The tuning's switch, or the player's landing guide in practice.
        const isMarked =
            (tuning.landingMarker === 1 ||
                isLandingGuideShown(
                    world,
                    useControlSettings.getState().isPracticeLandingGuide,
                )) &&
            !isDead;
        const isArced = tuning.flightArc === 1 && !isDead;
        //  The flight is sampled only as far as a shown guide reads it.
        const path =
            isMarked || isArced
                ? readPathAhead(
                      (seconds) => sampleFlight(world, ball, seconds),
                      now,
                      {
                          stepSeconds: sampleSeconds,
                          horizonSeconds: isMarked
                              ? horizonSeconds
                              : arcSeconds,
                          arcSeconds: isArced ? arcSeconds : 0,
                      },
                  )
                : noPath;
        writeLine(arc, path.arc);
        arc.visible = path.arc.length > 1;
        const landing = isMarked ? path.landing : null;
        const { landingSeconds } = path;
        marker.footprint.visible = landing !== null;
        marker.approach.visible = landing !== null;
        if (landing) {
            const side = findSideAt(landing.x);
            if (side !== markerSideRef.current) {
                markerSideRef.current = side;
                writeSideGlow(
                    marker.footprint.material.color,
                    side,
                    markerGlow.footprint,
                    markerGlow.heat,
                );
                writeSideGlow(
                    marker.approach.material.color,
                    side,
                    markerGlow.approach,
                    markerGlow.heat,
                );
            }
            //  The approach ring closes on the footprint as the landing
            //  nears, so its gap reads the time left.
            const left = Math.min(
                Math.max((landingSeconds ?? now) - now, 0) / approachSeconds,
                1,
            );
            const footprintSize = radius * 2 * footprintScale;
            for (const mesh of [marker.footprint, marker.approach])
                mesh.position.set(landing.x, markLift, landing.z);
            marker.footprint.scale.setScalar(footprintSize);
            marker.approach.scale.setScalar(
                footprintSize * (1 + (approachFar - 1) * left),
            );
            marker.approach.material.opacity = 1 - 0.5 * left;
        }
        const wall = wallRef.current;
        if (wall) {
            wall.visible = isMarked && path.wall !== null;
            if (path.wall) wall.position.copy(path.wall);
        }
        //  The bounces the drawn ball reached: each heard, and a landing
        //  on the sand throws its dust, but for a hidden ball's.
        for (const bounce of takeBounces(drawnFlight?.atSeconds)) {
            if (isHidden) continue;
            const isHeard = !readPrivateLeave(world).isOnMenu;
            if (isHeard) playBounce(bounce, bounce.at);
            if (bounce.surface !== BounceSurface.Sand) continue;
            if (throwDust(particles, bounce, radius, tuning, isLow)) {
                if (isHeard)
                    playThud(bounce.at, bounce.speed, tuning.landingHeavySpeed);
                landingRef.current.startedAt = state.clock.elapsedTime;
                landingRef.current.at.set(bounce.at.x, markLift, bounce.at.z);
            }
        }
        lightLanding(
            marker,
            landingRef.current,
            state.clock.elapsedTime,
            radius,
        );
        const drawnSeconds = drawnFlight?.atSeconds ?? readGameSeconds(world);
        const tickSeconds = 1 / readTickRate(world);
        const isPlaced = takeBallPlacement(
            placement,
            drawn
                ? {
                      entity: ball,
                      drawnAt: drawnAt.copy(drawn),
                      placedAtSeconds:
                          readTrait(ball, BallPlacementsTrait)?.atSeconds ??
                          noPlacements,
                      drawnAtSeconds: drawnSeconds,
                  }
                : null,
            tickSeconds,
        );
        //  Whether the flame burns, read afresh from the flight record, the
        //  look noted for its launch and the drawn moment.
        const flight = readTrait(ball, FlightTrait);
        const flame = readBallFlame(
            watch,
            ball,
            flight,
            scan,
            flyAt,
            { trailSpeed: tuning.ballTrailSpeed, tickSeconds },
            drawnSeconds,
        );
        stepHeldFlame(held, flame, {
            drawn,
            drawnSeconds,
            delta,
            isPlaced,
            isBetween: placement.isBallBetween,
        });
        drawFlame({
            ribbon,
            rim,
            held,
            points: flamePoints,
            drawn,
            flight,
            radius,
            isLow,
            camera: state.camera,
        });
        shedSparks(sparksRef.current, sparkMount, held, {
            drawn,
            isOnFlight: !!drawn && !isHidden && isRimOnFlight(held, flight),
            radius,
            isLow,
        });
        //  The ball's own trail, by its speed at the drawn moment, in the
        //  colour of the side whose touch it flies on.
        const flown = flyAt(drawnSeconds);
        const launchSide = readLaunchSide(watch, ball, flight);
        stepBallTrail(
            trail,
            {
                drawn,
                drawnSeconds,
                delta,
                isPlaced,
                isBetween: placement.isBallBetween,
                flight,
                speed: flown ? flown.velocity.length() : 0,
                side: isDead
                    ? null
                    : launchSide === undefined
                      ? readHitterSide(
                            readTrait(ball, RallyTrait)?.lastToucher ?? null,
                        )
                      : launchSide,
            },
            {
                from: tuning.ballSpeedTrailFrom,
                whole: tuning.ballSpeedTrailWhole,
            },
        );
        drawBallTrail({
            ribbon: trailRibbon,
            trail,
            points: trailPoints,
            radius,
            isLow,
            camera: state.camera,
        });
    });
    return (
        <>
            <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[2, 2]} />
                <meshBasicMaterial
                    ref={shadowMaterialRef}
                    color="#000000"
                    alphaMap={readBlob()}
                    transparent
                    opacity={shadowOpacity}
                    depthWrite={false}
                />
            </mesh>
            <primitive object={marker.footprint} />
            <primitive object={marker.approach} />
            <mesh ref={wallRef} visible={false}>
                <sphereGeometry args={[wallDotRadius, 16, 8]} />
                <meshBasicMaterial color={markColor} />
            </mesh>
            <primitive object={arc} />
            <group ref={attachedRef}>
                <primitive object={ribbon.mesh} />
                <primitive object={rim.mesh} />
                <primitive object={trailRibbon.mesh} />
                <primitive object={sparkMount} />
            </group>
            <primitive object={marker.landingTouchdown} />
            <primitive object={marker.landingFlash} />
            <primitive object={marker.landingRing} />
        </>
    );
}

/** Throws the dust of the ball's landing, `bounce`, on the sand: none for
 *  a light one, a low fan for a medium one, and a wider fan with a ring of
 *  sand for a heavy one. A heavy landing lights the sand and sounds
 *  a dry thud too. */
function throwDust(
    particles: ParticleSpawner,
    bounce: HeardBounce,
    radius: number,
    tuning: Readonly<Tuning>,
    isLow: boolean,
) {
    const tier = readLandingTier(bounce.speed, tuning);
    if (tier === HitTier.Light) return false;
    const at = dustAt.set(bounce.at.x, 0, bounce.at.z);
    const share = isLow ? dustLowShare : 1;
    const isHeavy = tier === HitTier.Heavy;
    const fan = isHeavy ? dustFan.heavy : dustFan.medium;
    particles.spawn(readSandKick(), {
        at,
        count: Math.round(fan.count * share),
        scale: (radius / tuningDefaults.ballRadius) * fan.scale,
    });
    if (!isHeavy) return false;
    particles.spawn(readStrikeRing(), {
        at,
        count: Math.round(dustRingCount * share),
        scale: radius / tuningDefaults.ballRadius,
    });
    return true;
}

/** Draws a heavy landing's light on the sand `elapsed` seconds into the
 *  frame clock, from `landing`: a white touchdown under the ball, then a
 *  brief flash and a low ring running out, each gone in its seconds. */
function lightLanding(
    cards: { landingTouchdown: Mesh; landingFlash: Mesh; landingRing: Mesh },
    landing: { startedAt: number; at: Vector3 },
    elapsed: number,
    radius: number,
) {
    const age = elapsed - landing.startedAt;
    for (const [card, look] of [
        [cards.landingTouchdown, landingTouchdown],
        [cards.landingFlash, landingFlash],
        [cards.landingRing, landingRing],
    ] as const) {
        const share = age / look.seconds;
        card.visible = share >= 0 && share < 1;
        if (!card.visible) continue;
        //  Out fast, then slowing: a shock's ease.
        const eased = 1 - (1 - share) ** 3;
        card.position.copy(landing.at);
        card.scale.setScalar(
            radius * MathUtils.lerp(look.swell.from, look.swell.to, eased),
        );
        const material = card.material as MeshBasicMaterial;
        material.color.copy(look.color);
        material.opacity = 1 - share * share;
    }
}

/** Draws the rim and the tail `held` keeps on the ball drawn at `drawn`,
 *  with the heat, the tier and the side of the hit that lit them. */
function drawFlame({
    ribbon,
    rim,
    held,
    points,
    drawn,
    flight,
    radius,
    isLow,
    camera,
}: {
    ribbon: FlameRibbon;
    rim: BallRim;
    held: HeldFlame;
    points: Vector3[];
    drawn: Vector3Like | undefined;
    /** The flight the ball flies now, which the rim follows only where it
     *  is the one the glow burned on. */
    flight: FlameRecord | undefined;
    radius: number;
    isLow: boolean;
    camera: Camera;
}) {
    const isShown = held.opacity > 0;
    const isOnFlight = !!drawn && isRimOnFlight(held, flight);
    ribbon.mesh.visible = isShown;
    rim.mesh.visible = isOnFlight;
    if (!isShown) return;
    const glow = readFlightGlow(held.heat, held.tier);
    const { seconds, count } = readFlameLook(isLow);
    const laid = sampleFlame(
        held.track,
        {
            seconds,
            maxLength: radius * 2 * glow.tailWidths,
            count,
            since: held.since,
            until: held.until,
        },
        points,
    );
    const ballShare = writeFlameRibbon(ribbon, points, laid, camera.position, {
        radius,
        halfWidth: radius * tailWidth,
    });
    writeHitGlow(ribbon.look.tint.value, held.side, 1, glow.pale);
    writeRimHue(rim.look.tint.value, held.side, noSideGlow).lerp(
        white,
        glow.pale,
    );
    for (const look of [ribbon.look, rim.look]) {
        look.opacity.value = held.opacity;
        look.brightness.value = glow.brightness;
    }
    ribbon.look.ballShare.value = ballShare;
    if (!drawn || !isOnFlight) return;
    rim.look.scale.value = glow.rimScale;
    rim.mesh.position.copy(drawn);
    rim.mesh.scale.setScalar(radius * glow.rimScale);
}

/** Draws the ball's own trail that `trail` keeps, thin and tapered from
 *  behind the ball, in its side's colour lifted a little toward white. */
function drawBallTrail({
    ribbon,
    trail,
    points,
    radius,
    isLow,
    camera,
}: {
    ribbon: FlameRibbon;
    trail: BallTrail;
    points: Vector3[];
    radius: number;
    isLow: boolean;
    camera: Camera;
}) {
    ribbon.mesh.visible = trail.opacity > 0 && trail.side !== null;
    if (!ribbon.mesh.visible) return;
    const laid = sampleFlame(
        trail.track,
        {
            seconds: ballTrailLook.seconds,
            maxLength: readBallTrailLength(radius, trail.opacity),
            count: readFlameLook(isLow).count,
        },
        points,
    );
    ribbon.look.ballShare.value = writeFlameRibbon(
        ribbon,
        points,
        laid,
        camera.position,
        { radius, halfWidth: radius * ballTrailLook.halfWidth },
    );
    writeRimHue(ribbon.look.tint.value, trail.side, noSideGlow).lerp(
        white,
        trailPale,
    );
    ribbon.look.opacity.value = trail.opacity * trailOpacity;
    ribbon.look.brightness.value = trailBrightness;
}

/** Sheds the lit ball's sparks from `mount` on the ball drawn at
 *  `options.drawn`, at the rate of the glow `held` keeps, eased out with
 *  it, in the hitting side's colour, and none while no glow burns on the
 *  flight the ball flies. */
function shedSparks(
    sparks: {
        handle: ParticleHandle;
        side: Side | null | undefined;
        pale: number;
        radius: number;
    } | null,
    mount: Object3D,
    held: HeldFlame,
    options: {
        drawn: Vector3Like | undefined;
        isOnFlight: boolean;
        radius: number;
        isLow: boolean;
    },
) {
    if (!sparks) return;
    const { drawn, isOnFlight, radius, isLow } = options;
    if (!drawn || !isOnFlight || held.opacity <= 0) {
        sparks.handle.setRateMultiplier(0);
        return;
    }
    mount.position.copy(drawn);
    const glow = readFlightGlow(held.heat, held.tier);
    if (sparks.side !== held.side || sparks.pale !== glow.pale) {
        sparks.side = held.side;
        sparks.pale = glow.pale;
        sparks.handle.setColor(
            writeHitGlow(
                sparkColor,
                held.side,
                flightSparkGlow.brightness,
                readPaler(flightSparkGlow.heat, glow.pale),
            ),
        );
    }
    if (sparks.radius !== radius) {
        sparks.radius = radius;
        sparks.handle.setScale(radius);
    }
    sparks.handle.setRateMultiplier(
        glow.sparks * held.opacity * (isLow ? flightSparkLowShare : 1),
    );
}

//  Scratch, written in place each frame.
const sparkColor = new Color();
const sight = new Vector3();
const touchLine = new Vector3();
const ringFacing = new Vector3();
const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const setterPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const cardFacing = new Vector3(0, 0, 1);
const glintAt = new Vector3();

/** The flash at each hit, by the hit's tier: a soft puff for a light
 *  touch, and for a harder hit a flash of light where the car met the
 *  ball, a white-hot core in a faint halo of the hitter's side's colour,
 *  with glints flying out every way, sparks along the ball's new heading,
 *  the light it throws on the sand and the car, and one ring in the air
 *  there for a heavy one. A set adds a column of light in its tier's
 *  colour from where it caught the ball up to the rising ball. Each stays
 *  where the blow was struck as the ball leaves it. On the hitter's
 *  page it plays at once from its own guess, and only as a small, dim cue
 *  where another car could take the ball. On every page it plays in full
 *  from the room's event, once for each hit, as `hitFlashes.ts` decides.
 *  What it hears goes through `watch`, which also notes each hit's look for
 *  the flight's rim and tail. It starts a heavy hit's accents. */
function HitFlash({
    watch,
    presses,
}: {
    watch: HitWatch;
    presses: SetPresses;
}) {
    const world = useWorld();
    const particles = useParticles();
    const isLow = isLowQuality(useActiveQualityLevel());
    const [flash, core, ring, column] = useMemo(
        () =>
            [
                createContactCard(readGlow()),
                createContactCard(readHotCore()),
                createHitRingCard(),
                createSetLiftCard(),
            ] as const,
        [],
    );
    useEffect(
        () => () => {
            for (const card of [flash, core, ring, column]) {
                card.geometry.dispose();
                card.material.dispose();
            }
        },
        [column, core, flash, ring],
    );
    /** Rumbles the pad for `hit` on `ball` once, from the page's guess or
     *  the room's word, whichever comes first, where the hit is the
     *  player's own on the court's ball now: never a replaced ball's. A
     *  set's press pulses the reach's bands on the same once. */
    const rumble = (ball: Entity, hit: FlashedHit) => {
        if (
            ball !== findBall(world) ||
            !takeRumble(watch.rumbled, ball, hit, readLocalCar(world))
        )
            return;
        const setTier = readSetTier(hit.setTier);
        if (setTier) noteSetPress(presses, { car: hit.car, tier: setTier });
        const event = readHitRumble(readHitLook(hit, readTuning(world)).tier);
        if (event) playRumble(event);
    };
    /** The contact playing: its look, whether it is the dim cue, the ball
     *  the car met, the launch it made, where the ball's centre stood at
     *  the blow and where on the ball, from its centre, the car met it, how
     *  the ring faces, and for a set its tier and its column's foot. */
    const touch = useMemo(
        () => ({
            look: readContactLook(HitTier.Medium, 0, false),
            isDim: false,
            ball: null as Entity | null,
            car: null as Entity | null,
            launch: 0,
            at: new Vector3(),
            place: new Vector3(),
            ringFacing: new Quaternion(),
            hasRing: false,
            setTier: null as SetTier | null,
            foot: new Vector3(),
        }),
        [],
    );
    const clockRef = useRef<FlashClock | null>(null);
    const clock = (clockRef.current ??= createFlashClock());
    const lightRef = useRef<PointLightObject>(null);
    /** Starts the burst at `ball` for `hit`, the full one or the dim cue,
     *  at the launch the hit made, as `findHitAnchor` places it, and sounds
     *  it. */
    const play = (ball: Entity, hit: FlashedHit, isDim: boolean) => {
        const anchor = findHitAnchor({
            hit: { launch: hit.launch },
            log: readLaunchLog(watch.logs, ball),
            ballAt: ball.get(TransformTrait)?.position,
        });
        playHit(world, hit, { isCue: isDim, at: anchor?.at });
        const playing = readPlayingContact(
            clock,
            touch.ball === null
                ? null
                : {
                      ball: touch.ball,
                      launch: touch.launch,
                      car: touch.car,
                      seconds: readTouchSeconds(touch),
                  },
            (contact) =>
                isContactOwned(
                    watch,
                    contact.ball,
                    readTrait(contact.ball, FlightTrait),
                    contact,
                ),
        );
        if (!anchor || !isOverContact(playing, ball, hit.launch)) return;
        const { at, heading } = anchor;
        const tuning = readTuning(world);
        const { tier } = readHitLook(hit, tuning);
        const side = readHitterSide(hit.car);
        const radius = ball.get(BallTrait)?.radius || tuningDefaults.ballRadius;
        touch.isDim = isDim;
        touch.look = readContactLook(
            tier,
            readTierShare(measureStrength(hit), tuning),
            isLow,
            tuning.hitEffectLife,
        );
        startFlash(clock);
        const hitter = hit.car?.get(CarTrait);
        const pose = hit.car?.get(TransformTrait);
        //  In the ball's middle the ball would hide it.
        placeTouch(
            {
                at,
                radius,
                hitter:
                    hitter && pose
                        ? {
                              position: pose.position,
                              rotation: hitter.rotation,
                              velocity: hitter.velocity,
                          }
                        : undefined,
                heading,
                isSet: hit.setTier !== "",
            },
            touch.place,
        );
        touch.place.sub(at);
        touch.at.copy(at);
        touch.ball = ball;
        touch.car = hit.car;
        touch.launch = hit.launch;
        touch.setTier = readCueTier(hit.setTier, isDim);
        touch.foot.copy(at);
        touch.foot.y -= radius;
        touch.hasRing = !isDim && touch.look.hasRing && heading !== null;
        if (isDim) {
            flash.material.color.setScalar(cueBrightness);
            return;
        }
        const { pale } = touch.look;
        if (touch.look.kind === ContactKind.Puff) {
            writeHitGlow(core.material.color, side, puffBrightness, pale);
            return;
        }
        lightRef.current?.color.copy(
            writeHitGlow(
                new Color(),
                side,
                1,
                readPaler(contactLight.heat, pale),
            ),
        );
        writeHitGlow(
            flash.material.color,
            side,
            touch.look.brightness,
            readPaler(haloHeat, pale),
        );
        core.material.color
            .copy(coreColor)
            .multiplyScalar(touch.look.coreBrightness);
        writeHitGlow(
            ring.material.color,
            side,
            airRing.brightness,
            airRing.heat,
        );
        if (touch.look.sparks > 0)
            particles.spawn(readHitSparks(), {
                at,
                direction: heading ?? undefined,
                color: writeHitGlow(
                    new Color(),
                    side,
                    hitSparkGlow.brightness,
                    readPaler(hitSparkGlow.heat, pale),
                ),
                count: touch.look.sparks,
            });
        if (touch.look.glints > 0)
            particles.spawn(readHitGlints(), {
                at: glintAt.addVectors(at, touch.place),
                color: writeHitGlow(
                    new Color(),
                    side,
                    glintGlow.brightness,
                    readPaler(glintGlow.heat, pale),
                ),
                count: touch.look.glints,
            });
        if (tier !== HitTier.Heavy || !heading) return;
        //  Square to the ball's flight, so it leaves through the ring.
        ringFacing.copy(heading).normalize();
        touch.ringFacing.setFromUnitVectors(cardFacing, ringFacing);
        const isOwn = hit.car !== null && hit.car === readLocalCar(world);
        if (isOwn) startCameraKick();
        if (isOwn && hit.car && tuning.hitPoseHoldSeconds > 0)
            startPoseHold(hit.car);
    };
    /** What the watch reads beside a hit on `ball` by `car`. */
    const readContext = (ball: Entity, car: Entity | null) => ({
        courtBall: findBall(world),
        flight: readTrait(ball, FlightTrait),
        tuning: readTuning(world),
        side: readHitterSide(car),
    });
    //  Each launch the room makes, in order, so a hit's late word finds
    //  its own.
    useEvent(FlightLaunchedEvent, ({ record, entity }) => {
        if (entity !== null && entity !== undefined)
            watchRoomLaunch(watch, entity, record);
    });
    useEvent(BallHitEvent, ({ record, entity }) => {
        if (entity === null || entity === undefined) return;
        rumble(entity, record);
        if (
            watchRoomHit(watch, entity, record, readContext(entity, record.car))
        )
            play(entity, record, false);
        //  The room's word of the contact playing, as it confirms the
        //  page's guess: a set's column keeps its age in the room's tier.
        else reconcileSetTier(touch, entity, record);
    });
    const cars = useQuery(CarTrait, TransformTrait);
    useFrame((state, delta) => {
        const courtBall = findBall(world);
        const guess = readGuess(world);
        if (guess) {
            const kind = watchGuess(watch, guess.ball, guess.hit, {
                ...readContext(guess.ball, guess.hit.car),
                isContested: () =>
                    isContested(
                        guess.ball,
                        guess.hit,
                        cars,
                        readLauncher(
                            watch.history,
                            guess.ball,
                            guess.hit.fromLaunch,
                        ),
                    ),
            });
            if (kind !== FlashKind.None) {
                play(guess.ball, guess.hit, kind === FlashKind.Cue);
                rumble(guess.ball, guess.hit);
            }
        }
        const age = tickFlash(clock, delta);
        const radius =
            courtBall?.get(BallTrait)?.radius || tuningDefaults.ballRadius;
        const { isDim, look } = touch;
        const isPuff = !isDim && look.kind === ContactKind.Puff;
        //  A light touch's puff rides on the ball it lifts. A burst stays
        //  where the blow was struck. Each is over once the ball flies a
        //  flight the hit did not make, as a drill's reset or a refused
        //  guess's replacement: it is the hit's and not the ball's.
        const isOwned =
            touch.ball !== null &&
            isContactOwned(
                watch,
                touch.ball,
                readTrait(touch.ball, FlightTrait),
                touch,
            );
        const isBallHidden =
            touch.ball !== null && isPageBallHidden(world, touch.ball);
        const isPlaying =
            age <
                Math.max(look.seconds, touch.hasRing ? look.ringSeconds : 0) &&
            isOwned &&
            isContactPartShown(
                isPuff ? ContactPart.Puff : ContactPart.Burst,
                isBallHidden,
            ) &&
            touch.ball !== null &&
            !!readDrawnPose(world, touch.ball, ballPose);
        const centre = isPuff ? ballPose.position : touch.at;
        if (isPlaying) {
            //  On the line of sight to the touch, as near as the ball's near
            //  side: deeper, the round ball would cut a ring out of the flat
            //  card. The car's rear is nearer still and covers it.
            flash.position.addVectors(centre, touch.place);
            state.camera.getWorldDirection(sight);
            touchLine.subVectors(flash.position, state.camera.position);
            const depth = touchLine.dot(sight);
            const nearest = depth - sight.dot(touch.place) - radius;
            if (depth > 0)
                flash.position
                    .copy(state.camera.position)
                    .addScaledVector(
                        touchLine,
                        MathUtils.clamp(nearest / depth, 0.2, 1),
                    );
        }
        //  A camera inside the hit, as the ball cam can stand at a serve,
        //  would look through the burst: it fades out as the camera nears.
        const nearness = readNearness(
            state.camera.position.distanceTo(flash.position),
            radius,
        );
        const flashShare = age / look.seconds;
        flash.visible = isPlaying && !isPuff && flashShare < 1;
        if (flash.visible) {
            const width = isDim
                ? cueSwell * radius
                : look.widths *
                  2 *
                  radius *
                  MathUtils.lerp(
                      haloSwell.from,
                      haloSwell.to,
                      Math.sqrt(flashShare),
                  );
            flash.scale.setScalar(width);
            flash.quaternion.copy(state.camera.quaternion);
            //  The dim cue is small and never crosses the lens, so it keeps
            //  showing however near the camera stands. Bright, then out.
            flash.material.opacity = isDim
                ? 0.6 * (1 - flashShare) ** 2
                : (1 - flashShare) ** 2 * nearness;
        }
        //  The burst's white-hot core, or a light touch's whole puff.
        const coreLife = isPuff ? look.seconds : look.coreSeconds;
        core.visible = isPlaying && !isDim && age < coreLife;
        if (core.visible) {
            const share = age / coreLife;
            core.position.copy(flash.position);
            core.quaternion.copy(state.camera.quaternion);
            core.scale.setScalar(
                radius *
                    (isPuff
                        ? puffSwellFrom + (look.widths - puffSwellFrom) * share
                        : look.coreWidths * 2),
            );
            core.material.opacity =
                (isPuff ? puffOpacity * (1 - share) ** 2 : 1 - share ** 3) *
                nearness;
        }
        //  The contact's light on the sand and the car, from where the car
        //  met the ball, gone in its seconds.
        const light = lightRef.current;
        if (light) {
            const lightShare = age / look.lightSeconds;
            const isLit = !isDim && lightShare < 1 && isOwned;
            light.intensity = isLit ? look.light * (1 - lightShare) ** 2 : 0;
            if (isLit) light.position.addVectors(touch.at, touch.place);
        }
        //  The ring stays in the air where the blow was struck as the ball
        //  leaves through it, opening and gone in its seconds.
        const ringShare = age / look.ringSeconds;
        ring.visible = isPlaying && touch.hasRing && ringShare < 1;
        if (ring.visible) {
            ring.position.copy(touch.at);
            ring.quaternion.copy(touch.ringFacing);
            ring.scale.setScalar(
                radius *
                    MathUtils.lerp(
                        airRing.swell.from,
                        airRing.swell.to,
                        1 - (1 - ringShare) ** 3,
                    ),
            );
            ring.material.opacity =
                (1 - ringShare) ** 1.5 *
                readNearness(
                    state.camera.position.distanceTo(touch.at),
                    radius,
                );
        }
        //  A set's column of light from the setter's drawn roof up to the
        //  drawn ball, in the set's tier, gone with the contact. With no
        //  setter drawn, it stands on the ball's foot at the launch.
        const lift = readColumnShape(touch, age, isOwned);
        const liftLog = touch.ball && watch.logs.get(touch.ball);
        const liftRadius = touch.ball?.get(BallTrait)?.radius || radius;
        if (lift && touch.car && readDrawnPose(world, touch.car, setterPose))
            writeSetterRoof(
                touch.foot,
                setterPose,
                touch.car.get(CarTrait)?.rotation,
                readCarBox(),
            );
        else if (lift && touch.ball && liftLog)
            placeColumnFoot(touch.foot, liftLog, touch.launch, liftRadius);
        column.visible =
            !!lift &&
            !!touch.setTier &&
            isContactPartShown(ContactPart.Column, isBallHidden) &&
            touch.ball !== null &&
            !!readDrawnPose(world, touch.ball, ballPose) &&
            placeColumn(
                column,
                {
                    start: touch.foot,
                    ball: ballPose.position,
                    radius: liftRadius,
                    eye: state.camera.position,
                },
                lift,
            );
        if (column.visible && lift && touch.setTier)
            column.material.color
                .set(setTierColors[touch.setTier])
                .multiplyScalar(setLift.brightness * lift.opacity);
    });
    return (
        <>
            <primitive object={flash} />
            <primitive object={core} />
            <primitive object={ring} />
            <primitive object={column} />
            <PointLight
                ref={lightRef}
                intensity={0}
                distance={contactLight.distance}
                decay={contactLight.decay}
                priority={1}
            />
        </>
    );
}

/** The seconds the contact `touch` draws for: its burst, its ring, its
 *  light and a set's column, whichever lasts longest. */
function readTouchSeconds(touch: {
    look: ContactLook;
    hasRing: boolean;
    isDim: boolean;
    setTier: SetTier | null;
}) {
    return Math.max(
        touch.look.seconds,
        touch.hasRing ? touch.look.ringSeconds : 0,
        touch.look.light > 0 ? touch.look.lightSeconds : 0,
        touch.setTier && !touch.isDim ? setLift.seconds : 0,
    );
}

/** How whole a flash is with the camera `distance` metres from it: none
 *  inside `clearRadii.from` of the ball's radii, whole past `to`. */
function readNearness(distance: number, radius: number) {
    return MathUtils.clamp(
        (distance - radius * clearRadii.from) /
            (radius * (clearRadii.to - clearRadii.from)),
        0,
        1,
    );
}

/** The page's last guess with the ball it hit, or null. */
function readGuess(world: World) {
    const hit = readLocalHitGuess(world);
    const ball = readLocalHitGuessBall(world);
    return hit && ball ? { hit, ball } : null;
}

/** What the ball draws beside its own view: each ball's marks, the hit
 *  flash with a set's column of light, and the set's reach around the
 *  player's own car. */
export function BallViews() {
    const world = useWorld();
    const balls = useQuery(BallTrait);
    //  The guess on the page at mount is old.
    const watchRef = useRef<HitWatch | null>(null);
    const watch = (watchRef.current ??= createHitWatch(readGuess(world)));
    const pressesRef = useRef<SetPresses | null>(null);
    const presses = (pressesRef.current ??= createSetPresses());
    return (
        <>
            {balls.map((ball) => (
                <BallMarks key={String(ball)} ball={ball} watch={watch} />
            ))}
            <HitFlash watch={watch} presses={presses} />
            <SetRing presses={presses} />
            <SetRangeView />
        </>
    );
}
