// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    ballHeavy1,
    ballHeavy2,
    ballLight1,
    ballLight2,
    ballMedium1,
    ballMedium2,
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
    carBoostIgnitionLoop,
    carBoostIgnitionStart,
    carBoostIgnitionTail,
    carBoostJetLoop,
    carBoostRushLoop,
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
    carLiftJetLoop,
    carLiftJetStart,
    carLiftJetTail,
    courseFinish,
    endCrowdLoop,
    endFarCrowdLoop,
    endLossPhrase,
    endWinHorn,
    pickup,
    setPressEmpty,
    setPressTook,
    touchLocked,
    touchThird,
} from "@spawnite/assets/sounds";
import type { Entity, World } from "@spawnite/engine";
import type { HitGrade } from "../../src/ball/hitRule";
import {
    endFiles,
    playEndCue,
    playHit,
    playCourseCue,
    playMoves,
    playPracticeCue,
    playSetPress,
    playTouchLocked,
    playTouchThird,
    SetPressSound,
    startCourtSounds,
} from "../../src/sound/courtSounds";
import { otherCarLevel, type MoveMoment } from "../../src/sound/cues";
import { CourseCue } from "../../src/sound/courseCues";
import { PracticeCue, readPracticeSound } from "../../src/sound/practiceCues";
import {
    FlipCandidate,
    HitCandidate,
    JumpCandidate,
    useFlipCandidate,
    useHitCandidate,
    useJumpCandidate,
} from "../../src/sound/movePicks";
import { readTuning } from "../../src/tuning/tuning";

//  The page's picks reach the recordings the court plays: each flip, jump
//  and hit candidate's own takes, and every candidate's file loaded with
//  the court, so a pick is heard at the next press.

const played = vi.hoisted(() => [] as unknown[]);
const preloaded = vi.hoisted(() => [] as string[][]);
/** What each ready-only play was handed beside its file. */
const playedOptions = vi.hoisted(() => [] as unknown[]);
/** The files that have decoded, as the ready-only play reads them. */
const ready = vi.hoisted(() => new Set<string>());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (urls: unknown) => {
        played.push(urls);
    },
    playSoundIfReady: (url: string, options: unknown) => {
        if (!ready.has(url)) return;
        played.push(url);
        playedOptions.push(options);
    },
    preloadSound: (urls: string[]) => {
        preloaded.push(urls);
    },
    runAfterLoadingScreen: () => () => undefined,
}));
const car = vi.hoisted(() => ({ id: "the player's car" }));
vi.mock("../../src/car/car", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/car/car")>()),
    readLocalCar: () => car,
}));
vi.mock("../../src/tuning/tuning", async (importOriginal) => {
    const { tuningDefaults } = await import("../../src/tuning/defaults");
    return {
        ...(await importOriginal<typeof import("../../src/tuning/tuning")>()),
        readTuning: () => tuningDefaults,
    };
});

vi.mock("../../src/lobby/privateLeave", () => ({
    readPrivateLeave: () => ({ hasLeft: false, isOnMenu: false }),
}));

const world = {} as World;
const still: MoveMoment = {
    hasJumped: false,
    hasAirJumped: false,
    hasFlipped: false,
    isSetDown: false,
    touchdown: 0,
    isOverSand: false,
};

/** The recordings the court plays for `moment` of the player's own car. */
function readPlayed(moment: Partial<MoveMoment>) {
    played.length = 0;
    playMoves(world, car as unknown as Entity, { ...still, ...moment });
    return [...played];
}

/** The recordings the court plays for the player's own clean hit at
 *  `strength`, its closing speed and the ball's speed alike. */
function readHit(strength: number) {
    played.length = 0;
    playHit(
        world,
        {
            car: car as unknown as Entity,
            closingSpeed: strength,
            speed: strength,
            timing: 0,
            grade: "clean" as HitGrade,
            setTier: "",
        },
        { isCue: false, at: undefined },
    );
    return [...played];
}

