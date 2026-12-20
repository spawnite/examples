import {
    MathUtils,
    Quaternion,
    Vector3,
    type Matrix4,
    type Vector3Like,
} from "three";

//  The fire a car fires as it moves itself, each a burst gone in a few
//  frames: how many licks, where each flies and how it burns out. A burst's
//  clock starts on the first frame that draws it, so it is the same fire
//  and as long on the screen at any frame rate. A burst fired from an exit
//  is laid in the world and stays where it fired as the car flies on, as
//  Rocket League leaves its jump's and its dodge's fire behind.

/** How a burst is thrown: straight down out of its exit in a cone. */
export interface BurstLook {
    /** The licks at an amount of 1. */
    count: number;
    /** The exit's radius, metres, and the share of it, in from its edge,
     *  where licks start. */
    radius: number;
    thickness: number;
    /** How far from straight down a lick at the exit's edge leaves,
     *  radians. */
    spread: number;
    /** The seconds a lick burns, `firstAge` of them before it is drawn. */
    life: readonly [least: number, most: number];
    /** Metres a second, and metres across at the start. */
    speed: readonly [least: number, most: number];
    size: readonly [least: number, most: number];
    /** × a lick's size as it leaves and as it goes out. */
    swell: readonly [from: number, to: number];
    tint: readonly [red: number, green: number, blue: number];
    /** How far it cools to a dull red as it goes out, 0 to 1. */
    cooling: number;
    /** How many times its size more a lick is drawn long along its
     *  flight across the screen, so a fast lick draws as a streak. None
     *  draws it round. */
    stretch?: number;
    /** The most a lick covers, 0 to 1, for a see-through smoke. Whole
     *  without it. */
    opacity?: number;
}

/** The fire a jump blows out under the car, which the floor spreads: a
 *  gold skirt low and all round it, past its wheels and within a tyre's
 *  radius of the floor, of many small soft licks that merge into one warm
 *  sheet, a little long along the floor, so the tyres read above it. Rocket League's
 *  jump burst is a round-edged gold cloud wider than the car over the lower
 *  half of its tyres, that stays at the floor as the car lifts out of it. */
export const jumpFire: BurstLook = {
    count: 110,
    radius: 0.75,
    thickness: 0.7,
    spread: 1.52,
    life: [0.07, 0.1],
    speed: [2.5, 5],
    size: [0.2, 0.24],
    swell: [0.9, 1.05],
    tint: [1.5, 1.05, 0.25],
    cooling: 0.8,
    stretch: 0.5,
};

/** The jump's hot core: yellow-gold licks under the car's middle, wide
 *  under it, brighter than the skirt and not white, slower, so they stay
 *  inside it. */
export const jumpCore: BurstLook = {
    count: 16,
    radius: 0.25,
    thickness: 1,
    spread: 1.4,
    life: [0.06, 0.08],
    speed: [1, 3],
    size: [0.16, 0.2],
    swell: [1, 1.15],
    tint: [1.7, 1.5, 0.45],
    cooling: 0.2,
    stretch: 0.5,
};

/** The smoke a jump leaves: a see-through amber haze round the
 *  footprint, under the fire and slower, that swells and thins out after
 *  the fire has gone. Rocket League's jump is bright for about three
 *  frames, then a see-through amber smoke thins over about 0.15 s. */
export const jumpSmoke: BurstLook = {
    count: 36,
    radius: 0.75,
    thickness: 0.8,
    spread: 1.45,
    life: [0.16, 0.26],
    speed: [0.4, 1.2],
    size: [0.32, 0.45],
    swell: [1, 1.8],
    tint: [1, 0.6, 0.18],
    cooling: 0.5,
    opacity: 0.3,
};

/** How far a flip's belly glow leans back from straight down, radians: it
 *  sweeps back as the car tips forward, where a second jump's sinks
 *  straight down. */
export const flipTilt = 0.6;

/** How far this frame's floor glow leans back: a flip's does. */
export function readFloorTilt({ hasFlipped }: Pick<CarBursts, "hasFlipped">) {
    return hasFlipped ? flipTilt : 0;
}

/** The fire the boost throws back out of its nozzle as it lights, before
 *  its plume has grown: a narrow jet of licks drawn long along the plume,
 *  white-hot at the nozzle, as the boost's start sound and rumble mark the
 *  same moment. Rocket League's twin jets start as two narrow streaks. */
