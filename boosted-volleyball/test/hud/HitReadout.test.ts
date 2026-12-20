// @vitest-environment node
import { describe, expect, it } from "vitest";
//  First, as the court scene loads it: the readout orders the ball's own
//  modules itself.
import {
    describeAgreement,
    describeHit,
    HitResponse,
    readResponseAt,
    readLaunchKey,
    readUnderBallHint,
    takeGuess,
    takeRoomWord,
    type ShownHit,
} from "../../src/hud/HitReadout";
import type { Entity } from "@spawnite/engine/core";
import { HitGrade } from "../../src/ball/hitRule";
import { SetTier } from "../../src/ball/set";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The hit readout's words: the grade and the speed out, then the closing
//  speed and the spin's part of it, or under the timed rule the timing
//  against the sweet window, the centrality and the closing speed.

const hit = {
    car: null,
    grade: HitGrade.Clean,
    speed: 20.34,
    timing: 1,
    offsetSeconds: 0.012,
    centrality: 0.62,
    closingSpeed: 12.8,
    spinClosingSpeed: 0,
    isPlain: false,
    gap: 0,
    tuningRevision: 0,
    fromLaunch: 0,
    launch: 0,
    fromLaunchSeconds: 0,
    launchSeconds: 0,
    setTier: "" as const,
};

describe("the hit readout", () => {
    it("names a collision by its speed out, its closing speed and the spin's part", () => {
        expect(describeHit({ ...hit, spinClosingSpeed: 1.24 })).toEqual({
            grade: "Clean",
            speed: "20.3 m/s",
            details: ["Closing 12.8 m/s", "1.2 from the spin"],
        });
    });

    it("sets the page's guess beside the room's word, waiting until it comes", () => {
        expect(describeAgreement({ speed: 24.81 }, null)).toBe(
            "Page 24.8 m/s · room waiting",
        );
        expect(describeAgreement({ speed: 24.81 }, { speed: 24.8 })).toBe(
            "Page 24.8 m/s · room 24.8 m/s",
        );
        expect(describeAgreement(null, { speed: 9 })).toBe(
            "Page no guess · room 9.0 m/s",
        );
        expect(describeAgreement({ speed: 24.81 }, null, true)).toBe(
            "Page 24.8 m/s · another car took it",
        );
    });

    it("names the response only under the revision the hit came at", () => {
        const timed = { ...tuningDefaults, hitResponse: 1 };
        expect(readResponseAt({ tuningRevision: 4 }, timed, 4)).toBe(
            HitResponse.Timed,
        );
        expect(readResponseAt({ tuningRevision: 3 }, timed, 4)).toBeNull();
        expect(describeHit(hit, null).details).toEqual([
            "Closing 12.8 m/s",
            "response unknown",
        ]);
    });

    it("names a timed roll with every number, its timing as the room scored it", () => {
        expect(describeHit(hit, HitResponse.Timed)).toEqual({
            grade: "Clean",
            speed: "20.3 m/s",
            details: ["T 1.00, 12 ms late", "62% central", "Closing 12.8 m/s"],
        });
    });

    it("names a set by its tier and its gap, with no roll's numbers", () => {
        expect(
            describeHit({
                ...hit,
                grade: HitGrade.Set,
                speed: 9.04,
                gap: 2.2,
                setTier: SetTier.Loose,
            }),
        ).toEqual({
            grade: "Set",
            speed: "9.0 m/s",
            details: ["Loose", "gap 2.20 m"],
        });
    });

    it("gives the room's timing score beside the offset, late or early", () => {
        expect(
            describeHit(
                {
                    ...hit,
                    grade: HitGrade.Weak,
                    timing: 0.4,
                    offsetSeconds: 0.09,
                },
                HitResponse.Timed,
            ).details[0],
        ).toBe("T 0.40, 90 ms late");
        expect(
            describeHit(
                {
                    ...hit,
                    grade: HitGrade.Good,
                    timing: 0.8,
                    offsetSeconds: -0.06,
                },
                HitResponse.Timed,
            ).details[0],
        ).toBe("T 0.80, 60 ms early");
    });

    it("reads the timing from the hit's own score, never the window as it stands now", () => {
        //  Scored 1 under whatever window stood when it landed.
        expect(
            describeHit(
                { ...hit, timing: 1, offsetSeconds: 0.09 },
                HitResponse.Timed,
            ).details[0],
        ).toBe("T 1.00, 90 ms late");
        expect(
            describeHit({ ...hit, offsetSeconds: 0 }, HitResponse.Timed)
                .details[0],
        ).toBe("T 1.00, on the peak");
    });

    it("names a touch with no timing", () => {
        expect(
            describeHit(
                {
                    ...hit,
                    grade: HitGrade.Touch,
                    offsetSeconds: 0,
                    timing: 0,
                },
                HitResponse.Timed,
            ),
        ).toMatchObject({
            grade: "Touch",
            details: ["No roll", "62% central", "Closing 12.8 m/s"],
        });
    });
});

