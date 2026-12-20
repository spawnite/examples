import { measureLength } from "@spawnite/engine/core";
import { hasWave, markWave, maskWaves } from "../night/activity";
import { readTierHealth, wardGapSeconds, type Knob } from "../night/table";
import { gameValley } from "../lantern/valley";
import type { StreamPace } from "../night/stream";
import { PineEnd } from "./eventTrait";
import { sustainedFire } from "../weapons/sustainedFire";
import type { WeaponId } from "../weapons/arms";

export { PineEnd };

//  The Pine's event as numbers, the final design's K-3, K-4, R3-2, N3-01,
//  N3-02, N3-04, M-7 and M-45: pure functions of the counted players and
//  the clock, with no entity read, so a test, the room and the bench read
//  the same answers. `src/pine/event.ts` runs them on the siege's ward.

/** N3-01, K-4: seconds the bell rests after each end. */
const bellRests: Readonly<Record<PineEnd, number>> = {
    [PineEnd.Held]: 120 * 60,
    [PineEnd.Lost]: 30 * 60,
    [PineEnd.CalledOff]: 30 * 60,
    [PineEnd.Restart]: 30 * 60,
    [PineEnd.NewWorld]: 45 * 60,
};

/** Seconds the bell rests after `end`. */
export const readBellRest = (end: PineEnd) => bellRests[end];

/** The Unix seconds the bell rests until after `end` at `atSeconds`. */
export const readRestFrom = (end: PineEnd, atSeconds: number) =>
    atSeconds + readBellRest(end);

/** B-11, M-7: seconds a player who rang waits before ringing again in
 *  that world, whatever the outcome. */
export const ringerWaitSeconds = 120 * 60;

/** The Unix seconds a player who rang at `rungAtSeconds` may ring again. */
export const readRingerWait = (rungAtSeconds: number) =>
    rungAtSeconds + ringerWaitSeconds;

/** N3-02: game seconds from the ring to the end of the gather. */
export const gatherSeconds = 8 * 60;
/** The timed waves an event fights before its last round. */
export const timedWaves = 3;
/** The last round's waves, which come once the Warden rises at the tree
 *  after the timed waves; holding the last one wins the event. */
export const lastRoundWaves = 2;
/** Every wave an event fights, the timed and the last round's. */
export const pineWaves = timedWaves + lastRoundWaves;

/** Whether wave `wave`, from 1, is one of the last round's. */
export const isLastRoundWave = (wave: number) => wave > timedWaves;
/** N3-04: seconds from the first wave to the deadline, which loses. */
export const pineDeadlineSeconds = 15 * 60;
/** The Pine's ward (M-45): its radius, a top home's light so its rim reads
 *  as at home. The seconds between a wave's last creature falling and the
 *  next wave: the home ward's gap, which the design leaves to the build. */
export const pineWard: { readonly radius: Knob; readonly gapSeconds: Knob } = {
    radius: { start: 25, min: 16, max: 28 },
    gapSeconds: { start: wardGapSeconds, min: 0, max: 30 },
};

/** Metres from the Pine a wave's creatures come out at, down its road:
 *  just past the plaza's rim, so a wave walks in over the plaza's open
 *  ground from the road it came down. An estimate for the play check. */
export const pineSpawnBand = {
    from: gameValley.plazaRadius + 2,
    to: gameValley.plazaRadius + 12,
};

/** Metres a spawn point must stand inside the dark, the siege's own test. */
const spawnDarkMetres = 2;

/** The radius of the dark the event lays round the Pine: the least that
 *  covers the plaza and the spawn band, so its creatures come out in the
 *  dark and nothing past the band is darkened. */
export const pineDarkRadius = pineSpawnBand.to + spawnDarkMetres;

/** Whether `x`, `z` lies inside the dark the Pine's event lays. The fight
 *  also includes players in the short stay defined in `reach.ts`. */
export const isInPineDark = (x: number, z: number) =>
    measureLength(x - gameValley.pine.x, z - gameValley.pine.z) <=
    pineDarkRadius;

/** Why the Pine's bell does not ring. */
export enum BellRefusal {
    /** It rests after an end, or a new world's first minutes. */
    Resting = "resting",
    /** This player rang within `ringerWaitSeconds`. */
    RingerWaiting = "ringer-waiting",
    /** An event runs now. */
    Running = "running",
    /** The ringer stands outside the plaza. */
    OutsidePlaza = "outside-plaza",
    /** The valley has yet to reach dusk. */
    Day = "day",
}

/** What `judgeRing` reads. */
export interface RingOptions {
    nowSeconds: number;
    restEndsAtSeconds: number;
    /** Each player who rang, by account, and the Unix seconds they may
     *  ring again at. */
    ringAgainAtSeconds: Readonly<Record<string, number>>;
    account: string;
    isInPlaza: boolean;
    isRunning: boolean;
}

