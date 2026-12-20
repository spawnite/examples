import { pineTrunk } from "../forest/pineShape";
import { wardenBodyRadius } from "../creatures/kindScales";
import { heavyWardReach, type Knob } from "../night/table";
import { wardenZoneData } from "../weapons/wardenZones";
import { pineCommons, pineOpening, pineStreamHealth } from "./rules";

/** The fight's multiplier for the Warden's authored size and moves. */
export const pineBossScale = 1;

export const pineBossArrivalSeconds = 3;

//  The Warden of the Pine's last round as numbers: pure functions of the
//  counted players and their fire, so a test, the room and the bench read
//  the same answers. `src/pine/boss.ts` runs them from the third wave's
//  end. It is never killed: its health is the meter of the job in hand,
//  stopping a strike or bringing it to its knee.

/** The Warden's strike on the tree: one each `intervalSeconds` while a
 *  last wave runs and it stands, after a wind-up of `windUpSeconds` that
 *  every page plays as its blow clip stretched over the whole tell. */
export const pineBossStrike = {
    intervalSeconds: 12,
    windUpSeconds: 3,
} as const;

/** Health the Warden keeps under any meter: a hit never takes it lower,
 *  so it never falls to fire. Its meter is its health over this. */
export const pineBossFloor = 1;

/** The meter's share left, 1 full to 0 met, of a Warden at `current` of
 *  `maximum` health; 0 where no meter stands. */
export const readMeterShare = (current: number, maximum: number) =>
    maximum > pineBossFloor
        ? Math.min(
              Math.max(
                  (current - pineBossFloor) / (maximum - pineBossFloor),
                  0,
              ),
              1,
          )
        : 0;

/** Whether a Warden at `current` of `maximum` health has had its meter
 *  met: one stood, and hits took it to the floor. */
export const isMeterMet = (current: number, maximum: number) =>
    maximum > pineBossFloor && current <= pineBossFloor + 1e-6;

/** Stopping a strike: head damage in its wind-up of `fireSeconds` of the
 *  counted players' mean best fire for each `perPlayers` of them, so it
 *  is a job for about one in eight, at least `leastHealth`. The knob's
 *  start lets one player who reacts about a second into the tell stop it
 *  alone, a start revolver's fire at the head over the last 1.8 s of the
 *  3 s tell dealing 29.9. */
export const pineStagger = {
    fireSeconds: { start: 1.5, min: 1, max: 3 } as Knob,
    perPlayers: 8,
    leastHealth: 20,
} as const;

/** The head damage that stops a strike for the counted players' best
 *  fires `fires`, with the knob at `fireSeconds`. */
export function readStaggerNeed(
    fires: readonly number[],
    fireSeconds: number = pineStagger.fireSeconds.start,
) {
    let sum = 0;
    for (const fire of fires) sum += fire;
    const players = Math.max(fires.length, 1);
    return Math.max(
        fireSeconds *
            (sum / players) *
            Math.ceil(players / pineStagger.perPlayers),
        pineStagger.leastHealth,
    );
}

/** Bringing it to its knee: any damage in the gap between the two last
 *  waves of `fireSeconds` of the counted players' summed best fire, a
 *  third of the gap's 15 s by default, so about a third of the crowd
 *  firing through the whole gap meets it; at least `leastHealth`. */
export const pineKneelNeed = {
    fireSeconds: { start: 5, min: 1, max: 15 } as Knob,
    leastHealth: 60,
} as const;

/** The damage in the last round's gap that kneels it, for the counted
 *  players' best fires `fires` with the knob at `fireSeconds`. */
export function readKneelNeed(
    fires: readonly number[],
    fireSeconds: number = pineKneelNeed.fireSeconds.start,
) {
    let sum = 0;
    for (const fire of fires) sum += fire;
    return Math.max(fireSeconds * sum, pineKneelNeed.leastHealth);
}

/** The most seconds a kneel lasts: longer than its wave takes in play,
 *  since the room ends it as that wave is held, or the event ends. Every
 *  page reads its start as its end less these. */
export const pineKneel = { seconds: 600 } as const;

/** The most health one hit takes from the Warden at `current`: nothing
 *  while it kneels, a body hit nothing where only its head counts, and
 *  never below the floor, so nothing outside a meter. */
export function readBossHitCap(
    current: number,
    {
        isKneeling,
        isHeadOnly,
        isHead,
    }: { isKneeling: boolean; isHeadOnly: boolean; isHead: boolean },
) {
    if (isKneeling || (isHeadOnly && !isHead)) return 0;
    return Math.max(current - pineBossFloor, 0);
}

