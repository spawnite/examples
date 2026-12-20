import { createPortal, useThree } from "@react-three/fiber";
import {
    useActiveQualityLevel,
    useParticles,
    type ParticleBurst,
    type ParticleHandle,
} from "@spawnite/engine";
import { useEffect, useImperativeHandle, useMemo, type Ref } from "react";
import { MathUtils, Object3D, Vector3, type Quaternion } from "three";
import {
    makeSurfaceHit,
    measureShell,
    SurfaceTag,
    type ArenaSurface,
} from "../../arena/surface";
import { traceWheel, wheels, type CarCourt } from "../../car/sprung";
import type { CarMotion, MotionCar } from "../car/carMotion";
import {
    jumpDust,
    liftWashDust,
    readDustLift,
    readJumpDust,
    readLiftWashDust,
    readSandKick,
    readStrikeRing,
    readTyreDust,
    readWheelGrit,
    readWheelSpray,
    tyreDust,
} from "../effects/courtEffects";
import { isLowQuality } from "../effects/effectLook";
import {
    createTrackRibbon,
    liftTrack,
    pressTrack,
    trackNow,
    trackSeconds,
    type TyrePress,
} from "./tyreTracks";

//  The sand's answer to one sprung car: a track under each rear tyre, sand
//  thrown off them as they push, brake or slide, a puff where the car jumps,
//  sand out from under each tyre as it lands, the lift's wash blown out
//  under a car low over it, and a ring under a flip that strikes the
//  ball. The car's view moves it each frame, after its own
//  motion.

/** The spray's rate moves in steps of this, so a steady one is set once. */
const sprayStep = 0.1;
/** How far up from the floor the spray leaves, radians. */
const sprayRise = 0.45;
/** The share of the sand's counts Low draws. */
const lowShare = 0.45;
/** How high over the floor a flip's strike, and a flip's firing, still blow
 *  the sand under it, metres. */
const strikeReach = 3.5;
const flipReach = 2.2;
/** How far ahead of a flipping car its sand is blown, in seconds of its
 *  flight: the chase camera looks over the floor right under it. */
const strikeAhead = 0.24;
/** A landing slower than this lifts no sand, m/s, and the most it counts. */
const leastLanding = 1.5;
const mostLanding = 10;
/** The dust each tyre throws at the least and the most landing: puffs, and
 *  the ring's size. A landing's dust leaves from round the tyres that take
 *  it, low along the floor, from tight at a soft landing to about a metre
 *  out at a hard one, so the chase camera sees it past the rear tyres, with
 *  no flash: the springs' squeeze carries the weight. */
const tyrePuffs = { least: 3, most: 7 };
const tyreScale = { least: 0.25, most: 0.95 };
/** How long after a touchdown a tyre that comes down still throws the
 *  landing's sand, seconds: the second axle of a car that lands on one. */
export const landingWindow = 0.2;
/** A rolling tyre's track, and how much more a slide presses. */
const rollingTrack = 0.5;

/** A jet's nozzle and the way it points, a unit vector. */
export interface LiftJet {
    origin: Readonly<Vector3>;
    direction: Readonly<Vector3>;
}

/** What the sand reads of a car each frame. */
export interface CarSandFrame {
    car: MotionCar;
    motion: CarMotion;
    /** The car's drawn place and attitude. */
    place: Readonly<Vector3>;
    attitude: Readonly<Quaternion>;
    /** The hubs in the car's frame, front left, front right, rear left and
     *  rear right. */
    hubs: readonly { readonly x: number; readonly z: number }[];
    /** The court the car drives on: its sand ends where the floor curves
     *  up into a wall. None before any car there has stepped. */
    court: Readonly<CarCourt> | null;
    /** Where the lift's jet leaves its nozzle and which way, in the world,
     *  while the car's lift is drawn, else null. */
    liftJet: Readonly<LiftJet> | null;
    /** The sand's amount, a strike's and the tracks' seconds, from the
     *  tuning. */
    amount: number;
    strike: number;
    trackSeconds: number;
    /** Seconds of play, and since the last frame. */
    seconds: number;
    frameSeconds: number;
}

/** Moves one car's sand on by a frame. */
export interface CarSandHandle {
    update: (frame: CarSandFrame) => void;
}