/** Whether `account` may ring the Pine's bell now: null where it rings,
 *  else the first refusal. */
export function judgeRing({
    nowSeconds,
    restEndsAtSeconds,
    ringAgainAtSeconds,
    account,
    isInPlaza,
    isRunning,
}: RingOptions): BellRefusal | null {
    if (isRunning) return BellRefusal.Running;
    if (!isInPlaza) return BellRefusal.OutsidePlaza;
    if (nowSeconds < restEndsAtSeconds) return BellRefusal.Resting;
    if (nowSeconds < (ringAgainAtSeconds[account] ?? -Infinity))
        return BellRefusal.RingerWaiting;
    return null;
}

/** `mask` with window `window`, from 0 at the first wave, marked active,
 *  in the wave mask's bits: the deadline's 30 windows fill it, and a
 *  window outside it marks nothing. */
export const markWindow = (mask: number, window: number) =>
    markWave(mask, window + 1);

/** Whether `mask` marks window `window` active. */
export const hasWindow = (mask: number, window: number) =>
    hasWave(mask, window + 1);

/** The windows a mask holds, one a bit. */
export const maskWindows = maskWaves;

/** K-4: the accounts of `windows` counted in window `window`, active in it
 *  or in the one before, in the record's order. */
export function countPine(
    windows: Readonly<Record<string, number>>,
    window: number,
): string[] {
    const counted: string[] = [];
    for (const account in windows) {
        const mask = windows[account];
        if (hasWindow(mask, window) || hasWindow(mask, window - 1))
            counted.push(account);
    }
    return counted;
}

/** K-4, M-41: the accounts a restart's settle counts, from each player's
 *  windows and the window the event stood in as the world's record last
 *  kept them: those active in that window or the one before. */
export function countAtRestart(
    windows: Readonly<Record<string, number>>,
    window: number,
): string[] {
    return window < 0 ? [] : countPine(windows, window);
}

/** The counted players as a whole number of 0 or more. */
const countPlayers = (counted: number) => Math.max(Math.round(counted), 0);

/** The roads the valley leads to the Pine, and so the most a wave comes
 *  down. */
export const pineRoadsMost = 4;

/** The road each lane comes down, by its index in the valley's road
 *  bearings: two roads stand opposite each other, and a third and fourth
 *  fill between them. */
export const pineRoadOrder = [0, 2, 1, 3] as const;

/** The valley's roads, by index, that `lanes` lanes come down. */
export const readOpenRoads = (lanes: number) =>
    pineRoadOrder.slice(0, Math.min(Math.max(lanes, 1), pineRoadsMost));

/** The roads a wave comes down for `counted` players: one for each, up to
 *  all four, and one for nobody counted too. */
export function readPineRoads(counted: number) {
    return Math.min(Math.max(countPlayers(counted), 1), pineRoadsMost);
}

/** One timed wave of the Pine's. */
export interface PineWave {
    commons: number;
    biters: number;
    runners: number;
    throwers: number;
    heavies: number;
}

/** R3-2, K-4: the commons a wave sends at the least and the most. Its
 *  top is a bench knob, `commonsMost`, today's 150 by default. */
export const pineCommons = {
    least: 6,
    perPlayer: 3,
    most: { start: 150, min: 6, max: 150 } as Knob,
} as const;

/** A stage's roles for the players it counts. The first brings hunters
 *  and flame-biters. Later stages add throwers, runners and first one,
 *  then two heavies per road. The last round's first wave is the third's
 *  hunters with twice its flame-biters and runners and no heavies, for
 *  the flame; its second the third's with twice its throwers, for the
 *  walls. */
export function composePineWave(
    wave: number,
    counted: number,
    commonsMost: number = pineCommons.most.start,
): PineWave {
    if (isLastRoundWave(wave)) {
        const third = composePineWave(timedWaves, counted, commonsMost);
        return wave === timedWaves + 1
            ? {
                  ...third,
                  biters: 2 * third.biters,
                  runners: 2 * third.runners,
                  heavies: 0,
              }
            : { ...third, throwers: 2 * third.throwers };
    }
    const players = countPlayers(counted);
    const commons = Math.min(
        Math.max(
            pineCommons.least + pineCommons.perPlayer * players,
            pineCommons.least,
        ),
        Math.max(commonsMost, pineCommons.least),
    );
    const roads = readPineRoads(players);
    const biters = Math.max(2, roads, Math.ceil(players / 20));
    if (wave <= 1)
        return { commons, biters, runners: 0, throwers: 0, heavies: 0 };
    const weight = wave === 2 ? 1 : 2;
    return {
        commons,
        biters,
        runners: weight * Math.max(1, Math.ceil(players / 14)),
        throwers: Math.max(1, Math.floor(players / 8)),
        heavies: weight * roads,
    };
}

