import { MathUtils, Vector3 } from "three";
import { cosine, sine } from "@spawnite/engine/core";
import { WeaponId } from "./arms";
import { gunClip, gunClips, readReloadPlay } from "./gunClips";
import { revolverModel, rifleModel } from "./gunModels";
import {
    type Triple,
    actionKeys,
    readKeyFrame,
    type GunMotion,
    smooth,
    sampleKeys,
} from "./gunKeys";

//  The guns' moving parts and what a hand carries, read by the view on
//  every page from the step's records and the action's own seconds: the
//  rifle's bolt, the revolver's break and its spent cases, the rounds and
//  the stripper clip in the hands, and where a reload's play starts.

/** The rifle's bolt knob in the gun's axes at `travel` of the bolt's run
 *  back, as `HeldGun` runs its bolt. */
export function readBoltKnob(out: Vector3, travel: number) {
    const angle = readBoltTurn(travel);
    return out.set(
        bolt.at[0] + bolt.knob[0] * cosine(angle),
        bolt.at[1] + bolt.knob[0] * sine(angle),
        bolt.at[2] + bolt.knob[2] + travel * bolt.travel,
    );
}

/** The share of the bolt's run back `seconds` into `action`, a play
 *  `playSeconds` old: the rechamber's stroke after a shot, or held open
 *  through a reload. */
export function readActionBoltTravel(
    action: string | null,
    seconds: number,
    playSeconds = seconds,
) {
    return action === "blackwood-rifle-rechamber"
        ? readBoltTravel(seconds)
        : readReloadBoltTravel(action, seconds, playSeconds);
}

/** The rifle's bolt: its pivot on the bore in the gun's axes, its knob
 *  from it with the handle level, the handle's turn at rest, down beside
 *  the stock, and how far it lifts to open, when its stroke starts after a
 *  shot, how long it takes and how far it runs back. The stroke yanks the
 *  bolt back in `backSeconds`, holds it open `openSeconds`, and runs it
 *  home over the rest, so a still shows the open action, as Hunt's Mosin
 *  and Red Dead Redemption 2's bolt rifles work it (from memory). The
 *  sounds' open and lock stay on the stroke's ends. The model is
 *  `blackwood-rifle-bolt`, built about the same pivot. */
export const bolt = {
    at: [0, 0.034, 0],
    knob: [0.065, 0, 0.042],
    restRadians: -0.65,
    liftRadians: 1.4,
    startSeconds: 0.3,
    strokeSeconds: 0.8,
    backSeconds: 0.25,
    openSeconds: 0.2,
    travel: 0.085,
} as const;

/** The share of the bolt's run back `sinceShot` seconds after a shot:
 *  eased back, held open, then eased home by the stroke's end. */
export function readBoltTravel(sinceShot: number) {
    const into = sinceShot - bolt.startSeconds;
    if (!(into > 0 && into < bolt.strokeSeconds)) return 0;
    if (into < bolt.backSeconds) return smooth(into / bolt.backSeconds);
    const homeFrom = bolt.backSeconds + bolt.openSeconds;
    if (into < homeFrom) return 1;
    return 1 - smooth((into - homeFrom) / (bolt.strokeSeconds - homeFrom));
}

/** Seconds after a shot the spent case leaves the action: as the bolt
 *  reaches the back of its stroke and the extractor throws it clear. */
export const caseEjectSeconds = bolt.startSeconds + 0.85 * bolt.backSeconds;

/** When the bolt stands open through each rifle reload's clip, in seconds:
 *  lifted and drawn back as it starts, home as the last round goes in, as
 *  the right hand's keys in `gunHolds.json` work it. */
const reloadBoltOpen: Record<string, readonly [number, number]> = {
    "blackwood-rifle-reload": [0.15, 2.8],
    "blackwood-rifle-top-up": [0, 2.5],
};

/** Seconds before `action`'s clip ends that its bolt locks home: a
 *  stripper clip's before the clip's last move, a top-up's as its last
 *  round goes in. 0 for a clip that works no bolt. */
export function readReloadBoltLockLead(action: string) {
    const open = reloadBoltOpen[action];
    const clip = gunClips.find(
        (each) => gunClip(each.gun, each.action) === action,
    );
    return open && clip ? clip.lengthSeconds - open[1] : 0;
}

/** Seconds the bolt takes to open or close through a reload: the last
 *  round is seated before the top-up's close starts. */
const reloadBoltSeconds = 0.15;

/** The share of the bolt's run back `seconds` into `action`'s clip, a
 *  play `playSeconds` old: open through a rifle reload, closed outside one.
 *  A play that starts partway into its clip, such as a top-up of fewer
 *  rounds, works the bolt open over its own first seconds. */
