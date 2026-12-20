import { createStartDeadline } from "./deadline";
import { pointEffects } from "../views/effects/pointEffectDefinitions";
import {
    AudioBusName,
    defineSoundConcurrency,
    findAudioMixer,
    playSound,
    playSoundIfReady,
    preloadSound,
    runAfterLoadingScreen,
    type Entity,
    type World,
} from "@spawnite/engine";
import {
    ballBoard1,
    ballBoard2,
    ballHeavy1,
    ballHeavy2,
    ballLight1,
    ballLight2,
    ballMedium1,
    ballMedium2,
    ballNet1,
    ballNet2,
    ballSand1,
    ballSand2,
    ballSand3,
    ballSand4,
    ballSandHeavy1,
    ballSandHeavy2,
    ballSandHeavy3,
    ballVolleyHeavy1,
    ballVolleyHeavy2,
    ballVolleyLight1,
    ballVolleyLight2,
    ballVolleyMedium1,
    ballVolleyMedium2,
    carAirJump,
    carAirJumpRam,
    carAirJumpSwell,
    carBoostBurnerLoop,
    carBoostBurnerStart,
    carBoostBurnerTail,
    carBoostIgnitionLoop,
    carBoostIgnitionStart,
    carBoostIgnitionTail,
    carBoostRushLoop,
    carBoostRushStart,
    carBoostRushTail,
    carBoostJetLoop,
    carBoostJetStart,
    carBoostJetTail,
    carEngineIdle,
    carEngineOff1,
    carEngineOff2,
    carEngineOn1,
    carEngineOn2,
    carEngineOn3,
    carFlip1,
    carFlip2,
    carFlipAir1,
    carFlipAir2,
    carFlipSwish1,
    carFlipSwish2,
    carFlipWhirl1,
    carFlipWhirl2,
    carJump1,
    carJump2,
    carJumpRam1,
    carJumpRam2,
    carJumpSwell1,
    carJumpSwell2,
    carLand1,
    carLand2,
    carLandSand1,
    carLandSand2,
    carLandSand3,
    carLiftBurnerLoop,
    carLiftBurnerStart,
    carLiftBurnerTail,
    carLiftRushLoop,
    carLiftRushStart,
    carLiftRushTail,
    carLiftJetLoop,
    carLiftJetStart,
    carLiftJetTail,
    countGo,
    countTick,
    endCrowdLoop,
    endFarCrowdLoop,
    endLossPhrase,
    endWinHorn,
    pointCrowd,
    setPressEmpty,
    setPressTook,
    touchLocked,
    touchThird,
} from "@spawnite/assets/sounds";
import type { Vector3Like } from "three";
import type { HitGrade } from "../ball/hitRule";
import { readLocalCar } from "../car/car";
import { readPrivateLeave } from "../lobby/privateLeave";
import { readTuning } from "../tuning/tuning";
import type { Bounce } from "./bounce";
import type { CountBeat } from "./countBeats";
import type { EngineLoop } from "./engine";
import { createClipCurve } from "./clip";
import {
    FlipCandidate,
    HitCandidate,
    JumpCandidate,
    useFlipCandidate,
    useHitCandidate,
    useJumpCandidate,
} from "./movePicks";
import type { ThrusterFiles, ThrusterPair } from "./boosterPlays";
import { PracticeCue, practiceFiles, readPracticeSound } from "./practiceCues";
import { BoostCandidate, useBoostCandidate } from "./thrusters";
import { CourseCue, type CourseSound } from "./courseCues";
import {
    CueName,
    otherCarLevel,
    readBounceCue,
    readHitCue,
    readThudCue,
    readMoveCues,
    type Cue,
    type MoveMoment,
} from "./cues";

//  The court's one-shots as the engine plays them: each sound's
//  recordings, how many sound at once and how far each carries. What plays
//  and how loud is `cues.ts`'s.

/** The sounds whose candidates the page picks between. */
type PickedCue = CueName.Flip | CueName.Jump | CueName.AirJump | HitCue;

/** The ball hit's grades. */
type HitCue = CueName.HitLight | CueName.HitMedium | CueName.HitHeavy;

