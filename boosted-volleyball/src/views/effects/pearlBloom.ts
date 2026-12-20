import { cosine, sine } from "@spawnite/engine/core";
import { MathUtils, Vector3 } from "three";
import type { Behavior, FunctionValueGenerator, Particle } from "three.quarks";
import { tuningDefaults } from "../../tuning/defaults";
import type { PlayedPoint } from "./pointEffectDefinitions";
import {
    writeEffectCards,
    type DrawnEffectCard,
    type FanFrame,
    type PointEffectCard,
} from "./sandFan";

//  The pearl bloom, the first sold point effect, in three stages. The
//  build: the ball turns into a glowing ivory pearl where it came down, a
//  ring in the scoring side's colour forms round it, a column of light
//  rises over it and twelve iridescent shell petals bud low and rise. The
//  main bloom: the petals open to about the net's height and turn while
//  pearl beads swirl out over them and pearl dust lifts into the air, then
//  the pearl bursts and the column flares. The afterglow: the petals fold
//  out and fade, ripples run out across the court's half, and the dust
//  drifts up over a soft ring that lingers until just before the next
//  serve. A point called in the air blooms at its height. This file holds
//  its numbers and its timeline, `courtEffects.ts` its particles and
//  `PearlBloomView.tsx` its meshes.

/** How long before the next serve the bloom ends, seconds, the least of
 *  its own clock it plays, and the shortest it ever takes on the match's
 *  clock. */
const bloomPause = { lead: 0.35, least: 2, shortest: 0.1 };

/** How long the bloom of a point plays on its own clock, seconds, with
 *  `pauseSeconds` between the point and the next serve: until just before
 *  the serve, and never less than the whole bloom. */
export function readBloomSeconds(pauseSeconds: number) {
    return Math.max(pauseSeconds - bloomPause.lead, bloomPause.least);
}

/** How many of the bloom's own seconds pass in each of the match's: 1,
 *  unless the pause is too short for the whole bloom, which then plays
 *  faster so it still ends before the next serve. */
export function readBloomPace(pauseSeconds: number) {
    const room = Math.max(pauseSeconds - bloomPause.lead, bloomPause.shortest);
    return Math.max(bloomPause.least / room, 1);
}

/** The bloom's moments, seconds from the point: the build ends with the
 *  petals budded at `budSeconds`, they open by `openSeconds`, the pearl
 *  bursts at `burstSeconds`, and at the default pause nothing draws from
 *  `seconds` on. */
export const bloomTiming = {
    budSeconds: 0.45,
    openSeconds: 0.75,
    burstSeconds: 1.05,
    seconds: readBloomSeconds(tuningDefaults.betweenPointsSeconds),
};

/** How many petals open round the pearl. */
export const petalCount = 12;

/** The petals' shape and motion: their full length and width, metres, how
 *  far from the pearl's centre their bases stand as shares of the ball's
 *  radius, the length a bud starts at as a share of the full one, their
 *  lean from straight up shut, open, at the burst and folded out, radians,
 *  how far out the burst pushes their bases, metres, and how fast the
 *  flower turns, radians a second. */
const petal = {
    length: 4.4,
    width: 1.6,
    baseShare: 0.85,
    budShare: 0.22,
    budOpen: 0.35,
    leanShut: 0.12,
    leanOpen: 0.62,
    leanBurst: 0.72,
    leanFolded: 1.45,
    burstPush: 1.6,
    turnRate: 0.6,
};

/** Seconds after the burst the petals take to fold out and fade. */
const foldSeconds = 0.8;

/** How much the pearl swells by the burst, as a share of the ball's
 *  radius, over the share it starts at, so it always covers the ball. */
const pearlSwell = { start: 1.04, growth: 0.16 };

/** The bloom's particles at the higher levels and at Low. */
export const bloomCounts = {
    beads: { full: 120, low: 52 },
    burst: { full: 80, low: 36 },
    /** Each wave of dust. */
    dust: { full: 24, low: 12 },
};

/** The beads' lives, seconds. */
export const bloomBeadLife = { min: 0.75, max: 1.05 } as const;

/** The pearl dust's waves: the first as the build ends, one every
 *  `spacing` seconds after, and each grain's life, seconds. */
export const bloomDust = {
    spacing: 0.3,
    life: { min: 0.6, max: 0.9 },
};

/** The ages of the dust's waves in a bloom of `seconds`: from the build's
 *  end, every wave whose grains are gone by the bloom's end. */
export function readDustWaves(seconds: number) {
    //  Each wave's time from its index, never a running sum, which drifts
    //  past a frame that ends on it.
    const waves: number[] = [];
    for (let index = 0; ; index++) {
        const wave = bloomTiming.budSeconds + index * bloomDust.spacing;
        if (wave + bloomDust.life.max > seconds + 1e-9) return waves;
        waves.push(wave);
    }
}

