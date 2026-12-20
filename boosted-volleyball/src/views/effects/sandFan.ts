import { MathUtils } from "three";
import {
    Bezier,
    PiecewiseBezier,
    type Behavior,
    type FunctionValueGenerator,
    type Particle,
} from "three.quarks";
import type { PlayedPoint } from "./pointEffectDefinitions";

//  The sand fan, the point's default effect: a warm-white flash where the
//  ball comes down, a narrow flare over it, a wide fan of streaks and grit
//  thrown net high that crests near 250 ms and falls back, and a ripple of
//  rings and sand that runs out across the court, in the scoring side's
//  colour. A point called in the air bursts at the ball and keeps its
//  ripple on the sand under it. This file holds its numbers and its
//  timeline, and `courtEffects.ts` its particles.

/** The fan's flight: a streak's speed at its start, m/s, the gravity on
 *  it, m/s², its lives, seconds, and how wide its cone opens from straight
 *  up, radians. Their speeds spread wide, so slow streaks fill the fan's
 *  foot as the fast ones reach its crest. A speed limit that falls through
 *  the first part of a life holds a streak back as air holds sand, so it
 *  crests quickly and drifts down. */
export const fanFlight = {
    speed: { min: 9, max: 38 },
    gravity: 28,
    life: { min: 0.75, max: 1.05 },
    coneAngle: 0.95,
    /** How fast a streak past the limit closes on it, a second. */
    holdRate: 24,
};

/** The fan's speed limit over a life, m/s: from the fastest start down to a
 *  slow drift by 0.22 of the life. */
export function createFanLimit() {
    return new PiecewiseBezier([
        [new Bezier(fanFlight.speed.max, 20, 6, 3), 0],
        [new Bezier(3, 3, 3, 3), 0.22],
    ]);
}

/** A speed `speed` past the limit `most` closes on it over `seconds` at
 *  `rate` by the exact decay, and never passes the limit. */
function readHeldSpeed(
    speed: number,
    { most, rate, seconds }: { most: number; rate: number; seconds: number },
) {
    return speed <= most
        ? speed
        : most + (speed - most) * Math.exp(-rate * seconds);
}

/** A particle's speed held under a limit that changes over its life,
 *  closing on it at `rate` a second by the exact decay toward the limit
 *  read at the frame's start, so a frame never takes it past that limit,
 *  and a 0.1 s hitch flies the fan within the test's bound of quick
 *  frames (test/views/effects/sandFan.test.ts). Three.quarks' `LimitSpeedOverLife` takes
 *  a share of the overshoot each frame, so how hard it holds depends on the
 *  frame's length, and a frame longer than 1 / (20 × its dampen) seconds
 *  can turn a particle round. */
export class SpeedHold implements Behavior {
    readonly type = "SpeedHold";
    private readonly limit: FunctionValueGenerator;
    private readonly rate: number;

    constructor(limit: FunctionValueGenerator, rate: number) {
        this.limit = limit;
        this.rate = rate;
    }

    initialize(particle: Particle) {
        this.limit.startGen(particle.memory);
    }

    update(particle: Particle, seconds: number) {
        const speed = particle.velocity.length();
        if (speed === 0) return;
        const most = this.limit.genValue(
            particle.memory,
            particle.age / particle.life,
        );
        const held = readHeldSpeed(speed, { most, rate: this.rate, seconds });
        particle.velocity.multiplyScalar(held / speed);
    }

    frameUpdate() {
        //  Nothing changes once a frame: each particle holds its own limit.
    }

    toJSON() {
        return { type: this.type, rate: this.rate };
    }

    clone() {
        return new SpeedHold(this.limit.clone(), this.rate);
    }

    reset() {
        //  It keeps nothing between plays.
    }
}

/** The fan's particles at the higher levels and at Low. */
export const fanCounts = {
    streaks: { full: 260, low: 130 },
    /** A few warm gold streaks against the scoring side's colour. */
    goldStreaks: { full: 60, low: 30 },
    grit: { full: 110, low: 55 },
    ripple: { full: 48, low: 24 },
    dust: { full: 14, low: 7 },
};