/** Each sound's recordings but the picked ones', which `flipFiles`,
 *  `jumpFiles` and `hitFiles` hold. */
const takes: Readonly<Record<Exclude<CueName, PickedCue>, readonly string[]>> =
    {
        [CueName.BounceSand]: [ballSand1, ballSand2, ballSand3, ballSand4],
        [CueName.BounceSandHeavy]: [
            ballSandHeavy1,
            ballSandHeavy2,
            ballSandHeavy3,
        ],
        [CueName.BounceBoard]: [ballBoard1, ballBoard2],
        [CueName.BounceNet]: [ballNet1, ballNet2],
        [CueName.Land]: [carLand1, carLand2],
        [CueName.LandSand]: [carLandSand1, carLandSand2, carLandSand3],
    };

/** Each flip candidate's recordings. */
const flipFiles: Readonly<Record<FlipCandidate, readonly string[]>> = {
    [FlipCandidate.Air]: [carFlipAir1, carFlipAir2],
    [FlipCandidate.Swish]: [carFlipSwish1, carFlipSwish2],
    [FlipCandidate.Whoosh]: [carFlip1, carFlip2],
    [FlipCandidate.Whirl]: [carFlipWhirl1, carFlipWhirl2],
};

/** Each jump candidate's recordings of the first jump and of the jump in
 *  the air. */
const jumpFiles: Readonly<
    Record<
        JumpCandidate,
        Readonly<Record<CueName.Jump | CueName.AirJump, readonly string[]>>
    >
> = {
    [JumpCandidate.Knock]: {
        [CueName.Jump]: [carJump1, carJump2],
        [CueName.AirJump]: [carAirJump],
    },
    [JumpCandidate.Swell]: {
        [CueName.Jump]: [carJumpSwell1, carJumpSwell2],
        [CueName.AirJump]: [carAirJumpSwell],
    },
    [JumpCandidate.Ram]: {
        [CueName.Jump]: [carJumpRam1, carJumpRam2],
        [CueName.AirJump]: [carAirJumpRam],
    },
};

/** Each hit candidate's recordings at each grade. */
const hitFiles: Readonly<
    Record<HitCandidate, Readonly<Record<HitCue, readonly string[]>>>
> = {
    [HitCandidate.Volley]: {
        [CueName.HitLight]: [ballVolleyLight1, ballVolleyLight2],
        [CueName.HitMedium]: [ballVolleyMedium1, ballVolleyMedium2],
        [CueName.HitHeavy]: [ballVolleyHeavy1, ballVolleyHeavy2],
    },
    [HitCandidate.Punch]: {
        [CueName.HitLight]: [ballLight1, ballLight2],
        [CueName.HitMedium]: [ballMedium1, ballMedium2],
        [CueName.HitHeavy]: [ballHeavy1, ballHeavy2],
    },
};

/** The recordings `name` plays: the picked candidate's where the page
 *  picks between them. */
function readTakes(name: CueName) {
    if (name === CueName.Flip)
        return flipFiles[useFlipCandidate.getState().candidate];
    if (name === CueName.Jump || name === CueName.AirJump)
        return jumpFiles[useJumpCandidate.getState().candidate][name];
    if (
        name === CueName.HitLight ||
        name === CueName.HitMedium ||
        name === CueName.HitHeavy
    )
        return hitFiles[useHitCandidate.getState().candidate][name];
    return takes[name];
}

/** Each engine loop's file. */
export const engineFiles: Readonly<Record<EngineLoop, string>> = {
    idle: carEngineIdle,
    on1: carEngineOn1,
    on2: carEngineOn2,
    on3: carEngineOn3,
    off1: carEngineOff1,
    off2: carEngineOff2,
};

/** The jet's lift, which the ignition plays too. */
const jetLift: ThrusterFiles = {
    start: carLiftJetStart,
    loop: carLiftJetLoop,
    tail: carLiftJetTail,
};