/** How many of the dust's waves a frame of a bloom of `seconds` from
 *  `fromAge` to `toAge` lifts, on the bloom's own clock at `pace`: each
 *  wave on the first frame that reaches it, however long, and none on a
 *  frame so late that a grain would outlive the bloom. */
export function countDustWavesInFrame(
    fromAge: number,
    toAge: number,
    seconds: number,
    pace = 1,
) {
    if (toAge > seconds - bloomDust.life.max * pace + 1e-9) return 0;
    let count = 0;
    for (const wave of readDustWaves(seconds))
        if (fromAge < wave - 1e-9 && toAge >= wave - 1e-9) count += 1;
    return count;
}

/** The pearl as a frame draws it: its centre, its radius and whether it
 *  shows. */
export interface DrawnPearl {
    x: number;
    y: number;
    z: number;
    radius: number;
    opacity: number;
}

/** The petals as a frame draws them, all twelve alike but their turn: the
 *  flower's centre, each petal's lean from straight up, length and width,
 *  how far from the centre each base stands, the first petal's turn about
 *  straight up, radians, and their opacity. */
export interface DrawnPetals {
    x: number;
    y: number;
    z: number;
    tilt: number;
    length: number;
    width: number;
    spread: number;
    turn: number;
    opacity: number;
}

/** A frame of the bloom: the pearl, the petals and each card. */
export interface DrawnBloom {
    pearl: DrawnPearl;
    petals: DrawnPetals;
    cards: DrawnEffectCard[];
}

/** The share of each ring sprite's radius that stays clear in its middle,
 *  where its cover is at most 4%: `readRing`'s inner glow starts at 45%,
 *  `readThinRing`'s at 82%. */
export const ringClearShare = { ring: 0.45, thin: 0.82 } as const;

const bloomCardList: readonly PointEffectCard[] = [
    //  The team ring forming round the pearl from the first frame through
    //  the main bloom, its clear middle wider than the ball, so the spot
    //  the ball came down on shows.
    {
        name: "team-ring",
        sprite: "ring",
        facing: "ground",
        startSeconds: 0,
        seconds: bloomTiming.burstSeconds + 0.1,
        from: [4.5, 4.5],
        to: [9, 9],
        lift: 0,
        tint: "side",
        //  Low enough that the side's hue holds where Low draws no bloom
        //  and a brighter colour clamps toward white.
        glow: 1.6,
        heat: 0.08,
        rise: 0.2,
    },
    //  The ripples the burst sends out across the court's half.
    {
        name: "ripple",
        sprite: "thin",
        facing: "ground",
        startSeconds: bloomTiming.burstSeconds,
        seconds: 1,
        from: [7, 7],
        to: [36, 36],
        lift: 0,
        tint: "side",
        glow: 1.8,
        heat: 0.12,
        rise: 0.05,
    },
    {
        name: "ripple-second",
        sprite: "ring",
        facing: "ground",
        startSeconds: bloomTiming.burstSeconds + 0.08,
        seconds: 0.9,
        from: [6, 6],
        to: [24, 24],
        lift: 0,
        tint: "side",
        glow: 1.3,
        heat: 0.1,
        rise: 0.05,
    },
    {
        name: "ripple-third",
        sprite: "thin",
        facing: "ground",
        startSeconds: bloomTiming.burstSeconds + 0.22,
        seconds: 1,
        from: [6, 6],
        to: [30, 30],
        lift: 0,
        tint: "side",
        glow: 1.2,
        heat: 0.08,
        rise: 0.08,
    },
    //  The soft ring that lingers from the burst until just before the
    //  next serve: its seconds are the play's, as `readBloomCards` sets.
    {
        name: "linger-ring",
        sprite: "ring",
        facing: "ground",
        startSeconds: bloomTiming.burstSeconds,
        seconds: bloomTiming.seconds - bloomTiming.burstSeconds,
        from: [8, 8],
        to: [12, 12],
        lift: 0,
        tint: "side",
        glow: 1,
        heat: 0.05,
        rise: 0.25,
    },
    //  A column of light rising over the landing through the build and
    //  the main bloom, standing on the sand.
    {
        name: "column",
        sprite: "glow",
        facing: "camera",
        startSeconds: 0.05,
        seconds: bloomTiming.burstSeconds + 0.25,
        from: [0.8, 1.5],
        to: [1.8, 12],
        lift: 0,
        isFooted: true,
        tint: "pearl",
        glow: 1.5,
        heat: 0,
        rise: 0.6,
    },
    //  The column's flare as the pearl bursts.
    {
        name: "column-flare",
        sprite: "rays",
        facing: "camera",
        startSeconds: bloomTiming.burstSeconds - 0.02,
        seconds: 0.6,
        from: [3, 6],
        to: [7, 15],
        lift: 0,
        isFooted: true,
        tint: "warm",
        glow: 2,
        heat: 0,
        rise: 0.08,
    },
    //  A soft pearl-pink halo behind the pearl until it bursts.
    {
        name: "halo",
        sprite: "glow",
        facing: "camera",
        startSeconds: 0,
        seconds: bloomTiming.burstSeconds + 0.02,
        from: [3.6, 3.6],
        to: [5.4, 5.4],
        lift: 0,
        isAtBall: true,
        tint: "pearl",
        glow: 1.4,
        heat: 0,
        rise: 0.3,
    },
    //  The flash the ball turns into the pearl inside.
    {
        name: "swap-flash",
        sprite: "core",
        facing: "camera",
        startSeconds: 0,
        seconds: 0.1,
        from: [3.6, 3.6],
        to: [4.6, 4.6],
        lift: 0,
        isAtBall: true,
        tint: "warm",
        glow: 3.5,
        heat: 0,
        rise: 0,
        isFlash: true,
    },
    //  The flash the pearl bursts inside.
    {
        name: "burst-flash",
        sprite: "core",
        facing: "camera",
        startSeconds: bloomTiming.burstSeconds,
        seconds: 0.14,
        from: [4.5, 4.5],
        to: [9, 9],
        lift: 0,
        isAtBall: true,
        tint: "warm",
        glow: 4.5,
        heat: 0,
        rise: 0,
        isFlash: true,
    },
];