/** A point whose ball stands this far over its resting height is called
 *  in the air, metres: a fault over the court. */
const airHeight = 0.6;

/** Whether `point` was called in the air rather than on the sand. */
export function isAirPoint(point: Readonly<PlayedPoint>) {
    return point.y > point.ballRadius + airHeight;
}

/** What a card of a point effect draws: its sprite, whether it faces the camera
 *  or lies on the sand, its start and seconds, its width and height from
 *  start to end, metres, how high its centre stands over the ball's foot, its
 *  tint, its brightness and how far its colour is lifted toward white, and
 *  the share of its seconds it takes to come up. */
export interface PointEffectCard {
    name: string;
    sprite: "core" | "glow" | "ring" | "thin" | "rays";
    facing: "camera" | "ground";
    startSeconds: number;
    seconds: number;
    from: readonly [number, number];
    to: readonly [number, number];
    lift: number;
    tint: "warm" | "side" | "pearl";
    glow: number;
    heat: number;
    rise: number;
    /** Whether it holds near full to its end and then goes, as a flash
     *  does, rather than fading from its start. */
    isFlash?: boolean;
    /** Whether it stands on its foot, its centre half its height up, as a
     *  fan that grows from the contact does. */
    isFooted?: boolean;
    /** Whether its centre stands at the ball's, as the flash that covers
     *  the ball does, in place of `lift` over the ball's foot. */
    isAtBall?: boolean;
    /** Whether it stands on the sand under the ball and so draws nothing
     *  for a point called in the air, as the fan's flare does. */
    isOnSandOnly?: boolean;
}

/** The fan's cards, drawn in this order. */
export const sandFanCards: readonly PointEffectCard[] = [
    //  The ripple: rings on the sand, the first widest and brightest.
    {
        name: "pool",
        sprite: "glow",
        facing: "ground",
        startSeconds: 0,
        seconds: 1.05,
        from: [3, 3],
        to: [9, 9],
        lift: 0,
        tint: "side",
        glow: 1.1,
        heat: 0,
        rise: 0.08,
    },
    {
        name: "ripple",
        sprite: "thin",
        facing: "ground",
        startSeconds: 0,
        seconds: 1.1,
        from: [2.2, 2.2],
        to: [15, 15],
        lift: 0,
        tint: "side",
        glow: 2.6,
        heat: 0,
        rise: 0.05,
    },
    {
        name: "ripple-second",
        sprite: "thin",
        facing: "ground",
        startSeconds: 0.09,
        seconds: 1,
        from: [2.2, 2.2],
        to: [12, 12],
        lift: 0,
        tint: "side",
        glow: 2,
        heat: 0,
        rise: 0.05,
    },
    {
        name: "ripple-third",
        sprite: "ring",
        facing: "ground",
        startSeconds: 0.18,
        seconds: 0.9,
        from: [2, 2],
        to: [9, 9],
        lift: 0,
        tint: "side",
        glow: 1.4,
        heat: 0,
        rise: 0.05,
    },
    //  The fan's body: rays from the contact, net high by its crest, the
    //  shape the far end of the court reads under the streaks.
    {
        name: "fan",
        sprite: "rays",
        facing: "camera",
        startSeconds: 0,
        seconds: 1.1,
        from: [3, 1.6],
        to: [10, 5.6],
        lift: 0,
        tint: "side",
        glow: 3,
        heat: 0,
        rise: 0.06,
        isFooted: true,
    },
    //  The narrow flare at the fan's base: wider than it is high.
    {
        name: "flare",
        sprite: "glow",
        facing: "camera",
        startSeconds: 0,
        seconds: 0.55,
        from: [2.6, 1.2],
        to: [7.5, 2.8],
        lift: 0.7,
        tint: "side",
        glow: 3,
        heat: 0,
        rise: 0.1,
        isOnSandOnly: true,
    },
    //  The warm-white core at the contact, gone inside 100 ms.
    {
        name: "core",
        sprite: "core",
        facing: "camera",
        startSeconds: 0,
        seconds: 0.09,
        from: [3.4, 3.4],
        to: [5.6, 5.6],
        lift: 0,
        isAtBall: true,
        tint: "warm",
        glow: 4,
        heat: 0,
        rise: 0,
        isFlash: true,
    },
];