/** Each candidate's boost and lift. */
export const thrusterFiles: Readonly<Record<BoostCandidate, ThrusterPair>> = {
    [BoostCandidate.Ignition]: {
        boost: {
            start: carBoostIgnitionStart,
            loop: carBoostIgnitionLoop,
            tail: carBoostIgnitionTail,
        },
        lift: jetLift,
    },
    [BoostCandidate.Burner]: {
        boost: {
            start: carBoostBurnerStart,
            loop: carBoostBurnerLoop,
            tail: carBoostBurnerTail,
        },
        lift: {
            start: carLiftBurnerStart,
            loop: carLiftBurnerLoop,
            tail: carLiftBurnerTail,
        },
    },
    [BoostCandidate.Jet]: {
        boost: {
            start: carBoostJetStart,
            loop: carBoostJetLoop,
            tail: carBoostJetTail,
        },
        lift: jetLift,
    },
    [BoostCandidate.Rush]: {
        boost: {
            start: carBoostRushStart,
            loop: carBoostRushLoop,
            tail: carBoostRushTail,
        },
        lift: {
            start: carLiftRushStart,
            loop: carLiftRushLoop,
            tail: carLiftRushTail,
        },
    },
};

/** The six files of `candidate`'s boost and lift. */
function readThrusterSet(candidate: BoostCandidate) {
    const { boost, lift } = thrusterFiles[candidate];
    return [
        boost.loop,
        boost.start,
        boost.tail,
        lift.loop,
        lift.start,
        lift.tail,
    ];
}

/** No two plays of a recording at one pitch. */
const pitch = [0.95, 1.05] as const;

/** The ball's sounds, over every other. A hit has no cooldown: the flash's
 *  own history gives each launch one, and a contested guess the room accepts
 *  at once is heard in full over its tap. Nor has a bounce, so the net and the
 *  sand under it both sound: `bounce.ts` drops a rattle's. */
const hits = defineSoundConcurrency({
    name: "ball hits",
    maxCount: 3,
    priority: 3,
});
const bounces = defineSoundConcurrency({
    name: "ball bounces",
    maxCount: 3,
    priority: 2,
});
/** Each car's boost and lift starts and tails, two at a time a car. */
const thrusters = defineSoundConcurrency({
    name: "car thrusters",
    maxCount: 2,
    limitPerEntity: true,
});
/** The match's end: a sting, one at a time. */
const endCues = defineSoundConcurrency({
    name: "match end",
    maxCount: 1,
});
/** Each car's own moves, so one car's never take another's voice. The
 *  player's own follow no entity and count in a group of their own. */
const moves = defineSoundConcurrency({
    name: "car moves",
    maxCount: 4,
    limitPerEntity: true,
});

/** Metres from the camera within which a sound is at its level, each past
 *  the chase camera's distance from the car it follows: from there it
 *  halves with each doubling, so the far half of the court stays audible. */
const ballReach = 9;
export const carReach = 6;

/** Points in the soft clip's curve. */
const clipPoints = 4097;

/** Keeps the effects under full scale: a compressor, then a soft clip for
 *  what its 1 ms attack lets through (`clip.ts`). A smash and a flip beside
 *  three hard landings would pass full scale by 3 dB, and peak at -0.3 dBFS
 *  through the compressor alone. On their own bus, so a loud moment turns
 *  down no voice, menu or music. Web Audio's compressor gives a steady 1.7 dB
 *  of level back at these settings, so the levels in `cues.ts` are heard that
 *  much louder, and 6 ms later. Answers what takes it off. */
function limitEffects() {
    const mixer = findAudioMixer();
    if (!mixer) return () => undefined;
    const limiter = mixer.context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    const clip = mixer.context.createWaveShaper();
    clip.curve = createClipCurve(clipPoints);
    //  Not oversampled: each sample goes through the curve as it is, so no
    //  resampling filter can lift one past the curve's ceiling.
    clip.oversample = "none";
    limiter.connect(clip);
    return mixer.buses[AudioBusName.Effects].addEffect({
        input: limiter,
        output: clip,
    });
}

/** The page's one deadline for the cars' engines, 2 s after the court's
 *  first preload starts, by which their files have decoded, so a car's
 *  loops render in one pass and start in one commit, in step. A car that
 *  mounts before it waits for it, and one that mounts after starts at once.
 *  ponytail: the engine has no shared start for effects Sounds and gives
 *  no word that a preload has finished. A file that decodes after the
 *  deadline starts out of step, which roughens the crossfades until the
 *  loops mount again in the next room. A shared start or a preload
 *  completion signal would replace the deadline. */