/** The cards that linger until the bloom's end, whatever its length. */
const lingerCards = new Set(["linger-ring"]);

/** Each bloom length's cards, built once. */
const cardsBySeconds = new Map<number, readonly PointEffectCard[]>();

/** The bloom's cards for a bloom of `seconds`: the list as it stands, the
 *  lingering cards' seconds stretched to its end. */
export function readBloomCards(seconds: number) {
    let cards = cardsBySeconds.get(seconds);
    if (!cards) {
        cards = bloomCardList.map((card) =>
            lingerCards.has(card.name)
                ? { ...card, seconds: seconds - card.startSeconds }
                : card,
        );
        cardsBySeconds.set(seconds, cards);
    }
    return cards;
}

/** The bloom's cards at the default pause, drawn in this order: the rings
 *  on the sand, the column and the halo, then the flashes over the pearl.
 *  A bloom of another length draws the same cards, as `readBloomCards`
 *  times them. */
export const pearlBloomCards = readBloomCards(bloomTiming.seconds);

/** A hidden drawn record of the whole bloom. */
export function createDrawnBloom(): DrawnBloom {
    return {
        pearl: { x: 0, y: 0, z: 0, radius: 0, opacity: 0 },
        petals: {
            x: 0,
            y: 0,
            z: 0,
            tilt: 0,
            length: 0,
            width: 0,
            spread: 0,
            turn: 0,
            opacity: 0,
        },
        cards: pearlBloomCards.map(() => ({
            x: 0,
            y: 0,
            z: 0,
            width: 0,
            height: 0,
            opacity: 0,
        })),
    };
}

/** Out fast, then slowing, over `share` from 0 to 1. */
function easeOut(share: number) {
    const left = 1 - MathUtils.clamp(share, 0, 1);
    return 1 - left * left * left;
}

/** Writes where and how the bloom draws on `frame`. */
export function writePearlBloom(drawn: DrawnBloom, frame: FanFrame) {
    const { age, point } = frame;
    const seconds = readBloomSeconds(point.pauseSeconds);
    const isOn = age >= 0 && age < seconds;
    writePearl(drawn.pearl, { age, point, isOn });
    writePetals(drawn.petals, { age, point, isOn });
    writeEffectCards(readBloomCards(seconds), drawn.cards, frame);
    holdRingsClear(drawn.cards, point.ballRadius);
    //  Past its seconds the cards' own timelines have ended, but a card
    //  is cut there too.
    if (!isOn) for (const card of drawn.cards) card.opacity = 0;
}

/** How much wider than the ball a ring's clear middle stays. */
const ringClearMargin = 1.1;

/** Widens each ring on the sand whose clear middle a large ball would
 *  cover, so the spot the ball came down on always shows. */
function holdRingsClear(cards: DrawnEffectCard[], ballRadius: number) {
    pearlBloomCards.forEach((card, index) => {
        if (card.sprite !== "ring" && card.sprite !== "thin") return;
        const drawn = cards[index];
        const least =
            (2 * ballRadius * ringClearMargin) / ringClearShare[card.sprite];
        drawn.width = Math.max(drawn.width, least);
        drawn.height = Math.max(drawn.height, least);
    });
}

/** A moment of the bloom as a part of it is written. */
interface BloomMoment {
    age: number;
    point: Readonly<PlayedPoint>;
    isOn: boolean;
}