/** A card as a frame draws it: its centre, its size and its opacity. */
export interface DrawnEffectCard {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    opacity: number;
}

/** A drawn record for each of the fan's cards, hidden. */
export function createSandFanCards(): DrawnEffectCard[] {
    return sandFanCards.map(() => ({
        x: 0,
        y: 0,
        z: 0,
        width: 0,
        height: 0,
        opacity: 0,
    }));
}

/** A hair above the sand, under the ball's marks, metres. */
export const groundLift = 0.03;
/** The height over the sand at which a ripple under a point in the air is
 *  at its faintest, metres, and the share of its brightness it keeps. */
const airFade = { height: 5, least: 0.4 };

/** A frame of the fan: its age, its point, and on the frame it takes the
 *  ball, the latest age its flash cards draw at, so a long frame that
 *  passed the flash's end still covers the ball as it goes. */
export interface FanFrame {
    age: number;
    point: Readonly<PlayedPoint>;
    flashAgeLimit?: number;
}

/** The share of a ground card's brightness and reach under `point`: 1 on
 *  the sand, and less the higher a point in the air was called. */
export function readGroundShare(point: Readonly<PlayedPoint>) {
    if (!isAirPoint(point)) return 1;
    const height = point.y - point.ballRadius;
    return MathUtils.lerp(
        1,
        airFade.least,
        MathUtils.clamp(height / airFade.height, 0, 1),
    );
}

/** Writes where and how each of the fan's cards draws `age` seconds after
 *  `point`. */
export function writeSandFanCards(cards: DrawnEffectCard[], frame: FanFrame) {
    writeEffectCards(sandFanCards, cards, { ...frame, readFade: readFanFade });
}

/** Writes where and how each card of `list` draws on `frame`, into the
 *  drawn record at its index in `cards`: a point effect's card timeline. */
export function writeEffectCards(
    list: readonly PointEffectCard[],
    cards: DrawnEffectCard[],
    {
        age,
        point,
        flashAgeLimit = Infinity,
        readFade = readGlowFade,
    }: FanFrame & { readFade?: (share: number) => number },
) {
    const isAir = isAirPoint(point);
    const airShare = readGroundShare(point);
    list.forEach((card, index) => {
        const drawn = cards[index];
        if (!drawn) return;
        const cardAge = card.isFlash ? Math.min(age, flashAgeLimit) : age;
        const share = (cardAge - card.startSeconds) / card.seconds;
        //  A card that stands on the sand draws none under a ball in the
        //  air.
        const isStanding = card.isOnSandOnly === true || card.isFooted === true;
        const isShown = share >= 0 && share < 1 && !(isAir && isStanding);
        drawn.opacity = !isShown
            ? 0
            : card.isFlash
              ? 1 - share * share
              : readCardRise(share, card.rise) * readFade(share);
        //  Out fast, then slowing: the shock's ease.
        const left = 1 - MathUtils.clamp(share, 0, 1);
        const eased = 1 - left * left * left;
        drawn.width = MathUtils.lerp(card.from[0], card.to[0], eased);
        drawn.height = MathUtils.lerp(card.from[1], card.to[1], eased);
        drawn.x = point.x;
        drawn.z = point.z;
        if (card.facing === "ground") {
            drawn.y = groundLift;
            drawn.opacity *= airShare;
            const reach = isAir ? airShare : 1;
            drawn.width *= reach;
            drawn.height *= reach;
        } else {
            drawn.y = card.isAtBall
                ? point.y
                : point.y -
                  point.ballRadius +
                  (card.isFooted ? drawn.height / 2 : card.lift);
        }
    });
}

function readCardRise(share: number, rise: number) {
    return rise > 0 ? Math.min(1, share / rise) : 1;
}

/** Hold the scoring side's colour through the crest of the fan. */
function readFanFade(share: number) {
    return 1 - share * share;
}

function readGlowFade(share: number) {
    const left = 1 - share;
    return left * Math.sqrt(left);
}