export function readReloadBoltTravel(
    action: string | null,
    seconds: number,
    playSeconds = seconds,
) {
    const open = action ? reloadBoltOpen[action] : undefined;
    if (!open) return 0;
    const opening =
        (Math.min(seconds, playSeconds) - open[0]) / reloadBoltSeconds;
    const closing = (open[1] - seconds) / reloadBoltSeconds;
    return MathUtils.clamp(Math.min(opening, closing), 0, 1);
}

/** The most rounds the right hand carries at once through each rifle
 *  reload: a stripper clip of every round the reload loads, or the
 *  top-up's one at a time. */
const roundsAtOnce: Record<string, number> = {
    "blackwood-rifle-reload": Infinity,
    "blackwood-rifle-top-up": 1,
};

/** How many rounds the right hand carries `seconds` into `action`: from
 *  each key that takes it to the pouch on his body through the run of gun
 *  points after it, which lift them into sight and press them home, to the
 *  run's last. `inReload` is the rounds the reload loads, the room's count
 *  or the gun's magazine where the page does not know it. None outside a
 *  rifle reload. */
export function readCarriedRounds(
    action: string | null,
    seconds: number,
    inReload: number,
) {
    const most = action ? roundsAtOnce[action] : undefined;
    if (!action || !most) return 0;
    const rounds = Math.min(most, inReload);
    const keys = (actionKeys[action] ?? []).filter(
        (key) => key.right !== undefined,
    );
    for (const [index, key] of keys.entries()) {
        if (typeof key.right !== "object" || !("body" in key.right)) continue;
        let last = index;
        while (Array.isArray(keys[last + 1]?.right)) last++;
        const pressed = keys[last];
        if (last > index && seconds >= key.t && seconds < pressed.t)
            return rounds;
    }
    return 0;
}

/** Where the stripper clip stands seated in its guide over the action,
 *  `seconds` into `action`, in the gun's axes: its top round's middle as
 *  the press starts, from that key until the bolt starts home, when the
 *  clip goes. The thumb strips the rounds down out of it, as Hunt's Mosin
 *  and every charger-loaded rifle loads (from memory). Null while the clip
 *  rides in the hand, for a top-up's single rounds, for a reload of one
 *  round, which `inReload` names as `readCarriedRounds` reads it, and
 *  outside a reload. */
export function readClipSeat(
    action: string | null,
    seconds: number,
    inReload: number,
): Triple | null {
    const open = action ? reloadBoltOpen[action] : undefined;
    const clip = action ? Math.min(roundsAtOnce[action] ?? 0, inReload) : 0;
    if (!action || !open || clip <= 1) return null;
    const keys = (actionKeys[action] ?? []).filter(
        (key) => key.right !== undefined,
    );
    for (const [index, key] of keys.entries()) {
        if (typeof key.right !== "object" || !("body" in key.right)) continue;
        let last = index;
        while (Array.isArray(keys[last + 1]?.right)) last++;
        const start = keys[last - 1];
        if (last - index < 2 || !start || !Array.isArray(start.right)) continue;
        if (seconds < start.t || seconds >= open[1] - reloadBoltSeconds)
            continue;
        const [x, y, z] = start.right as Triple;
        const [dx, dy, dz] = rifleModel.rounds.fromHand;
        return [x + dx, y + dy, z + dz];
    }
    return null;
}

/** The rounds of the last few reloads the room named, by the play that
 *  loads them. */
export type ReloadRounds = Map<number, number>;

/** Plays a page keeps the rounds of: more than a page falls behind. */
const keptPlays = 4;

/** The rounds the reload the body draws, `drawnPlay`, loads: each play the
 *  room's `pose` names is kept in `kept` with its rounds, so a page that
 *  draws a play after the room moved on, as another player's page draws a
 *  moment behind, still knows them. The last few are kept, and the play
 *  drawn now whatever its age. None known reads as a full clip. */
export function keepReloadRounds(
    kept: ReloadRounds,
    drawnPlay: number | null,
    pose: { play: number; rounds: number } | undefined,
) {
    if (pose && pose.rounds > 0 && kept.get(pose.play) !== pose.rounds) {
        kept.delete(pose.play);
        kept.set(pose.play, pose.rounds);
        //  The oldest go first, never the play the body draws now.
        for (const play of kept.keys()) {
            if (kept.size <= keptPlays) break;
            if (play !== drawnPlay) kept.delete(play);
        }
    }
    return drawnPlay === null ? undefined : kept.get(drawnPlay);
}