describe("the court's picked recordings", () => {
    afterEach(() => {
        useFlipCandidate.getState().pick(FlipCandidate.Air);
        useJumpCandidate.getState().pick(JumpCandidate.Ram);
        useHitCandidate.getState().pick(HitCandidate.Punch);
    });

    it.each([
        { flip: FlipCandidate.Air, takes: [carFlipAir1, carFlipAir2] },
        { flip: FlipCandidate.Swish, takes: [carFlipSwish1, carFlipSwish2] },
        { flip: FlipCandidate.Whoosh, takes: [carFlip1, carFlip2] },
        { flip: FlipCandidate.Whirl, takes: [carFlipWhirl1, carFlipWhirl2] },
    ])("plays the $flip flip's takes on a flip", ({ flip, takes }) => {
        useFlipCandidate.getState().pick(flip);
        expect(readPlayed({ hasFlipped: true })).toEqual([takes]);
    });

    it.each([
        {
            jump: JumpCandidate.Knock,
            ground: [carJump1, carJump2],
            air: [carAirJump],
        },
        {
            jump: JumpCandidate.Swell,
            ground: [carJumpSwell1, carJumpSwell2],
            air: [carAirJumpSwell],
        },
        {
            jump: JumpCandidate.Ram,
            ground: [carJumpRam1, carJumpRam2],
            air: [carAirJumpRam],
        },
    ])("plays the $jump jump's takes", ({ jump, ground, air }) => {
        useJumpCandidate.getState().pick(jump);
        expect(readPlayed({ hasJumped: true })).toEqual([ground]);
        expect(readPlayed({ hasAirJumped: true })).toEqual([air]);
    });

    it.each([
        {
            hit: HitCandidate.Volley,
            light: [ballVolleyLight1, ballVolleyLight2],
            medium: [ballVolleyMedium1, ballVolleyMedium2],
            heavy: [ballVolleyHeavy1, ballVolleyHeavy2],
        },
        {
            hit: HitCandidate.Punch,
            light: [ballLight1, ballLight2],
            medium: [ballMedium1, ballMedium2],
            heavy: [ballHeavy1, ballHeavy2],
        },
    ])("plays the $hit hit's takes at each grade", ({ hit, ...grades }) => {
        useHitCandidate.getState().pick(hit);
        const { hitMediumStrength: medium, hitHeavyStrength: heavy } =
            readTuning(world);
        expect(readHit(medium * 0.8)).toEqual([grades.light]);
        expect(readHit((medium + heavy) / 2)).toEqual([grades.medium]);
        expect(readHit(heavy * 1.2)).toEqual([grades.heavy]);
    });
});

describe("the court's preload", () => {
    beforeEach(() => {
        preloaded.length = 0;
    });

    it("loads every flip, jump and hit candidate and the heard boost's files, the ignition's with the jet's lift", () => {
        const stop = startCourtSounds();
        stop();
        const files = new Set(preloaded.flat());
        for (const file of [
            carFlipAir1,
            carFlipAir2,
            carFlipSwish1,
            carFlipSwish2,
            carFlip1,
            carFlip2,
            carFlipWhirl1,
            carFlipWhirl2,
            carJump1,
            carJump2,
            carAirJump,
            carJumpSwell1,
            carJumpSwell2,
            carAirJumpSwell,
            carJumpRam1,
            carJumpRam2,
            carAirJumpRam,
            ballVolleyLight1,
            ballVolleyLight2,
            ballVolleyMedium1,
            ballVolleyMedium2,
            ballVolleyHeavy1,
            ballVolleyHeavy2,
            ballLight1,
            ballLight2,
            ballMedium1,
            ballMedium2,
            ballHeavy1,
            ballHeavy2,
            carBoostIgnitionStart,
            carBoostIgnitionLoop,
            carBoostIgnitionTail,
            carLiftJetStart,
            carLiftJetLoop,
            carLiftJetTail,
        ])
            expect(files).toContain(file);
        expect(files).not.toContain(carBoostJetLoop);
        expect(files).not.toContain(carBoostBurnerLoop);
        expect(files).not.toContain(carBoostRushLoop);
    });

    it("loads the match end's stings and both crowds", () => {
        const stop = startCourtSounds();
        stop();
        const files = new Set(preloaded.flat());
        for (const file of [
            endWinHorn,
            endLossPhrase,
            endCrowdLoop,
            endFarCrowdLoop,
        ])
            expect(files).toContain(file);
    });
});