//  Scratch, written in place.
const hub = new Vector3();
const floorAt = { x: 0, y: 0, z: 0 };
const floorHit = makeSurfaceHit();
const roll = new Vector3();
const contact = { point: new Vector3(), normal: new Vector3() };
const press: TyrePress = {
    x: 0,
    z: 0,
    moveX: 0,
    moveZ: -1,
    rollX: 0,
    rollZ: -1,
    strength: 0,
    seconds: 0,
};
const burst: ParticleBurst & { count: number; at: Vector3; scale: number } = {
    at: new Vector3(),
    count: 0,
    scale: 1,
};

/** One rear tyre's place on the floor, with the mount its spray leaves
 *  from. */
function createFoot() {
    const foot = new Object3D();
    const mount = new Object3D();
    mount.rotation.x = -sprayRise;
    foot.add(mount);
    return { foot, mount };
}

/** Whether the court's floor is flat sand at `x`, `z`. */
function isSandAt(surface: ArenaSurface | undefined, x: number, z: number) {
    if (!surface) return false;
    floorAt.x = x;
    floorAt.z = z;
    return measureShell(surface, floorAt, floorHit).tag === SurfaceTag.Floor;
}

/** Writes into `into` the sand `aheadSeconds` of its flight past the
 *  car, or under the car where that is past the sand. Answers false where
 *  the car is past it too. */
export function placeBurst(
    { car, place, court }: Pick<CarSandFrame, "car" | "place" | "court">,
    aheadSeconds: number,
    into: Vector3,
) {
    for (const ahead of [aheadSeconds, 0]) {
        into.set(
            place.x + car.velocity.x * ahead,
            0.03,
            place.z + car.velocity.z * ahead,
        );
        if (isSandAt(court?.surface, into.x, into.z)) return true;
    }
    return false;
}

/** The sand each landing tyre throws at a touchdown of `speed`, m/s, at
 *  the sand's `amount`, or null where it throws none. */
export function readLandingDust(speed: number, amount: number) {
    if (speed <= leastLanding || amount <= 0) return null;
    const share =
        (Math.min(speed, mostLanding) - leastLanding) /
        (mostLanding - leastLanding);
    return {
        count: Math.round(
            amount * MathUtils.lerp(tyrePuffs.least, tyrePuffs.most, share),
        ),
        scale: MathUtils.lerp(tyreScale.least, tyreScale.most, share),
    };
}

/** A car's landing as its tyres come down: the touchdown's closing speed,
 *  m/s, the seconds since it, and which tyres have thrown its sand. */
export interface TyreLanding {
    speed: number;
    age: number;
    isThrown: boolean[];
}

/** A car that has not landed. */
export function createTyreLanding(): TyreLanding {
    return { speed: 0, age: Infinity, isThrown: [false, false, false, false] };
}

/** What a frame of a landing is stepped from. */
export interface TyreLandingStep {
    /** The touchdown's closing speed, m/s, on the frame of one, else 0. */
    touchdown: number;
    isTouching: readonly boolean[];
    frameSeconds: number;
}

/** Moves `landing` on by a frame and writes into `throws` which tyres throw
 *  its sand now: each tyre that comes down within `landingWindow` of the
 *  touchdown, with the other tyre on its axle, so both sides throw the
 *  same, until `markTyreThrown` marks it thrown. Answers the touchdown's
 *  closing speed. */
export function stepTyreLanding(
    landing: TyreLanding,
    { touchdown, isTouching, frameSeconds }: TyreLandingStep,
    throws: boolean[],
) {
    if (touchdown > 0) {
        landing.speed = touchdown;
        landing.age = 0;
        landing.isThrown.fill(false);
    } else landing.age += frameSeconds;
    for (let wheel = 0; wheel < throws.length; wheel++) {
        const isThrowing =
            landing.age < landingWindow &&
            //  The other tyre on its axle: wheels pair left and right.
            (isTouching[wheel] === true || isTouching[wheel ^ 1] === true) &&
            landing.isThrown[wheel] !== true;
        throws[wheel] = isThrowing;
    }
    return landing.speed;
}

/** Marks tyre `wheel` of `landing` as having thrown its sand, once its
 *  sand has a place, so a tyre that found none throws later in the
 *  window. */
export function markTyreThrown(landing: TyreLanding, wheel: number) {
    landing.isThrown[wheel] = true;
}