/** Radians the bolt's handle stands turned about the bore at `travel` of
 *  its run: down at rest, lifted over the run's first third, then drawn
 *  back level. */
export function readBoltTurn(travel: number) {
    return bolt.restRadians + Math.min(1, travel * 3) * bolt.liftRadians;
}

/** Seconds into a play's opening the extractor throws the spent cases: as
 *  the break reaches open, where the opening keys `hinge` 1. */
export const revolverCasesSeconds = 0.12;

/** Seconds past the extractor's throw a page that first draws the play
 *  still throws the cases: later, the cases are already on the ground. */
const casesLateSeconds = 0.2;

/** Whether a pose `playSeconds` into the reload's clip throws the cases.
 *  `lastSeconds` is the same play's seconds at the body's pose before, with
 *  the body on the screen between the two, else undefined. Between two
 *  such poses the throw is due on the first past it, however far apart
 *  they stand. A play's first pose, or the first after the body was off
 *  the screen, throws up to `casesLateSeconds` of the page's clock late,
 *  which the clip covers at its `speed`. */
export function isCasesThrowDue(
    playSeconds: number,
    lastSeconds: number | undefined,
    speed = 1,
) {
    if (playSeconds < revolverCasesSeconds) return false;
    if (lastSeconds !== undefined) return lastSeconds < revolverCasesSeconds;
    return playSeconds < revolverCasesSeconds + casesLateSeconds * speed;
}

/** When the extractor throws a keeper's reload cases, over the body's
 *  poses and its clip clock, as `createCasesWatch` makes it. */
export interface CasesWatch {
    /** The reload's play and seconds the last ordinary pose on the screen
     *  drew, which the throw is timed between: no play once the body left
     *  the screen or its clocks waited. */
    last: { play: number | null; seconds: number };
    /** What the frame's latest pose drew, an ordinary one's or a
     *  capture's, until its clip clock says which. */
    posed: { play: number | null; seconds: number };
    /** The throw that pose found due, and the clip's speed then. */
    due: { isDue: boolean; play: number; seconds: number; speed: number };
    /** The play whose cases an ordinary pose threw, and its seconds then:
     *  a pose of that count earlier in the clip is a later play a
     *  correction gave the count to. */
    thrown: { play: number | null; seconds: number };
}

export function createCasesWatch(): CasesWatch {
    return {
        last: { play: null, seconds: 0 },
        posed: { play: null, seconds: 0 },
        due: { isDue: false, play: 0, seconds: 0, speed: 1 },
        thrown: { play: null, seconds: 0 },
    };
}

/** Starts a pose of the body: what a capture's pose before it found, which
 *  no clip clock followed, is forgotten. */
export function beginCasesPose(watch: CasesWatch) {
    watch.posed.play = null;
    watch.due.isDue = false;
}

/** Notes the reload `play` a pose draws `seconds` into its clip at `speed`,
 *  null for none, and returns whether it finds the cases' throw due, which
 *  the frame's clip clock settles. */
export function noteCasesPose(
    watch: CasesWatch,
    play: number | null,
    seconds: number,
    speed: number,
) {
    //  The count earlier in the clip than its throw: a later play a
    //  correction gave the count to.
    if (play === watch.thrown.play && seconds < watch.thrown.seconds)
        watch.thrown.play = null;
    const isDue =
        play !== null &&
        play !== watch.thrown.play &&
        isCasesThrowDue(
            seconds,
            watch.last.play === play ? watch.last.seconds : undefined,
            speed,
        );
    if (isDue) {
        watch.due.isDue = true;
        watch.due.play = play;
        watch.due.seconds = seconds;
        watch.due.speed = speed;
    }
    watch.posed.play = play;
    watch.posed.seconds = seconds;
    return isDue;
}

/** Settles the throw on the body's clip clock, which follows an ordinary
 *  pose and never a capture's: whether the cases leave now. */
export function settleCasesClock(
    watch: CasesWatch,
    {
        isPosed,
        isHidden,
        wasResumed,
    }: { isPosed: boolean; isHidden: boolean; wasResumed: boolean },
) {
    //  What the body drew before it left the screen or waited times
    //  nothing.
    if (isHidden || wasResumed) watch.last.play = null;
    if (!isPosed) return false;
    //  The pose just made is the ordinary one: a pose back from waiting
    //  throws only within the late window, and is the next one's sample.
    const { due, posed } = watch;
    const isThrown =
        due.isDue &&
        !isHidden &&
        (!wasResumed || isCasesThrowDue(due.seconds, undefined, due.speed));
    //  Only a throw made counts: one declined on a return leaves the
    //  count to a later play.
    if (isThrown) {
        watch.thrown.play = due.play;
        watch.thrown.seconds = due.seconds;
    }
    due.isDue = false;
    if (!isHidden) {
        watch.last.play = posed.play;
        watch.last.seconds = posed.seconds;
    }
    return isThrown;
}