export const boostFire: BurstLook = {
    count: 12,
    radius: 0.04,
    thickness: 1,
    spread: 0.1,
    life: [0.07, 0.1],
    speed: [5, 9],
    size: [0.13, 0.2],
    swell: [1, 1.4],
    tint: [1.2, 1.1, 1],
    cooling: 0.6,
    stretch: 2.5,
};

/** The flame a flip and a second jump fire out of the booster's nozzle:
 *  a short amber puff, wider than the boost's start and gone as fast, so
 *  a still taken at the press shows the push. Rocket League's dodge shows
 *  a short flame at the exhaust under its belly glow. */
export const exhaustFire: BurstLook = {
    count: 14,
    radius: 0.05,
    thickness: 1,
    spread: 0.35,
    life: [0.06, 0.09],
    speed: [3, 6],
    size: [0.16, 0.24],
    swell: [1, 1.5],
    tint: [1.3, 0.75, 0.2],
    cooling: 0.7,
    stretch: 1.5,
};

/** How old a burst is on the first frame that draws it, when its licks have
 *  left the exit: the fire is broad from its first frame, as Rocket League's
 *  is. */
export const firstAge = 1 / 60;
/** The most a burst's amount can be, the tuning panel's. */
export const mostAmount = 2;
/** The share of the car's velocity a burst keeps as it leaves the exit:
 *  enough that a burst under a fast car does not stop dead in the air, and
 *  little enough that the car flies clear of it. */
export const carriedShare = 0.15;

/** One lick of a burst: where it starts and how it flies from the exit,
 *  which opens along -y, its life, its size and how it is turned to the
 *  camera. */
export interface Lick {
    start: Vector3;
    velocity: Vector3;
    life: number;
    size: number;
    turn: number;
}

/** One burst of fire. */
export interface Burst {
    look: BurstLook;
    /** The licks a burst of the most amount has, the first `count` lit. */
    licks: Lick[];
    count: number;
    /** Seconds since its exit fired. */
    age: number;
    /** Whether the last tick fired it anew. */
    hasFired: boolean;
}

/** A burst of `look` that has not fired. */
export function createBurst(look: BurstLook): Burst {
    return {
        look,
        licks: Array.from({ length: look.count * mostAmount }, () => ({
            start: new Vector3(),
            velocity: new Vector3(),
            life: 0,
            size: 0,
            turn: 0,
        })),
        count: 0,
        age: Infinity,
        hasFired: false,
    };
}

/** Puts `burst` out: its car was set down somewhere else. */
export function clearBurst(burst: Burst) {
    burst.age = Infinity;
}

/** Where a burst fires from: its licks are laid in the world from the
 *  exit's matrix, which opens along its -y, and keep `carriedShare` of the
 *  car's velocity. */
export interface BurstExit {
    matrix: Readonly<Matrix4>;
    velocity: Readonly<Vector3Like>;
}

/** One frame of a burst. */
export interface BurstTick {
    /** The share of its licks this frame fires, 0 for none. */
    amount: number;
    frameSeconds: number;
    /** Where it fires from, in the world. Without it, the licks stay in the
     *  exit's own space. */
    exit?: Readonly<BurstExit>;
}

/** Moves `burst` on by a frame: fired anew, with `amount` of its licks,
 *  where this frame starts one, and `frameSeconds` older otherwise. One that
 *  burns thicker than a new one burns out first, so no burst is cut short by
 *  a thinner. Answers whether a lick still burns. */
export function tickBurst(
    burst: Burst,
    { amount, frameSeconds, exit }: BurstTick,
): boolean {
    burst.age += frameSeconds;
    burst.hasFired = false;
    const count = Math.min(
        Math.round(burst.look.count * amount),
        burst.licks.length,
    );
    if (count > 0 && (!isBurning(burst) || count >= burst.count)) {
        fire(burst, count);
        if (exit) layInWorld(burst, exit);
        burst.hasFired = true;
    }
    return isBurning(burst);
}

//  Scratch for laying a burst in the world.
const exitPlace = new Vector3();
const exitTurn = new Quaternion();
const exitScale = new Vector3();