/** A stage's opening, the creatures it puts out at once before its pace:
 *  one for each `perPlayers` counted at the event's start, from `least` to
 *  `most`, or `least` whatever the crowd with `perPlayers` at 0. One for
 *  each four up to 8 is provisional, from the opening round's bench
 *  In the wave test, a cap of 8 kept at most 8 alive at 40 and 100 players
 *  while stages were sized by activity. */
export const pineOpening = {
    least: 2,
    perPlayers: { start: 4, min: 0, max: 8 } as Knob,
    /** The most it opens with. */
    most: { start: 8, min: 2, max: 16 } as Knob,
} as const;

/** The opening for `counted` players at the event's start with the knobs
 *  at `perPlayers` and `most`. */
export function readPineOpening(
    counted: number,
    perPlayers: number = pineOpening.perPlayers.start,
    most: number = pineOpening.most.start,
) {
    if (perPlayers <= 0) return pineOpening.least;
    return Math.min(
        Math.max(
            Math.ceil(countPlayers(counted) / perPlayers),
            pineOpening.least,
        ),
        Math.max(most, pineOpening.least),
    );
}

/** A bench knob: the stream's commons and flame-biters sized, as the heavy
 *  is, in seconds of the counted players' summed best fire over the roads,
 *  read once at the event's start. 0, the default, keeps the tier's
 *  health. */
export const pineStreamHealth = {
    fireSeconds: { start: 0, min: 0, max: 8 } as Knob,
} as const;

/** A stream common's health for the players' best fires `fires` over
 *  `roads` with the knob at `fireSeconds`: the tier's where the knob is 0,
 *  else its seconds of their summed fire over the roads, at least the
 *  tier's. */
export function readStreamHealth(
    fires: readonly number[],
    roads: number,
    fireSeconds: number = pineStreamHealth.fireSeconds.start,
) {
    if (fireSeconds <= 0) return pineHealth.common;
    let sum = 0;
    for (const fire of fires) sum += fire;
    return Math.max(
        (fireSeconds * sum) / Math.max(roads, 1),
        pineHealth.common,
    );
}

/** The Pine uses its whole stage count to pace its remaining births.
 *  The first stage starts putting pressure on the flame early. The
 *  opening is hunters, so it never passes the stage's `hunters`. */
export function readPineStreamPace(
    wave: number,
    planned: number,
    asked: number = pineOpening.least,
    hunters = Infinity,
): StreamPace {
    const opening = Math.min(asked, hunters);
    const seconds = wave === 1 ? 140 : wave === 2 ? 145 : 125;
    const cadenceSeconds = seconds / Math.max(planned - opening, 1);
    return {
        opening,
        cadenceSeconds,
        threatGapSeconds: cadenceSeconds,
        threatFrom: wave === 1 ? 0.1 : undefined,
    };
}

/** A common's and a thrower's health at the Pine: tier 1's, 30 and 40. */
export const pineHealth = {
    common: readTierHealth(1).common,
    thrower: readTierHealth(1).thrower,
} as const;

/** K-4: a heavy's size, in seconds of the counted players' summed fire,
 *  and its least health. */
export const pineHeavy = { fireSeconds: 16, leastHealth: 180 } as const;

/** K-1, K-4: a player's best sustained fire, on the slow hand, a new
 *  player's, of the weapons `held`; 0 where none is in the table. */
export function readBestFire(held: Iterable<string>): number {
    let best = 0;
    for (const weapon of held)
        if (Object.hasOwn(sustainedFire, weapon))
            best = Math.max(best, sustainedFire[weapon as WeaponId].slow);
    return best;
}

/** K-4: a heavy's health for the counted players' best fires `fires`
 *  over `roads`: 16 s of their sum over the roads, at least 180, with no
 *  cap. */
export function readHeavyHealth(fires: readonly number[], roads: number) {
    let sum = 0;
    for (const fire of fires) sum += fire;
    return Math.max(
        (pineHeavy.fireSeconds * sum) / Math.max(roads, 1),
        pineHeavy.leastHealth,
    );
}

/** R3-2, K-4: the full flame for `counted` players, 100 x (1 + 0.25 (N -
 *  1)). */
export const readPineFlame = (counted: number) =>
    100 * (1 + 0.25 * (countPlayers(counted) - 1));

/** `flame` of a full flame `fromFull` as a share of `toFull`, so a
 *  recount keeps the flame's fraction. */
export const rescaleFlame = (
    flame: number,
    fromFull: number,
    toFull: number,
) => (fromFull === toFull ? flame : (flame * toFull) / fromFull);

/** K-4: a heavy's blow on the Pine's ward: the share of the full flame it
 *  takes, over the roads, and the seconds between blows. */
export const pineHeavyBlow = { share: 0.01, intervalSeconds: 4 } as const;

/** K-4: the flame a heavy's blow takes from a full flame of `fullFlame`
 *  with `roads` roads open. */
export const readHeavyBite = (fullFlame: number, roads: number) =>
    (pineHeavyBlow.share * fullFlame) / Math.max(roads, 1);