/** Written in place by `placeOnBreak`. */
const hingeAt = new Vector3();

/** Writes into `out` the gun point `at`, in the gun's axes with the break
 *  shut, on the revolver's break standing `share` open, from 0 shut to 1:
 *  turned down about the hinge's pin as the view turns the break. */
export function placeOnBreak(out: Vector3, at: Triple, share: number) {
    const hinge = revolverModel.barrelAssembly.at;
    return out
        .set(at[0] - hinge[0], at[1] - hinge[1], at[2] - hinge[2])
        .applyAxisAngle(gunRight, revolverModel.openRadians * share)
        .add(hingeAt.set(hinge[0], hinge[1], hinge[2]));
}

const gunRight = new Vector3(1, 0, 0);

/** How far the revolver's break stands open through `motion`'s action, from
 *  0 shut to 1 open: as its keys open it, or as far as the page opened it
 *  ahead of the room's clip, whichever is further. */
export function readBreakShare(motion: GunMotion) {
    const ahead = motion.breakShare ?? 0;
    if (!motion.action) return ahead;
    const { keys, seconds } = readKeyFrame(motion);
    const sample = sampleKeys(keys, seconds, "hinge");
    if (!sample) return ahead;
    return Math.max(
        ahead,
        MathUtils.lerp(sample.from ?? 0, sample.to ?? 0, sample.share),
    );
}

/** The rounds the left hand carries through `motion`'s action: what the
 *  last key at or before it that names `leftRounds` says. */
export function readLeftRounds(motion: GunMotion) {
    if (!motion.action) return 0;
    const { keys, seconds } = readKeyFrame(motion);
    let rounds = 0;
    for (const key of keys) {
        if (key.t > seconds) break;
        if (key.leftRounds !== undefined) rounds = key.leftRounds;
    }
    return rounds;
}

/** The speed a reload of `rounds` with `loaded` in the gun plays its clip
 *  at, as `readReloadPlay` reads it: 1 for none. */
export function readPlaySpeed(
    gun: WeaponId,
    rounds: number | undefined,
    loaded = 0,
) {
    if (rounds === undefined) return 1;
    return readReloadPlay(gun, loaded, rounds).speed ?? 1;
}

/** Seconds into its clip a play of `gun`'s reload started, which its
 *  opening is timed from: the start `readReloadPlay` gives the rounds the
 *  room planned, `rounds`, with `loaded` already in, which picks a rifle's
 *  top-up over its clip. A play whose rounds the page does not know reads
 *  as the whole clip, so a page that first draws it late never opens it
 *  again. */
export function readPlayStartSeconds(
    gun: WeaponId,
    rounds: number | undefined,
    loaded = 0,
) {
    if (rounds === undefined) return 0;
    return readReloadPlay(gun, loaded, rounds).start;
}

/** What `watchLoadClose` keeps between frames: when the player's own
 *  reload last started, whether it was running, the play the body draws,
 *  and the start of the reload that play belongs to. */
export interface LoadWatch {
    reloadAt: number;
    wasReloading: boolean;
    play: number | null;
    playReloadAt: number;
}

/** A watch with no reload seen. */
export const createLoadWatch = (): LoadWatch => ({
    reloadAt: -Infinity,
    wasReloading: false,
    play: null,
    playReloadAt: -Infinity,
});

/** What `watchLoadClose` reads each frame: the page's seconds, whether the
 *  player's own reload runs, the reload play the body draws, if any, and
 *  the page's seconds of the gun's last shot, if any. */
export interface LoadCloseFrame {
    now: number;
    isReloading: boolean;
    play: number | null;
    shotAt: number | null;
}

/** Whether the player's own shot closed the reload the body draws, before
 *  the room's hold replaces its clip: a shot after the start of the reload
 *  that play belongs to, the latest one started before the page drew it. */
export function watchLoadClose(
    watch: LoadWatch,
    { now, isReloading, play, shotAt }: LoadCloseFrame,
) {
    if (isReloading && !watch.wasReloading) watch.reloadAt = now;
    watch.wasReloading = isReloading;
    if (play !== watch.play) {
        watch.play = play;
        watch.playReloadAt = watch.reloadAt;
    }
    return play !== null && shotAt !== null && shotAt > watch.playReloadAt;
}