describe("the readout's hint", () => {
    const steepUp = { x: 0.5, y: 24, z: 0 };
    const from = { x: -2, y: 5, z: 0 };

    it("names a roll from under the ball that clears into the roof", () => {
        expect(
            readUnderBallHint(
                hit,
                { position: from, velocity: steepUp },
                tuningDefaults,
            ),
        ).toBe("under the ball: touch to dig");
    });

    it("gives none for a roll whose drag holds it under the roof", () => {
        //  With no drag it would top out at 19.2 m, past the roof's 19.1.
        expect(
            readUnderBallHint(
                hit,
                { position: from, velocity: { x: 0, y: 11.9, z: 0 } },
                tuningDefaults,
            ),
        ).toBeNull();
    });

    it("gives none for a touch, a ball that tops out under the roof, or a long lob", () => {
        const touch = { ...hit, grade: HitGrade.Touch };
        expect(
            readUnderBallHint(
                touch,
                { position: from, velocity: steepUp },
                tuningDefaults,
            ),
        ).toBeNull();
        expect(
            readUnderBallHint(
                hit,
                { position: from, velocity: { x: 0, y: 8, z: 0 } },
                tuningDefaults,
            ),
        ).toBeNull();
        expect(
            readUnderBallHint(
                hit,
                { position: from, velocity: { x: 30, y: 17, z: 0 } },
                tuningDefaults,
            ),
        ).toBeNull();
    });
});

describe("the room's word for the page's guess", () => {
    const ball = 7 as unknown as Entity;
    const otherBall = 8 as unknown as Entity;
    const own = 1 as unknown as Entity;
    const other = 2 as unknown as Entity;
    const words = describeHit(hit);
    const guessed: ShownHit = {
        hit: { ...hit, car: own, fromLaunch: 3 },
        words,
        ball,
        guess: { ...hit, car: own, fromLaunch: 3 },
        room: null,
        isTaken: false,
        atSeconds: 10,
        hint: "under the ball: touch to dig",
    };

    it("sets the own car's word beside the guess of the same launch, keeping its hint", () => {
        const word = { ...hit, car: own, fromLaunch: 3, speed: 20.4 };
        const shown = takeRoomWord(guessed, word, ball, own, 10.2, words);
        expect(shown?.guess).toBe(guessed.guess);
        expect(shown?.room).toBe(word);
        expect(shown?.hint).toBe(guessed.hint);
    });

    it("shows the own car's word alone for another launch or ball", () => {
        for (const [fromLaunch, on] of [
            [4, ball],
            [3, otherBall],
        ] as const) {
            const word = { ...hit, car: own, fromLaunch };
            const shown = takeRoomWord(guessed, word, on, own, 10.2, words);
            expect(shown?.guess).toBeNull();
            expect(shown?.room).toBe(word);
            expect(shown?.hint).toBeNull();
        }
    });

    it("settles the guess as taken when another car's word names its launch", () => {
        const word = { ...hit, car: other, fromLaunch: 3 };
        const shown = takeRoomWord(guessed, word, ball, own, 10.2, words);
        expect(shown?.isTaken).toBe(true);
        expect(shown?.room).toBeNull();
        expect(shown?.hit).toBe(guessed.hit);
        const elsewhere = { ...word, fromLaunch: 2 };
        expect(takeRoomWord(guessed, elsewhere, ball, own, 10.2, words)).toBe(
            guessed,
        );
    });

    it("sets a guess that renders after the room's word beside it, or as taken", () => {
        const roomHit = {
            ...hit,
            car: own,
            fromLaunch: 3,
            speed: 18,
            grade: HitGrade.Good,
            tuningRevision: 4,
        };
        const roomWords = describeHit(roomHit);
        const mine = { word: roomHit, words: roomWords, atSeconds: 10.1 };
        const theirs = { ...mine, word: { ...roomHit, car: other } };
        //  The room's record leads in either order.
        const shown = takeGuess(guessed, mine, own);
        const guessFirst = takeRoomWord(
            guessed,
            roomHit,
            ball,
            own,
            10.1,
            roomWords,
        );
        for (const each of [shown, guessFirst]) {
            expect(each?.hit).toBe(roomHit);
            expect(each?.words).toBe(roomWords);
            expect(each?.room).toBe(roomHit);
            expect(each?.guess).toBe(guessed.guess);
            expect(each?.hint).toBe(guessed.hint);
        }
        const taken = takeGuess(guessed, theirs, own);
        expect(taken.isTaken).toBe(true);
        expect(taken.room).toBeNull();
        expect(takeGuess(guessed, undefined, own)).toBe(guessed);
        expect(takeGuess(guessed, { ...mine, atSeconds: 7 }, own)).toBe(
            guessed,
        );
    });

    it("keeps the room's words by ball and source launch", () => {
        expect(readLaunchKey(ball, 3)).toBe(readLaunchKey(ball, 3));
        expect(readLaunchKey(ball, 3)).not.toBe(readLaunchKey(otherBall, 3));
        expect(readLaunchKey(ball, 3)).not.toBe(readLaunchKey(ball, 4));
    });

    it("settles a guess while it still shows", () => {
        const word = { ...hit, car: other, fromLaunch: 3 };
        expect(
            takeRoomWord(guessed, word, ball, own, 11.5, words)?.isTaken,
        ).toBe(true);
        expect(takeRoomWord(guessed, word, ball, own, 12.5, words)).toBe(
            guessed,
        );
    });
});