/** Writes into `into` where tyre `wheel` throws its landing's sand: where
 *  its trace from the car's pose meets the court, as the car's own step
 *  traces it, lifted off it by the dust's lift. Answers false where it
 *  meets nothing, or meets the curve, a wall or the roof rather than the
 *  flat sand. */
export function placeLandingTyre(
    {
        place,
        attitude,
        court,
    }: Pick<CarSandFrame, "place" | "attitude" | "court">,
    wheel: number,
    into: Vector3,
) {
    const traced = wheels[wheel];
    if (!court || !traced) return false;
    if (traceWheel({ rotation: attitude }, place, traced, court, contact) < 0)
        return false;
    if (
        measureShell(court.surface, contact.point, floorHit).tag !==
        SurfaceTag.Floor
    )
        return false;
    into.copy(contact.point).addScaledVector(contact.normal, tyreLift);
    return true;
}

/** How high over the floor a landing's dust and a jump's are thrown. */
const tyreLift = readDustLift(tyreDust);
const washLift = readDustLift(liftWashDust);
const jumpLift = readDustLift(jumpDust);
/** The puffs a jump's dust throws. */
const jumpPuffs = 18;

/** How high over the court the lift still blows its sand, metres, how
 *  often it throws a puff of it, seconds, and how many at the least
 *  height. The jet is 1 m long at full thrust, and its wash spreads past
 *  it. */
export const liftWashReach = 2.4;
const liftWashEvery = 0.06;
const liftWashMost = 6;
/** The steepest a jet can point and still blow the sand: its direction's
 *  downward share, about 60 degrees off straight down. */
const liftWashDown = 0.5;
/** The size of the wash's ring. */
const liftWashScale = 0.6;

/** The puffs the lift's wash throws each time, from a jet that meets the
 *  sand `reach` metres down it, at the sand's `amount`. */
export function readLiftWash(reach: number, amount: number) {
    if (reach >= liftWashReach || amount <= 0) return 0;
    const nearness = 1 - Math.max(reach, 0) / liftWashReach;
    return Math.round(liftWashMost * amount * nearness);
}

/** Writes into `into` where the lift's jet meets the flat sand, and
 *  answers how far down the jet that is, metres, or null where the jet
 *  points up or across, falls short of the sand within its reach, or
 *  meets the curve. */
export function findLiftWash(
    { liftJet, court }: Pick<CarSandFrame, "liftJet" | "court">,
    into: Vector3,
) {
    if (!liftJet) return null;
    const { origin, direction } = liftJet;
    if (direction.y > -liftWashDown) return null;
    const reach = Math.max(origin.y, 0) / -direction.y;
    if (reach >= liftWashReach) return null;
    into.copy(origin).addScaledVector(direction, reach);
    if (!isSandAt(court?.surface, into.x, into.z)) return null;
    into.y = 0.03;
    return reach;
}

