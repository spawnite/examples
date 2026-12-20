import { MathUtils } from "three";

//  The night's arrival as a sequence of beats, by the seconds since the
//  bell on the room's clock, so the room and every page meet each beat at
//  the same moment: the day drains from the bell's strike, the night's
//  ground spreads from the lantern, the wall rises out of the ground,
//  and the home burns away. The night's
//  departure plays the wall, the ground and the home back in that order
//  over the column's draw back.

/** One beat's span, in seconds since the bell. */
export interface Beat {
    from: number;
    to: number;
}

/** The ground, wall and home finish their transitions by 6 s, inside the
 *  bell's 9 s lead, before the lanes' glow. The siege scheduler sets when
 *  the first wave arrives. */
export const arrival = {
    /** The view's light mixes from the day's hour to the night's, from
     *  the strike, so the night reads before the ground and the wall. */
    drain: { from: 0.2, to: 3 },
    /** About the night's light over the day's. The drain's mix is shaped
     *  by it so the view darkens early and eases into the night, where an
     *  even mix of the two hours' lights holds the day's look to its last
     *  second. */
    drainContrast: 0.04,
    /** The view's night weight that puts the sun's disc and halo out. The
     *  disc is many times the sky's light, so a fade that ended with the
     *  drain would leave a pale moon in a night sky. A noon bell's drain
     *  reaches this at about 1.7 s. */
    sunDiscOutWeight: 0.85,
    /** The night's ground spreads out from the lantern. */
    ground: { from: 1, to: 4.5 },
    /** The wall climbs out of the ground. */
    wall: { from: 2.5, to: 5 },
    /** The home's pieces burn away, out from the lantern. */
    home: { from: 3.5, to: 6 },
    /** The head's black puffs fade in once the wall stands, slowly
     *  enough that none flickers in as the head passes. */
    puffs: { from: 5, to: 11 },
    /** The ground's roots dim from their spreading glow to their rest. */
    groundSettle: { from: 5, to: 7 },
    /** The share of its spreading glow the ground keeps through the
     *  fight, faint, so a drop's orange embers read on it. */
    restGlow: 0.25,
    /** Billow-seconds the wall's churn gains while it climbs, so its face
     *  boils up as it rises and settles to its own pace once it stands. */
    wallChurn: 4,
    /** How slowly the wall's head sets out: its share of the beat is
     *  raised to this before it eases, so the head climbs the lowest 25 m
     *  a player's camera sees over about half the beat, rather than
     *  passing them in the middle third. */
    wallSetOut: 1.6,
} as const;

/** The share of `beat` done at `seconds`, 0 before it and 1 after,
 *  easing in and out. */
function readBeat(beat: Beat, seconds: number) {
    return MathUtils.smoothstep(seconds, beat.from, beat.to);
}

/** Where each beat stands at `seconds` since the bell. */
export interface ArrivalState {
    /** The night's light's weight in the view, 0 to 1. */
    drain: number;
    /** The ground's spread, 0 to 1 of the arena's radius. */
    ground: number;
    /** The ground's roots' glow, 1 as they spread, `restGlow` at rest. */
    glow: number;
    /** The wall's rise, 0 under the ground to 1 standing: the share of
     *  its height out of the ground. */
    wall: number;
    /** The wall's climb, 0 standing still to 1 at its fastest: its churn
     *  and its inner glow. */
    surge: number;
    /** The home's sweep out, 0 to 1 of the arena's radius. */
    home: number;
    /** The head's puffs shown, 0 to 1. */
    puffs: number;
}

const state: ArrivalState = {
    drain: 0,
    ground: 0,
    glow: 0,
    wall: 0,
    surge: 0,
    home: 0,
    puffs: 0,
};

/** The arrival at `seconds` since the bell, written in place: read it
 *  before the next call. */
export function readArrival(seconds: number): ArrivalState {
    state.drain = readDrain(seconds);
    state.ground = readBeat(arrival.ground, seconds);
    state.glow =
        seconds < arrival.ground.from
            ? 0
            : 1 -
              (1 - arrival.restGlow) * readBeat(arrival.groundSettle, seconds);
    state.wall = readRise(seconds);
    state.surge = readSurge(seconds);
    state.home = readBeat(arrival.home, seconds);
    state.puffs = readBeat(arrival.puffs, seconds);
    return state;
}

/** The night's light's weight at `seconds`: the beat's eased share as
 *  the power of `drainContrast`, so the view's light falls by the same
 *  ratio for each equal step of that share. */
function readDrain(seconds: number) {
    const contrast = arrival.drainContrast;
    const share = readBeat(arrival.drain, seconds);
    return (1 - contrast ** share) / (1 - contrast);
}

/** How much of the sun's disc and halo stands at the view's night
 *  `weight`, from 1, whole, to 0, out. */
export function readSunDiscShare(weight: number) {
    return MathUtils.clamp(1 - weight / arrival.sunDiscOutWeight, 0, 1);
}

/** The share of the wall's height out of the ground at `seconds`: slow
 *  as its head sets out, so a player sees it climb, then easing to stand. */
function readRise(seconds: number) {
    const { from, to } = arrival.wall;
    const share = MathUtils.clamp((seconds - from) / (to - from), 0, 1);
    return MathUtils.smoothstep(share ** arrival.wallSetOut, 0, 1);
}

/** The wall's climb at `seconds`: rising over the first half of its beat
 *  and dying away over a second past it. */
function readSurge(seconds: number) {
    const { from, to } = arrival.wall;
    const peak = (from + to) / 2;
    if (seconds <= from || seconds >= to + 1) return 0;
    return seconds < peak
        ? MathUtils.smoothstep(seconds, from, peak)
        : 1 - MathUtils.smoothstep(seconds, peak, to + 1);
}

/** The seconds the wall's billows have run at `seconds` since the bell:
 *  the clock itself, gaining `wallChurn` over the wall's climb, so its
 *  face boils as it rises. The same on every page at the same second. */
export function readWallClock(seconds: number): number {
    return seconds + arrival.wallChurn * readBeat(arrival.wall, seconds);
}

/** Where each beat stands as the night departs. */
export interface DepartureState {
    /** The wall's height left, 1 standing to 0 gone into the ground. */
    wall: number;
    /** The ground's reach left, 1 to 0. */
    ground: number;
    /** The home's sweep left, 1 to 0: 0 once every piece stands again. */
    home: number;
    /** The seam at the wall's foot left, 1 to 0. */
    seam: number;
}

/** Each beat's span of the departure, in shares of the column's draw
 *  back, so a draw back of any length plays them in order. The wall and
 *  its seam go at once at the night's end, sunk into the ground over the
 *  first 0.3 s of a 5 s draw back at their full rim, since the wall is
 *  opaque and cannot fade. The home starts back at the night's end, as
 *  the design page's line on the fade asks, and the ground draws in
 *  last. */
export const departure = {
    home: { from: 0, to: 0.5 },
    seam: { from: 0, to: 0.06 },
    wall: { from: 0, to: 0.06 },
    ground: { from: 0.3, to: 1 },
} as const;

const leaving: DepartureState = { wall: 1, ground: 1, home: 1, seam: 1 };

/** The departure at `share` of the column's draw back, written in place. */
export function readDeparture(share: number): DepartureState {
    leaving.wall = 1 - readBeat(departure.wall, share);
    leaving.ground = 1 - readBeat(departure.ground, share);
    leaving.home = 1 - readBeat(departure.home, share);
    leaving.seam = 1 - readBeat(departure.seam, share);
    return leaving;
}