export const engineStart = createStartDeadline(2);

/** Starts the court's sound once the loading screen has gone: loads every file,
 *  arms the engines' deadline and puts the limiter on the effects. The set adds nothing to the player's wait
 *  for the first frame, and is decoded well before a first rally. Answers what
 *  ends it. */
export function startCourtSounds() {
    preloadSound(
        [
            //  First, for a page whose screen lifts as a count runs.
            countTick,
            countGo,
            ...Object.values(engineFiles),
            ...readThrusterSet(useBoostCandidate.getState().candidate),
            ...Object.values(takes).flat(),
            ...Object.values(flipFiles).flat(),
            ...Object.values(jumpFiles).flatMap((each) =>
                Object.values(each).flat(),
            ),
            ...Object.values(hitFiles).flatMap((each) =>
                Object.values(each).flat(),
            ),
            ...Object.values(endFiles),
            ...readPointEffectFiles(),
            pointCrowd,
            ...practiceFiles,
            ...Object.values(setPressFiles),
            touchLocked,
            touchThird,
        ],
        { afterLoadingScreen: true },
    );
    //  Another candidate's files load as it is picked.
    const unpick = useBoostCandidate.subscribe((state, before) => {
        if (state.candidate !== before.candidate)
            preloadSound(readThrusterSet(state.candidate), {
                afterLoadingScreen: true,
            });
    });
    const unstart = runAfterLoadingScreen(() => {
        engineStart.arm();
        return limitEffects();
    });
    return () => {
        unpick();
        unstart();
    };
}

/** The match's end: the win's sting, the loss's phrase, the winners'
 *  crowd's loop and the same crowd heard from far off, at their files'
 *  levels. */
export const endFiles = {
    win: endWinHorn,
    loss: endLossPhrase,
    crowd: endCrowdLoop,
    farCrowd: endFarCrowdLoop,
};

/** Sounds a sting of the match's end, heard the same everywhere, only
 *  where its file has decoded: a page that loaded it in the match's last
 *  seconds plays none rather than one late over the scoreboard. */
export function playEndCue(url: string) {
    return playSoundIfReady(url, { concurrency: endCues });
}

/** The serve's count, one beat at a time. */
const countCues = defineSoundConcurrency({
    name: "serve count",
    maxCount: 1,
});

/** Sounds a beat of the serve's count, the same tick on every number and
 *  the brighter GO!, heard the same everywhere, only where its file has
 *  decoded. The files are cut 9 and 5 dB under a point's. */
export function playCountCue(beat: CountBeat) {
    return playSoundIfReady(beat === "go" ? countGo : countTick, {
        concurrency: countCues,
    });
}

/** What a press of the set found. */
export enum SetPressSound {
    /** The ball, which the set launched. */
    Took = "took",
    /** Nothing it could set. */
    Empty = "empty",
}

/** Each press's file, cut at its level: one that took 2 dB under the set's
 *  own hit as played, and one that found nothing, which sounds alone, 5 dB
 *  under that. The gap holds at the source. Another car's press and the
 *  ball's hit fall off with their own distances, so either can lead there. */
const setPressFiles: Readonly<Record<SetPressSound, string>> = {
    [SetPressSound.Took]: setPressTook,
    [SetPressSound.Empty]: setPressEmpty,
};

/** Each car's set presses, one at a time a car. */
const setPresses = defineSoundConcurrency({
    name: "set presses",
    maxCount: 1,
    limitPerEntity: true,
});

/** Sounds `car`'s press of the set, only where its file has decoded, so a
 *  press never sounds late. The player's own is heard the same everywhere,
 *  and another's from its car, under the player's own. */
export function playSetPress(
    press: SetPressSound,
    car: Entity,
    isOwn: boolean,
) {
    return playSoundIfReady(setPressFiles[press], {
        volume: isOwn ? 1 : 10 ** (otherCarLevel / 20),
        concurrency: setPresses,
        ...(isOwn ? {} : { entity: car, minDistance: carReach }),
    });
}

