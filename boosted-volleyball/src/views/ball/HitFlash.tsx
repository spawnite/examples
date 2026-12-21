import {
    FlightLaunchedEvent,
    FlightTrait,
    PointLight,
    readDrawnPose,
    readTrait,
    TransformTrait,
    useActiveQualityLevel,
    useEvent,
    useParticles,
    useQuery,
    useWorld,
    type DrawnPose,
    type Entity,
    type PointLightObject,
    type World,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, MathUtils, Quaternion, Vector3 } from "three";
import { BallTrait, findBall } from "../../ball/ball";
import {
    BallHitEvent,
    readLocalHitGuess,
    readLocalHitGuessBall,
} from "../../ball/hits";
import { HitTier, measureStrength, readTierShare } from "../../ball/hitTier";
import { readCarBox } from "../../ball/contact";
import type { SetTier } from "../../ball/set";
import { CarTrait, readLocalCar } from "../../car/car";
import { playHit } from "../../sound/courtSounds";
import { tuningDefaults } from "../../tuning/defaults";
import { readTuning } from "../../tuning/tuning";
import { readHitGlints, readHitSparks } from "../effects/courtEffects";
import { isLowQuality } from "../effects/effectLook";
import { readGlow, readHotCore } from "../effects/effectSprites";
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
    readContactLook,
    readHitRumble,
} from "./hitLook";
import { playRumble } from "./padRumble";
import {
    isContactOwned,
    isContested,
    readHitLook,
    readHitterSide,
    watchGuess,
    watchRoomHit,
    watchRoomLaunch,
    type FlashedHit,
    type HitWatch,
} from "./hitWatch";
import {
    ContactPart,
    isContactPartShown,
    isPageBallHidden,
} from "../effects/pointBall";
import {
    createSetLiftCard,
    placeColumn,
    writeSetterRoof,
} from "../set/setColumn";
import {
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
import { writeHitGlow, readPaler } from "./hitGlow";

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
export function HitFlash({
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
export function readGuess(world: World) {
    const hit = readLocalHitGuess(world);
    const ball = readLocalHitGuessBall(world);
    return hit && ball ? { hit, ball } : null;
}