function writePearl(pearl: DrawnPearl, { age, point, isOn }: BloomMoment) {
    const { burstSeconds } = bloomTiming;
    pearl.x = point.x;
    pearl.y = point.y;
    pearl.z = point.z;
    const swell = MathUtils.smoothstep(age, 0, burstSeconds);
    pearl.radius =
        point.ballRadius * (pearlSwell.start + pearlSwell.growth * swell);
    pearl.opacity = isOn && age < burstSeconds ? 1 : 0;
}

function writePetals(petals: DrawnPetals, { age, point, isOn }: BloomMoment) {
    const { budSeconds, openSeconds, burstSeconds } = bloomTiming;
    petals.x = point.x;
    petals.y = point.y;
    petals.z = point.z;
    //  Budding low through the build, then opening in the main bloom.
    const opening =
        petal.budOpen * easeOut(age / budSeconds) +
        (1 - petal.budOpen) *
            easeOut((age - budSeconds) / (openSeconds - budSeconds));
    const folding = easeOut((age - burstSeconds) / foldSeconds);
    const settling = MathUtils.clamp(
        (age - openSeconds) / (burstSeconds - openSeconds),
        0,
        1,
    );
    petals.tilt =
        age < burstSeconds
            ? MathUtils.lerp(petal.leanShut, petal.leanOpen, opening) +
              (petal.leanBurst - petal.leanOpen) * settling
            : MathUtils.lerp(petal.leanBurst, petal.leanFolded, folding);
    petals.length = petal.length * MathUtils.lerp(petal.budShare, 1, opening);
    petals.width = petal.width * MathUtils.lerp(0.4, 1, opening);
    petals.spread =
        point.ballRadius * petal.baseShare + petal.burstPush * folding;
    petals.turn = age * petal.turnRate;
    //  Whole until the burst, then out as the power 1.5 of what is left.
    const left = 1 - MathUtils.clamp((age - burstSeconds) / foldSeconds, 0, 1);
    petals.opacity = !isOn
        ? 0
        : age < burstSeconds
          ? 1
          : left * Math.sqrt(left);
}

/** Where petal `index`'s tip stands, metres: its base on the ring round
 *  the centre, then its length along its lean, turned out from the
 *  centre. */
export function readPetalTip(petals: Readonly<DrawnPetals>, index: number) {
    const turn = readPetalTurn(petals, index);
    const out = petals.spread + petals.length * sine(petals.tilt);
    return new Vector3(
        petals.x + out * cosine(turn),
        petals.y + petals.length * cosine(petals.tilt),
        petals.z + out * sine(turn),
    );
}

/** Petal `index`'s turn about straight up, radians, from +x toward +z: the
 *  flower's turn and its place in the ring. */
export function readPetalTurn(petals: Readonly<DrawnPetals>, index: number) {
    return petals.turn + (index * 2 * Math.PI) / petalCount;
}

/** The burst's sprites' lives, seconds. */
export const bloomBurstLife = { min: 0.4, max: 0.7 } as const;

/** Whether a frame of a bloom of `seconds` from `fromAge` to `toAge` is
 *  the one its pearl bursts on, on the bloom's own clock at `pace`: the
 *  first that reaches the burst's moment, however long, and none so late
 *  that a sprite would outlive the bloom. */
export function isBloomBurstFrame(
    fromAge: number,
    toAge: number,
    seconds = bloomTiming.seconds,
    pace = 1,
) {
    const { burstSeconds } = bloomTiming;
    return (
        fromAge < burstSeconds &&
        toAge >= burstSeconds &&
        toAge <= seconds - bloomBurstLife.max * pace
    );
}

/** The beads' swirl: each bead's flight turned about straight up at a rate
 *  that falls over its life, so the beads curl round the pearl as they
 *  stream out, then fly free. The turn is exact for any frame's length and
 *  keeps the speed, so a hitch neither speeds a bead nor throws it away. */
export class VelocitySwirl implements Behavior {
    readonly type = "VelocitySwirl";
    private readonly rate: FunctionValueGenerator;

    constructor(rate: FunctionValueGenerator) {
        this.rate = rate;
    }

    initialize(particle: Particle) {
        this.rate.startGen(particle.memory);
    }

    update(particle: Particle, seconds: number) {
        const angle =
            this.rate.genValue(particle.memory, particle.age / particle.life) *
            seconds;
        const cos = cosine(angle);
        const sin = sine(angle);
        const { x, z } = particle.velocity;
        particle.velocity.x = x * cos - z * sin;
        particle.velocity.z = x * sin + z * cos;
    }

    frameUpdate() {
        //  Nothing changes once a frame: each bead keeps its own rate.
    }

    toJSON() {
        return { type: this.type };
    }

    clone() {
        return new VelocitySwirl(this.rate.clone());
    }

    reset() {
        //  It keeps nothing between plays.
    }
}