/** The locked-out touch's warning: one at a time, and none within a second
 *  of the last, so a car held against the ball nudges once a second. */
const lockedTouches = defineSoundConcurrency({
    name: "locked touch",
    maxCount: 1,
    cooldownSeconds: 1,
});

/** Sounds the warning that the player's car drove at the ball while it is
 *  locked out of touching it, heard the same everywhere, only where its
 *  file has decoded. Its file is cut 6 dB under a point's, over a held
 *  boost and four engines. */
export function playTouchLocked() {
    return playSoundIfReady(touchLocked, {
        volume: 1,
        concurrency: lockedTouches,
    });
}

/** The third touch's mark, one at a time. */
const thirdTouches = defineSoundConcurrency({
    name: "third touch",
    maxCount: 1,
});

/** Sounds the mark of a side's third touch, heard the same everywhere, only
 *  where its file has decoded. Its file is cut 13 dB under a point's, so it
 *  never tires on rally after rally. */
export function playTouchThird() {
    return playSoundIfReady(touchThird, {
        volume: 1,
        concurrency: thirdTouches,
    });
}

/** The practice's rewards, one at a time: a ring's chime that lands as the
 *  last finishes takes its voice. */
const practiceCues = defineSoundConcurrency({
    name: "practice",
    maxCount: 2,
});

/** Sounds a ring passed on a flight course, heard the same everywhere,
 *  only where its file has decoded. `ring` counts the course's rings from 0
 *  for the first, so each ring passed chimes higher up the run. */
export function playPracticeCue(
    cue: PracticeCue.RingCleared,
    ring: number,
): ReturnType<typeof playSoundIfReady>;
/** Sounds a course's finish or a lesson's step, as a ring's chime. */
export function playPracticeCue(
    cue: Exclude<PracticeCue, PracticeCue.RingCleared>,
): ReturnType<typeof playSoundIfReady>;
export function playPracticeCue(cue: PracticeCue, ring = 0) {
    const { url, volume, pitch } =
        cue === PracticeCue.RingCleared
            ? readPracticeSound(cue, ring)
            : readPracticeSound(cue);
    return playSoundIfReady(url, {
        volume,
        pitch,
        concurrency: practiceCues,
    });
}

/** Sounds a car's hit, met `at` a place, the full one or, where `isCue`, the
 *  page's guess of a hit another car may take. The player's own is heard the same
 *  everywhere, so it does not swing between the ears with the camera. */
export function playHit(
    world: World,
    hit: {
        car: Entity | null;
        closingSpeed: number;
        speed: number;
        timing: number;
        grade: HitGrade;
        setTier: string;
    },
    { isCue, at }: { isCue: boolean; at: Vector3Like | undefined },
) {
    if (readPrivateLeave(world).isOnMenu) return;
    const isOwn = hit.car !== null && hit.car === readLocalCar(world);
    const cue = readHitCue(
        {
            closingSpeed: hit.closingSpeed,
            speed: hit.speed,
            timing: hit.timing,
            grade: hit.grade,
            isOwn,
            isCue,
            isSet: hit.setTier !== "",
        },
        readTuning(world),
    );
    if (!cue || (!isOwn && !at)) return;
    playSound(readTakes(cue.name), {
        volume: cue.volume,
        pitch,
        concurrency: hits,
        ...(isOwn || !at ? {} : { position: at, minDistance: ballReach }),
    });
}

/** Sounds the ball's own bounce at `at`. */
export function playBounce(bounce: Bounce, at: Vector3Like) {
    const cue = readBounceCue(bounce);
    if (!cue) return;
    playSound(readTakes(cue.name), {
        volume: cue.volume,
        pitch,
        concurrency: bounces,
        position: at,
        minDistance: ballReach,
    });
}

/** Sounds a heavy landing's smash layer at `at`, the ball's speed into the
 *  sand `speed`, from `heavySpeed` up. */
export function playThud(at: Vector3Like, speed: number, heavySpeed: number) {
    const cue = readThudCue(speed, heavySpeed);
    if (!cue) return;
    playSound(readTakes(cue.name), {
        volume: cue.volume,
        pitch,
        concurrency: bounces,
        position: at,
        minDistance: ballReach,
    });
}