describe("the practice's rewards", () => {
    beforeEach(() => {
        played.length = 0;
        playedOptions.length = 0;
        preloaded.length = 0;
        ready.clear();
    });

    it("loads the ring's chime and the circuit's finish with the court", () => {
        const stop = startCourtSounds();
        stop();
        const files = new Set(preloaded.flat());
        for (const file of [pickup, courseFinish])
            expect(files).toContain(file);
    });

    it("sounds the flight course's ring and finish as the practice's own cues", () => {
        ready.add(pickup);
        ready.add(courseFinish);
        playCourseCue({ cue: CourseCue.Ring, ringIndex: 3 });
        playCourseCue({ cue: CourseCue.Finish, ringIndex: null });
        const ring = readPracticeSound(PracticeCue.RingCleared, 3);
        const finish = readPracticeSound(PracticeCue.CourseFinished);
        expect(played).toEqual([pickup, courseFinish]);
        expect(playedOptions).toEqual([
            expect.objectContaining({ volume: ring.volume, pitch: ring.pitch }),
            expect.objectContaining({
                volume: finish.volume,
                pitch: finish.pitch,
            }),
        ]);
    });

    it("plays nothing for a reward still loading, never late, and plays a ready one at its pitch and volume", () => {
        playPracticeCue(PracticeCue.RingCleared, 4);
        expect(played).toEqual([]);
        ready.add(pickup);
        playPracticeCue(PracticeCue.RingCleared, 4);
        const { volume, pitch } = readPracticeSound(PracticeCue.RingCleared, 4);
        expect(played).toEqual([pickup]);
        expect(playedOptions).toEqual([
            expect.objectContaining({ volume, pitch }),
        ]);
    });
});

describe("the set's press", () => {
    beforeEach(() => {
        played.length = 0;
        playedOptions.length = 0;
        preloaded.length = 0;
        ready.clear();
    });

    it("loads both presses' files with the court", () => {
        const stop = startCourtSounds();
        stop();
        const files = new Set(preloaded.flat());
        for (const file of [setPressTook, setPressEmpty])
            expect(files).toContain(file);
    });

    it("plays a press that took and one that found nothing, each from its file, only once decoded", () => {
        const own = car as unknown as Entity;
        playSetPress(SetPressSound.Took, own, true);
        expect(played).toEqual([]);
        ready.add(setPressTook);
        playSetPress(SetPressSound.Took, own, true);
        playSetPress(SetPressSound.Empty, own, true);
        expect(played).toEqual([setPressTook]);
        ready.add(setPressEmpty);
        playSetPress(SetPressSound.Empty, own, true);
        expect(played).toEqual([setPressTook, setPressEmpty]);
        expect(playedOptions).toEqual([
            expect.objectContaining({ volume: 1 }),
            expect.objectContaining({ volume: 1 }),
        ]);
        expect(playedOptions[0]).not.toHaveProperty("entity");
    });

    it("plays another car's press from that car, under the player's own", () => {
        ready.add(setPressTook);
        const other = { id: "another car" } as unknown as Entity;
        playSetPress(SetPressSound.Took, other, false);
        expect(playedOptions).toEqual([
            expect.objectContaining({
                entity: other,
                volume: expect.closeTo(10 ** (otherCarLevel / 20), 10),
            }),
        ]);
    });
});

describe("the locked-out touch", () => {
    beforeEach(() => {
        played.length = 0;
        playedOptions.length = 0;
        preloaded.length = 0;
        ready.clear();
    });

    it("loads its file with the court and plays it only once decoded, at its file's level, at most once a second", () => {
        const stop = startCourtSounds();
        stop();
        expect(new Set(preloaded.flat())).toContain(touchLocked);
        playTouchLocked();
        expect(played).toEqual([]);
        ready.add(touchLocked);
        playTouchLocked();
        expect(played).toEqual([touchLocked]);
        expect(playedOptions).toEqual([
            expect.objectContaining({
                volume: 1,
                concurrency: expect.objectContaining({ cooldownSeconds: 1 }),
            }),
        ]);
    });
});

describe("the third touch", () => {
    beforeEach(() => {
        played.length = 0;
        playedOptions.length = 0;
        preloaded.length = 0;
        ready.clear();
    });

    it("loads its file with the court and plays it only once decoded, at its file's level", () => {
        const stop = startCourtSounds();
        stop();
        expect(new Set(preloaded.flat())).toContain(touchThird);
        playTouchThird();
        expect(played).toEqual([]);
        ready.add(touchThird);
        playTouchThird();
        expect(played).toEqual([touchThird]);
        expect(playedOptions).toEqual([expect.objectContaining({ volume: 1 })]);
    });
});

describe("the match end's sting", () => {
    beforeEach(() => {
        played.length = 0;
        ready.clear();
    });

    it("plays nothing for a sting still loading, never late, and plays a ready one", () => {
        playEndCue(endFiles.win);
        expect(played).toEqual([]);
        ready.add(endFiles.win);
        playEndCue(endFiles.win);
        expect(played).toEqual([endFiles.win]);
    });
});