/** The share of the full flame a strike that lands takes, whatever the
 *  roads, one each `pineBossStrike.intervalSeconds`: the first knob. 4%
 *  each 12 s is a fifth of the flame a minute where no strike is stopped. */
export const pineBossBite = {
    share: { start: 0.04, min: 0.02, max: 0.06 } as Knob,
    intervalSeconds: pineBossStrike.intervalSeconds,
} as const;

/** The design's seconds between two bites, which the strike embers keep
 *  their supply a minute by: two embers at the least, or a bite's worth,
 *  each strike of 10 s. */
const designBiteSeconds = 10;

/** The embers one strike of `bite` scatters, where an ember restores
 *  `emberFlame`, as a share: the design's count each 10 s strike, scaled
 *  to the strikes every `pineBossBite.intervalSeconds`, so the clock
 *  scatters the design's embers a minute. `src/pine/boss.ts` carries the
 *  fraction to the next strike. */
export function readStrikeEmbers(bite: number, emberFlame: number) {
    const scale = pineBossBite.intervalSeconds / designBiteSeconds;
    return scale * Math.max(2, Math.round(bite / scale / emberFlame));
}

/** The flame the boss's bite takes from a full flame of `fullFlame`. */
export const readBossBite = (
    fullFlame: number,
    share: number = pineBossBite.share.start,
) => share * fullFlame;

/** K-4, M-19: the bench's knobs, in the order they move: the strike's
 *  bite, the fire that stops a strike and the fire that kneels it, then
 *  the stream's opening by the crowd and its top, then the stream's health
 *  by the crowd's fire, then the commons' top. */
export const pineBossKnobs = {
    biteShare: pineBossBite.share,
    staggerFireSeconds: pineStagger.fireSeconds,
    kneelFireSeconds: pineKneelNeed.fireSeconds,
    openingPerPlayers: pineOpening.perPlayers,
    openingMost: pineOpening.most,
    streamFireSeconds: pineStreamHealth.fireSeconds,
    commonsMost: pineCommons.most,
} as const;

/** The Warden's slam and the distances it pursues a defender at. */
export const pineBossBlow = {
    damage: 40,
    reach: 4 * pineBossScale,
    turnReach: heavyWardReach.turnReach * pineBossScale,
    leashReach: heavyWardReach.leashReach * pineBossScale,
    windUpSeconds: 1.2,
} as const;

/** How the Warden keeps to its tree: it hunts only a defender inside
 *  `leash` metres of the trunk's axis, gives one up after `huntSeconds`,
 *  and leaves a defender it gave up for `restSeconds`, so it cannot be
 *  drawn away from the tree. Provisional, tuned from play: the leash 10 to
 *  14 m, short of the stairs' feet at 14.3 m; the hunt 3 to 8 s; the rest
 *  5 to 15 s. */
export const pineBossHold = {
    leash: 12 * pineBossScale,
    huntSeconds: 5,
    restSeconds: 8,
} as const;

/** The Warden's attack on the tree. Distances measure from the edge of
 *  the trunk, where its body leaves room for the rings and embers. */
export const pineBossTree = {
    // Leave a small gap between the two colliders at arrival.
    footing: (wardenBodyRadius + 0.05) * pineBossScale,
    strikeReach: 2.6 * pineBossScale,
    emberReach: 2.6 * pineBossScale,
    returnSeconds: 3.5,
    recoverSeconds: 0.6,
} as const;

/** Seconds of the last frame of the Warden's zones timeline `name`: its
 *  clip's own length. */
const readClipEnd = (name: keyof typeof wardenZoneData.timelines) =>
    wardenZoneData.timelines[name].at(-1)?.[0] ?? 0;

/** Seconds a stopped strike staggers the Warden: its hit clips' own
 *  length, which it stands still through. */
export const pineStaggerSeconds = Math.max(
    readClipEnd("flinch-left"),
    readClipEnd("flinch-right"),
);

/** The Warden between its strikes, when no defender stands inside its
 *  leash: it turns in place by the whole quarters nearest the nearest
 *  defender it sees, counted from where it faces, each quarter one turn clip
 *  played whole over `quarterSeconds`, roars for `roarSeconds`, turns to
 *  the next it sees and turns back by quarters to the tree
 *  `leadMarginSeconds` before its wind-up. A defender within `faceRadians`
 *  of where it faces is roared at with no turn. A smaller turn, as it
 *  comes back to the trunk off true, runs at `turnRadiansPerSecond`, and
 *  it starts its wind-up facing the trunk within `facedRadians`. The
 *  longest gap's work, after the strike's recovery, is a half turn out
 *  and back with the roar and the wind-up: 0.6 + 1.2 + 1.33 + 1.2 + 0.2 +
 *  3 = 7.5 s of the 12 s. The two lengths are the clips' own. */