/** Sounds what `car` did this frame, if anything: the player's own heard
 *  the same everywhere, and another's from the car. */
export function playMoves(
    world: World,
    car: Entity,
    moment: Readonly<MoveMoment>,
) {
    //  Read first as another's, which costs nothing on a frame with no
    //  move, as most are.
    if (readMoveCues(moment, false).length === 0) return;
    if (readPrivateLeave(world).isOnMenu) return;
    const isOwn = car === readLocalCar(world);
    for (const cue of readMoveCues(moment, isOwn)) playMove(cue, isOwn, car);
}

function playMove(cue: Cue, isOwn: boolean, car: Entity) {
    playSound(readTakes(cue.name), {
        volume: cue.volume,
        pitch,
        concurrency: moves,
        ...(isOwn ? {} : { entity: car, minDistance: carReach }),
    });
}

/** A booster's start or tail to sound: whose car, the file, and whether
 *  the car is the player's own. */
export interface ThrusterPlay {
    car: Entity;
    url: string;
    isOwn: boolean;
    /** 1 is the file as recorded, the other car's level included. */
    volume: number;
}

/** Sounds a booster's start or tail: the player's own heard the same
 *  everywhere, and another's from the car. Returns its instance, which the
 *  booster's next edge stops. */
export function playThruster({ car, url, isOwn, volume }: ThrusterPlay) {
    return playSound(url, {
        volume,
        concurrency: thrusters,
        ...(isOwn ? {} : { entity: car, minDistance: carReach }),
    });
}

/** Seconds between two of the course's sounds, so two read as two. */
export const courseCueGap = 0.09;

/** Sounds the course's `sound` now as the practice's own cue, a ring
 *  passed or the circuit finished, heard the same everywhere, only where
 *  its file has decoded: a late chime would mark the wrong ring. */
export function playCourseCue({ cue, ringIndex }: CourseSound) {
    return cue === CourseCue.Ring
        ? playPracticeCue(PracticeCue.RingCleared, ringIndex ?? 0)
        : playPracticeCue(PracticeCue.CourseFinished);
}

/** A point's effects' sounds, one at a time. */
const pointCues = defineSoundConcurrency({
    name: "point",
    maxCount: 1,
    priority: 4,
});
/** Metres from a point within which its sound plays at full: the whole
 *  court's length, so the far end hears it as the near one does, from
 *  where it landed. */
const pointReach = 30;

/** Every point effect's sound file, to load with the court's. */
function readPointEffectFiles() {
    return Object.values(pointEffects).map((effect) => effect.sound.url);
}

/** Starts loading every point effect's sound, for a view that plays one
 *  outside the court, such as a shop's preview: call it at the view's
 *  module scope, so the files load behind its loading screen. */
export function preloadPointCues() {
    preloadSound(readPointEffectFiles());
}

/** Sounds a point effect's preview at `at`, once its file has loaded: a
 *  preview has no serve to fault, so a cold file plays late rather than
 *  not at all. */
export function playPointPreviewCue(
    sound: { readonly url: string; readonly volume: number },
    at: Vector3Like,
) {
    return playSound(sound.url, {
        volume: sound.volume,
        concurrency: pointCues,
        position: at,
        minDistance: pointReach,
    });
}

/** Sounds a point's effect at `at`, only where its file has decoded: a late
 *  one over the next serve would read as a fault. */
export function playPointCue(
    sound: { readonly url: string; readonly volume: number },
    at: Vector3Like,
) {
    return playSoundIfReady(sound.url, {
        volume: sound.volume,
        concurrency: pointCues,
        position: at,
        minDistance: pointReach,
    });
}

/** The stands on a point, one roar at a time. */
const pointCrowds = defineSoundConcurrency({
    name: "point crowd",
    maxCount: 1,
});

/** Sounds the stands' reaction to a match's point, heard the same
 *  everywhere, only where its file has decoded. Its file is cut 8 dB under
 *  the point's own sound, which it rises beneath. */
export function playPointCrowd() {
    return playSoundIfReady(pointCrowd, { concurrency: pointCrowds });
}
