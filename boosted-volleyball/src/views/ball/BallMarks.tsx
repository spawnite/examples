import {
    FlightTrait,
    readFlight,
    readGameSeconds,
    readRoomSeconds,
    readTickRate,
    readTrait,
    TransformTrait,
    useActiveQualityLevel,
    useDrawnFlight,
    useParticles,
    useWorld,
    type Entity,
    type ParticleHandle,
    type ParticleSpawner,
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
    RallyPhase,
    RallyTrait,
} from "../../ball/ball";
import { HitTier } from "../../ball/hitTier";
import { readPathAhead, type PathAhead } from "../../ball/landing";
import { findSideAt, Side } from "../../rules/sides";
import { BounceSurface, type HeardBounce } from "../../sound/bounce";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { playBounce, playThud } from "../../sound/courtSounds";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";
import { readTuning } from "../../tuning/tuning";
import { isLandingGuideShown } from "../../practice/landingGuide";
import { useControlSettings } from "../../settings/controlSettings";
import {
    readFlightSparks,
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
import { readBlob, readGlow, readRing } from "../effects/effectSprites";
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
import {
    landingLight,
    landingMarkerScale,
    readFlightGlow,
    readLandingTier,
} from "./hitLook";
import {
    createFlameScan,
    readBallFlame,
    readHitterSide,
    readLaunchSide,
    type FlameRecord,
    type FlameScan,
    type HitWatch,
} from "./hitWatch";
import { isPageBallHidden } from "../effects/pointBall";
import { useBallBounces } from "./useBallBounces";
import { noSideGlow, writeHitGlow, white, readPaler } from "./hitGlow";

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
/** A lit ball's sparks: their brightness and lift toward white, and Low's
 *  share of their rate. */
const flightSparkGlow = { brightness: 3, heat: 0.15 };
const flightSparkLowShare = 0.5;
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

/** One ball's shadow, landing marker, wall dot, rim and tail, bounces and
 *  the dust and light its landings throw. */
export function BallMarks({ ball, watch }: { ball: Entity; watch: HitWatch }) {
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