/** The sand one car moves, mounted in the world. */
export function CarSand({ ref }: { ref: Ref<CarSandHandle> }) {
    const scene = useThree((state) => state.scene);
    const particles = useParticles();
    const low = isLowQuality(useActiveQualityLevel()) ? lowShare : 1;
    const tracks = useMemo(
        () => [createTrackRibbon(), createTrackRibbon()],
        [],
    );
    const feet = useMemo(() => [createFoot(), createFoot()], []);
    //  The sprays' own handles, so a rate that moves renders nothing.
    const sprays = useMemo<ParticleHandle[]>(() => [], []);
    useEffect(
        () => () => {
            for (const { mesh } of tracks) mesh.geometry.dispose();
        },
        [tracks],
    );
    useEffect(
        () => () => {
            for (const spray of sprays.splice(0)) spray.stop();
        },
        [sprays],
    );
    const handle = useMemo<CarSandHandle>(() => {
        //  Each foot's rate, unknown where a change of level rebuilds this
        //  over running sprays.
        const shown = [NaN, NaN];
        const setSpray = (side: number, rateMultiplier: number) => {
            if (rateMultiplier === shown[side]) return;
            //  Begun with the first sand, when the scene holds its effects.
            if (sprays.length === 0) {
                if (rateMultiplier === 0) return;
                for (const { mount } of feet)
                    for (const effect of [readWheelSpray(), readWheelGrit()])
                        sprays.push(
                            particles.follow(effect, mount, {
                                rateMultiplier: 0,
                            }),
                        );
            }
            shown[side] = rateMultiplier;
            //  Two sprays a foot, in the feet's order.
            sprays[side * 2]?.setRateMultiplier(rateMultiplier);
            sprays[side * 2 + 1]?.setRateMultiplier(rateMultiplier);
        };
        const kick = (
            frame: CarSandFrame,
            count: number,
            scale: number,
            effect = readSandKick(),
            aheadSeconds = 0,
        ) => {
            burst.count = Math.round(count * frame.amount * low);
            burst.scale = scale;
            if (burst.count > 0 && placeBurst(frame, aheadSeconds, burst.at))
                particles.spawn(effect, burst);
        };
        //  Seconds since the lift's wash last threw a puff.
        let washAge = Infinity;
        const landing = createTyreLanding();
        const throws = [false, false, false, false];
        const tyrePlaces = [0, 1, 2, 3].map(() => new Vector3());
        const tyrePlaced = [false, false, false, false];
        const tyreAxle: LandingAxle = {
            axle: 0,
            throws,
            places: tyrePlaces,
            placed: tyrePlaced,
        };
        return {
            update(frame) {
                const { car, motion, place, attitude, amount } = frame;
                const { seconds } = frame;
                const surface = frame.court?.surface;
                trackNow.value = seconds;
                trackSeconds.value = Math.max(frame.trackSeconds, 0.01);
                roll.set(0, 0, -1).applyQuaternion(attitude);
                const rollLength = Math.hypot(roll.x, roll.z) || 1;
                const speed = Math.hypot(car.velocity.x, car.velocity.z);
                press.rollX = roll.x / rollLength;
                press.rollZ = roll.z / rollLength;
                press.moveX =
                    speed > 0.3 ? car.velocity.x / speed : press.rollX;
                press.moveZ =
                    speed > 0.3 ? car.velocity.z / speed : press.rollZ;
                press.seconds = seconds;
                press.strength =
                    frame.trackSeconds > 0 && amount > 0
                        ? rollingTrack + (1 - rollingTrack) * motion.sand
                        : 0;
                const rate =
                    low *
                    sprayStep *
                    Math.round((motion.sand * amount) / sprayStep);
                for (let side = 0; side < 2; side++) {
                    const ribbon = tracks[side];
                    const foot = feet[side]?.foot;
                    const at = frame.hubs[side + 2];
                    if (!ribbon || !foot || !at) continue;
                    //  No mark joins where the car was to where it is put.
                    if (motion.isSetDown) liftTrack(ribbon);
                    hub.set(at.x, 0, at.z).applyQuaternion(attitude).add(place);
                    const isPressing =
                        motion.isOnSand &&
                        motion.isTouching[side + 2] === true &&
                        isSandAt(surface, hub.x, hub.z);
                    setSpray(side, isPressing ? rate : 0);
                    if (isPressing) {
                        press.x = hub.x;
                        press.z = hub.z;
                        pressTrack(ribbon, press);
                    } else liftTrack(ribbon);
                    ribbon.mesh.visible =
                        seconds - ribbon.laidAt < frame.trackSeconds;
                    //  The spray leaves from behind the tyre, back along its
                    //  roll and up, forward where the tyre pulls back.
                    foot.position.set(hub.x, 0.04, hub.z);
                    if (!motion.isOnSand) foot.position.y = hub.y;
                    foot.rotation.set(
                        0,
                        Math.atan2(-press.rollX, -press.rollZ) +
                            (motion.treadRear < -0.5 ? Math.PI : 0),
                        0,
                    );
                }
                if (motion.hasJumped && motion.isOverSand) {
                    burst.count = Math.round(jumpPuffs * amount * low);
                    burst.scale = 1;
                    if (burst.count > 0 && placeBurst(frame, 0, burst.at)) {
                        burst.at.y = jumpLift;
                        particles.spawn(readJumpDust(), burst);
                    }
                }
                if (motion.isSetDown) landing.age = Infinity;
                const dust = readLandingDust(
                    stepTyreLanding(
                        landing,
                        {
                            touchdown: motion.touchdown,
                            isTouching: motion.isTouching,
                            frameSeconds: frame.frameSeconds,
                        },
                        throws,
                    ),
                    amount,
                );
                //  Only while a tyre has sand to throw: the landing's speed
                //  stays after its window, when none has.
                if (dust && throws.includes(true))
                    for (const axle of axles) {
                        tyreAxle.axle = axle;
                        placeLandingAxle(frame, tyreAxle);
                        for (let wheel = axle; wheel <= (axle | 1); wheel++) {
                            const place = tyrePlaces[wheel];
                            if (!tyrePlaced[wheel] || !place) continue;
                            markTyreThrown(landing, wheel);
                            burst.at.copy(place);
                            //  Whole at Low: the landing's kick is a cue,
                            //  and a few puffs a tyre cost nothing.
                            burst.count = dust.count;
                            burst.scale = dust.scale;
                            if (burst.count > 0)
                                particles.spawn(readTyreDust(), burst);
                        }
                    }
                washAge += frame.frameSeconds;
                if (car.isLifting && washAge >= liftWashEvery) {
                    washAge = 0;
                    const reach = findLiftWash(frame, burst.at);
                    burst.count =
                        reach === null
                            ? 0
                            : Math.round(readLiftWash(reach, amount) * low);
                    burst.scale = liftWashScale;
                    burst.at.y = washLift;
                    if (burst.count > 0)
                        particles.spawn(readLiftWashDust(), burst);
                }
                if (motion.struck > 0 && place.y < strikeReach)
                    kick(
                        frame,
                        84 *
                            frame.strike *
                            motion.struck *
                            (1 - (0.6 * place.y) / strikeReach),
                        0.8 + 0.4 * motion.struck,
                        readStrikeRing(),
                        strikeAhead,
                    );
                //  A flip low over the sand blows it down and out.
                if (motion.hasFlipped && place.y < flipReach)
                    kick(
                        frame,
                        30 * frame.strike,
                        1.2,
                        readSandKick(),
                        strikeAhead,
                    );
            },
        };
    }, [feet, low, particles, sprays, tracks]);
    useImperativeHandle(ref, () => handle, [handle]);
    return createPortal(
        <>
            {tracks.map(({ mesh }) => (
                <primitive key={mesh.uuid} object={mesh} />
            ))}
            {feet.map(({ foot }) => (
                <primitive key={foot.uuid} object={foot} />
            ))}
        </>,
        scene,
    );
}