/** Carries `burst`'s fired licks out of the exit's space into the world. */
function layInWorld(burst: Burst, { matrix, velocity }: Readonly<BurstExit>) {
    matrix.decompose(exitPlace, exitTurn, exitScale);
    //  By index, as each loop over the fired licks runs: a slice of them
    //  would make an array each burst.
    for (let index = 0; index < burst.count; index++) {
        const lick = burst.licks[index];
        if (!lick) break;
        lick.start.applyQuaternion(exitTurn).add(exitPlace);
        lick.velocity
            .applyQuaternion(exitTurn)
            .addScaledVector(velocity, carriedShare);
    }
}

function isBurning({ age, look }: Burst) {
    return age < look.life[1];
}

function fire(burst: Burst, count: number) {
    const { look, licks } = burst;
    burst.age = firstAge;
    burst.count = count;
    for (let index = 0; index < count; index++) {
        const lick = licks[index];
        if (!lick) break;
        const out = Math.sqrt(MathUtils.randFloat(1 - look.thickness, 1));
        const around = MathUtils.randFloat(0, 2 * Math.PI);
        const lean = look.spread * out;
        lick.start.set(out * Math.cos(around), 0, out * Math.sin(around));
        lick.velocity
            .copy(lick.start)
            .multiplyScalar(Math.sin(lean))
            .setY(-Math.cos(lean))
            .multiplyScalar(MathUtils.randFloat(...look.speed));
        lick.start.multiplyScalar(look.radius);
        lick.life = MathUtils.randFloat(...look.life);
        lick.size = MathUtils.randFloat(...look.size);
        lick.turn = MathUtils.randFloat(0, 2 * Math.PI);
    }
}

/** A lick as a frame draws it. */
export interface DrawnLick {
    place: Vector3;
    size: number;
    red: number;
    green: number;
    blue: number;
    /** 0 once it has gone out. */
    alpha: number;
}

/** Writes into `out` how `lick` of `burst` is drawn now: bright as it
 *  leaves, then cooling by its look's share to a dull red as it thins
 *  out, its red held and its green and blue falling, as burning gas
 *  cools, so it never dulls to a brown over the sand. */
export function readLick(out: DrawnLick, burst: Burst, lick: Lick) {
    const { look, age } = burst;
    const share = age / lick.life;
    if (share >= 1) {
        out.alpha = 0;
        return out;
    }
    const isLate = share > 0.5;
    const part = isLate ? 2 * share - 1 : 2 * share;
    const ease = (start: number, middle: number, end: number) =>
        isLate
            ? MathUtils.lerp(middle, end, part)
            : MathUtils.lerp(start, middle, part);
    out.place.copy(lick.start).addScaledVector(lick.velocity, age);
    out.size = lick.size * MathUtils.lerp(...look.swell, share);
    const cool = (middle: number, end: number) =>
        ease(1.1, middle, MathUtils.lerp(middle, end, look.cooling));
    out.red = look.tint[0] * cool(1, 0.9);
    out.green = look.tint[1] * cool(0.95, 0.35);
    out.blue = look.tint[2] * cool(0.9, 0.12);
    out.alpha = ease(1, 0.9, 0) * (look.opacity ?? 1);
    return out;
}

/** What one frame's bursts are read from. */
export interface CarBursts {
    /** Whether this frame starts each: a flip, a jump from the floor, one
     *  in the air and the boost. */
    hasFlipped: boolean;
    hasJumped: boolean;
    hasAirJumped: boolean;
    wasBoostLit: boolean;
    /** How thick a flip's fire is, a jump's and the boost's start, 0 for
     *  none. */
    flipAmount: number;
    jumpAmount: number;
    boostAmount: number;
}

/** How much fire this frame fires: a jump's past the wheels, the one
 *  under the floor, which a flip and a double jump share by the thicker of
 *  the two, and the boost's start out of its nozzle. */
export function readBurstAmounts({
    hasFlipped,
    hasJumped,
    hasAirJumped,
    wasBoostLit,
    flipAmount,
    jumpAmount,
    boostAmount,
}: CarBursts) {
    return {
        boost: wasBoostLit ? boostAmount : 0,
        jump: hasJumped ? jumpAmount : 0,
        floor: Math.max(
            hasFlipped ? flipAmount : 0,
            hasAirJumped ? jumpAmount : 0,
        ),
    };
}

/** How much fire one frame fires, as `readBurstAmounts` answers it. */
export type BurstAmounts = ReturnType<typeof readBurstAmounts>;