export const pineBossBetween = {
    quarterSeconds: readClipEnd("turn-left"),
    roarSeconds: readClipEnd("roar"),
    faceRadians: Math.PI / 4,
    turnRadiansPerSecond: (2 * Math.PI) / 3,
    facedRadians: Math.PI / 180,
    leadMarginSeconds: 0.2,
} as const;

/** `radians` wrapped into a half turn either way, from -pi to pi. */
export const wrapRadians = (radians: number) =>
    radians - 2 * Math.PI * Math.round(radians / (2 * Math.PI));

/** The whole quarter turns, left positive, nearest a turn of `radians`:
 *  none within `faceRadians`, at most two either way. */
export function readQuarters(radians: number) {
    const turn = wrapRadians(radians);
    if (Math.abs(turn) <= pineBossBetween.faceRadians) return 0;
    return Math.abs(turn) <= (3 * Math.PI) / 4 ? Math.sign(turn) : 2;
}

/** Seconds the Warden's turn of `radians` takes: its whole quarters at a
 *  turn clip each, then what is left under a quarter at its turn rate. */
export const readTurnSeconds = (radians: number) => {
    const quarters = readQuarters(radians);
    const left = wrapRadians(radians - (quarters * Math.PI) / 2);
    return (
        Math.abs(quarters) * pineBossBetween.quarterSeconds +
        Math.abs(left) / pineBossBetween.turnRadiansPerSecond
    );
};

/** Seconds before its strike's wind-up the Warden starts back for it: its
 *  walk's when it stands away from the trunk, else its turn back by
 *  `turnRadians` and the margin. */
export const readReturnLead = (isAtTrunk: boolean, turnRadians: number) =>
    isAtTrunk
        ? readTurnSeconds(turnRadians) + pineBossBetween.leadMarginSeconds
        : pineBossTree.returnSeconds;

/** What `isWardenRoarDue` reads, in game seconds. */
export interface WardenRoarAsk {
    nowSeconds: number;
    /** When its next strike lands. */
    dueAtSeconds: number;
    /** When it last roared; -1 for never. */
    roaredAtSeconds: number;
    /** `readReturnLead`'s answer where it stands. */
    leadSeconds: number;
    windUpSeconds: number;
}

/** Whether the Warden, facing a defender, roars now: once in each gap
 *  between two strikes, and only where the roar ends before it must turn
 *  back for the next. */
export const isWardenRoarDue = ({
    nowSeconds,
    dueAtSeconds,
    roaredAtSeconds,
    leadSeconds,
    windUpSeconds,
}: WardenRoarAsk) =>
    roaredAtSeconds <= dueAtSeconds - pineBossBite.intervalSeconds &&
    nowSeconds + pineBossBetween.roarSeconds + leadSeconds + windUpSeconds <=
        dueAtSeconds;

/** Metres from the Pine's axis to a yard spot that stands past the
 *  Warden's body where it strikes the tree, its far side and 0.9 m more,
 *  to a tenth of a metre: the bell's post and the Pine's chest
 *  (test/forest/pineShape.test.ts). It follows the trunk's solid, so a
 *  wider trunk moves them out with the Warden. */
export const pineYardSpot =
    Math.round(
        (pineTrunk.solidRadius +
            pineBossTree.footing +
            wardenBodyRadius +
            0.9) *
            10,
    ) / 10;

/** How the slam's tell draws on the ground: its reach's edge at this
 *  opacity as the tell starts, brightening to whole as it ends. */
export const slamTellLook = { leastOpacity: 0.45 } as const;

/** The slam's tell on the ground at `progress` through it, from 0 to 1:
 *  its reach's edge, a ring that grows from the boss's middle to that
 *  edge as the blow comes, and the opacity both draw at. */
export function readSlamTell(progress: number) {
    const share = Math.min(Math.max(progress, 0), 1);
    return {
        edgeRadius: pineBossBlow.reach,
        fillRadius: pineBossBlow.reach * share,
        opacity:
            slamTellLook.leastOpacity + (1 - slamTellLook.leastOpacity) * share,
    };
}