/** Which of an axle's tyres throw a landing's sand, and where: `axle` is
 *  its left wheel, `throws` asks for each wheel's, and `places` and
 *  `placed` take each wheel's place and whether it has one. */
export interface LandingAxle {
    /** An even wheel: the axle is it and the next. */
    axle: number;
    throws: readonly boolean[];
    places: readonly Vector3[];
    placed: boolean[];
}

//  Scratch for a tyre placed beside its axle's other one.
const underHub = new Vector3();

/** Places the landing's sand for the tyres of `axle` that `throws` asks
 *  for, each where its trace meets the flat sand. A tyre whose trace meets
 *  nothing, beside one that placed, throws under its own hub at the other's
 *  height, so a car that lands with a little roll throws on both sides,
 *  and only over the flat sand there. */
export function placeLandingAxle(
    frame: Pick<CarSandFrame, "place" | "attitude" | "court">,
    { axle, throws, places, placed }: LandingAxle,
) {
    //  By index, as a step's scratch must: an array of the two wheels
    //  would make one each frame.
    for (let wheel = axle; wheel <= (axle | 1); wheel++) {
        const into = places[wheel];
        placed[wheel] =
            throws[wheel] === true &&
            into !== undefined &&
            placeLandingTyre(frame, wheel, into);
    }
    for (let wheel = axle; wheel <= (axle | 1); wheel++) {
        const into = places[wheel];
        const other = places[wheel ^ 1];
        const traced = wheels[wheel];
        if (
            placed[wheel] ||
            throws[wheel] !== true ||
            !placed[wheel ^ 1] ||
            !into ||
            !other ||
            !traced ||
            !frame.court
        )
            continue;
        underHub
            .copy(traced.hardpoint)
            .applyQuaternion(frame.attitude)
            .add(frame.place);
        underHub.y = 0;
        placed[wheel] =
            measureShell(frame.court.surface, underHub, floorHit).tag ===
            SurfaceTag.Floor;
        if (placed[wheel]) into.set(underHub.x, other.y, underHub.z);
    }
}

/** Each axle by its left wheel: wheels run FL, FR, RL, RR. */
const axles = [0, 2] as const;
