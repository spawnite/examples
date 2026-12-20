// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    createFlashHistory,
    createRumbleLog,
    FlashKind,
    noteGuessFlight,
    readLauncher,
    takeGuess,
    takeRoomHit,
    takeRumble,
    type FlashHit,
    type FlashHistory,
    createFlashClock,
    isOverContact,
    readPlayingContact,
    startFlash,
    tickFlash,
} from "../../../src/views/ball/hitFlashes";

//  The hit flash's decisions as a table: each row plays a sequence of the
//  page's guesses and the room's hits, and reads what each one plays.

const oldBall = 101 as unknown as Entity;
const newBall = 202 as unknown as Entity;
const ada = 1 as unknown as Entity;
const bea = 2 as unknown as Entity;

/** A step of a row: the page's guess or the room's hit, on a ball, with
 *  the court's ball at that moment, or the ball's flight count the page
 *  reads on a frame. */
type Step =
    | {
          guess: FlashHit;
          ball: Entity;
          court: Entity;
          contested?: boolean;
          plays: FlashKind;
      }
    | { room: FlashHit; ball: Entity; court: Entity; plays: boolean }
    | { seen: number; ball: Entity };

function hit(car: Entity, fromLaunch: number): FlashHit {
    return { car, fromLaunch, launch: fromLaunch + 1 };
}

/** One guess record, which the page draws again each frame. */
const drawn = hit(ada, 2);

const rows: { name: string; steps: Step[] }[] = [
    {
        name: "the same guess drawn again plays nothing more, however short the re-touch gap",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 3, ball: oldBall },
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: false },
        ],
    },
    {
        name: "the same guess re-predicted onto its launch again plays nothing more",
        steps: [
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 3, ball: oldBall },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: false },
        ],
    },
    {
        name: "a real hit on the same launch after the room refused the guess flashes in full once, however soon",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 2, ball: oldBall },
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
            { seen: 3, ball: oldBall },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: false },
        ],
    },
    {
        name: "the room's word alone for a real hit after a refused guess flashes in full",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 2, ball: oldBall },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: true },
        ],
    },
    {
        name: "a contested real hit after a refused guess takes the room's full flash",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 2, ball: oldBall },
            { seen: 3, ball: oldBall },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                contested: true,
                plays: FlashKind.Cue,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: true },
        ],
    },
    {
        name: "a guess a correction undid before the page drew it plays nothing",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 2, ball: oldBall },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
        ],
    },
    {
        name: "another ball's flight refuses no guess",
        steps: [
            {
                guess: drawn,
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { seen: 2, ball: newBall },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
        ],
    },
    {
        name: "a clean guess flashes in full, and the room's word for it plays nothing more",
        steps: [
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: false },
        ],
    },
    {
        name: "a contested guess plays the cue, and the room's word the full flash",
        steps: [
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                contested: true,
                plays: FlashKind.Cue,
            },
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: true },
        ],
    },
    {
        name: "a guess on a launch the room already gave another car plays nothing",
        steps: [
            { room: hit(bea, 2), ball: oldBall, court: oldBall, plays: true },
            {
                guess: hit(ada, 2),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
        ],
    },
    {
        name: "a replacement ball's first hit flashes though its count repeats the old ball's",
        steps: [
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: true },
            {
                guess: hit(ada, 2),
                ball: newBall,
                court: newBall,
                plays: FlashKind.Full,
            },
        ],
    },
    {
        name: "a replacement ball's first room hit flashes before the view sees the ball",
        steps: [
            { room: hit(ada, 2), ball: oldBall, court: oldBall, plays: true },
            { room: hit(ada, 2), ball: newBall, court: newBall, plays: true },
        ],
    },
    {
        name: "a delayed room hit and a late guess on a replaced ball play nothing",
        steps: [
            { room: hit(ada, 3), ball: oldBall, court: newBall, plays: false },
            {
                guess: hit(bea, 4),
                ball: oldBall,
                court: newBall,
                plays: FlashKind.None,
            },
        ],
    },
    {
        name: "the same guess is taken once",
        steps: [
            {
                guess: hit(ada, 5),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.Full,
            },
            {
                guess: hit(ada, 5),
                ball: oldBall,
                court: oldBall,
                plays: FlashKind.None,
            },
        ],
    },
];

/** What each step plays, a seen flight count none: a guess reads its
 *  ball's flight count as last seen. */
function play(history: FlashHistory, steps: Step[]) {
    const seen = new Map<Entity, number>();
    return steps.flatMap((step) => {
        if ("seen" in step) {
            seen.set(step.ball, step.seen);
            noteGuessFlight(history, new Set(), step.ball, step.seen);
            return [];
        }
        return [
            "guess" in step
                ? takeGuess(
                      history,
                      step.ball,
                      step.court,
                      step.guess,
                      () => step.contested ?? false,
                      seen.get(step.ball),
                  )
                : takeRoomHit(history, step.ball, step.court, step.room),
        ];
    });
}

describe("the hit flash", () => {
    it.each(rows)("$name", ({ steps }) => {
        expect(play(createFlashHistory(null), steps)).toEqual(
            steps.flatMap((step) => ("plays" in step ? [step.plays] : [])),
        );
    });

    //  Each frame as the view plays it: the flight count noted, the guess
    //  taken, and the pad's rumble where the guess plays. The room's word
    //  flashes and rumbles on its own.
    it.each([
        { name: "a fresh hit", isFresh: true },
        { name: "the room's word alone", isFresh: false },
    ])(
        "plays a re-prediction drawn again after the ball fell back as nothing, and then $name once",
        ({ isFresh }) => {
            const history = createFlashHistory(null);
            const log = createRumbleLog(null);
            const frame = (guess: FlashHit, launches: number) => {
                noteGuessFlight(history, log, oldBall, launches);
                const kind = takeGuess(
                    history,
                    oldBall,
                    oldBall,
                    guess,
                    () => false,
                    launches,
                );
                const felt =
                    kind !== FlashKind.None &&
                    takeRumble(log, oldBall, guess, ada);
                return [kind, felt];
            };
            const word = (room: FlashHit) => [
                takeRoomHit(history, oldBall, oldBall, room),
                takeRumble(log, oldBall, room, ada),
            ];
            const rerun = hit(ada, 2);
            expect([
                frame(hit(ada, 2), 3),
                frame(rerun, 3),
                frame(rerun, 2),
                frame(rerun, 2),
            ]).toEqual([
                [FlashKind.Full, true],
                [FlashKind.None, false],
                [FlashKind.None, false],
                [FlashKind.None, false],
            ]);
            if (isFresh) {
                const again = hit(ada, 2);
                expect(frame(again, 3)).toEqual([FlashKind.Full, true]);
                expect(frame(again, 3)).toEqual([FlashKind.None, false]);
                expect(word(hit(ada, 2))).toEqual([false, false]);
            } else {
                //  The ball flies the launch again before the room's word.
                expect(frame(rerun, 3)).toEqual([FlashKind.None, false]);
                expect(word(hit(ada, 2))).toEqual([true, true]);
            }
        },
    );

    it("takes the guess on the page at mount as already shown", () => {
        const history = createFlashHistory({ ball: oldBall, hit: hit(ada, 2) });
        expect(
            takeGuess(
                history,
                oldBall,
                oldBall,
                hit(ada, 2),
                () => false,
                undefined,
            ),
        ).toBe(FlashKind.None);
    });

    it("reads a launch's car on its own ball only", () => {
        const history = createFlashHistory(null);
        takeRoomHit(history, oldBall, oldBall, hit(bea, 2));
        expect(readLauncher(history, oldBall, 3)).toBe(bea);
        expect(readLauncher(history, newBall, 3)).toBeUndefined();
    });
});

describe("the pad's rumble", () => {
    //  Each row is a sequence of the page's guesses and the room's words,
    //  as hits on the old ball, for the player whose car is Ada's.
    it.each([
        {
            name: "a guess, then its confirmation",
            hits: [hit(ada, 3), hit(ada, 3)],
            felt: 1,
        },
        {
            name: "a confirmation the guess missed",
            hits: [hit(ada, 3)],
            felt: 1,
        },
        {
            name: "a confirmation, then its late guess",
            hits: [hit(ada, 3), hit(ada, 3)],
            felt: 1,
        },
        { name: "another car's hit", hits: [hit(bea, 3)], felt: 0 },
        { name: "two hits", hits: [hit(ada, 3), hit(ada, 5)], felt: 2 },
    ])("rumbles once for each own hit: $name", ({ hits, felt }) => {
        const log = createRumbleLog(null);
        const count = hits.filter((one) =>
            takeRumble(log, oldBall, one, ada),
        ).length;
        expect(count).toBe(felt);
    });

    it("rumbles for no hit the page held at mount", () => {
        const log = createRumbleLog({ ball: oldBall, hit: hit(ada, 3) });
        expect(takeRumble(log, oldBall, hit(ada, 3), ada)).toBe(false);
    });

    it("rumbles once for a real hit after the room refused the guess on its launch, and not again for its word", () => {
        const history = createFlashHistory(null);
        const log = createRumbleLog(null);
        const refused = hit(ada, 3);
        takeGuess(history, oldBall, oldBall, refused, () => false, undefined);
        expect(takeRumble(log, oldBall, refused, ada)).toBe(true);
        noteGuessFlight(history, log, oldBall, 3);
        const again = hit(ada, 3);
        expect(takeRumble(log, oldBall, again, ada)).toBe(true);
        expect(takeRumble(log, oldBall, hit(ada, 3), ada)).toBe(false);
    });

    it("rumbles for no hit with no car of the player's", () => {
        expect(
            takeRumble(createRumbleLog(null), oldBall, hit(ada, 3), null),
        ).toBe(false);
    });
});

describe("a flash's clock", () => {
    it("shows no flash before the first hit", () => {
        expect(tickFlash(createFlashClock(), 1 / 60)).toBe(Infinity);
    });

    //  The room's word comes between two frames, and a guess inside one.
    it("draws a flash from its start after a slow frame", () => {
        const clock = createFlashClock();
        startFlash(clock);
        expect(tickFlash(clock, 0.06)).toBe(0);
        expect(tickFlash(clock, 1 / 30)).toBeCloseTo(1 / 30, 9);
    });

    it("starts again as the room's word follows the dim cue", () => {
        const clock = createFlashClock();
        startFlash(clock);
        tickFlash(clock, 1 / 60);
        tickFlash(clock, 1 / 60);
        startFlash(clock);
        expect(tickFlash(clock, 1 / 60)).toBe(0);
    });
});

describe("which hit's contact draws", () => {
    const [one, two] = [11, 12].map((id) => id as unknown as Entity);

    it("draws a hit's contact over none, over another ball's and over an older launch's on the same ball", () => {
        expect(isOverContact(null, one, 4)).toBe(true);
        expect(isOverContact({ ball: two, launch: 9 }, one, 4)).toBe(true);
        expect(isOverContact({ ball: one, launch: 4 }, one, 5)).toBe(true);
        expect(isOverContact({ ball: one, launch: 4 }, one, 4)).toBe(true);
    });

    it("never draws an older launch's late word over a newer contact still playing on the same ball", () => {
        expect(isOverContact({ ball: one, launch: 5 }, one, 4)).toBe(false);
    });
});

describe("which contact still plays when another hit arrives, with the flash's clock", () => {
    const ball = 31 as unknown as Entity;
    /** A contact on launch `launch` that draws for 0.3 s. */
    const contact = (launch: number) => ({ ball, launch, seconds: 0.3 });

    /** Whether a hit on `launch` draws over `playing`, with the clock as
     *  the frames left it and `owns` saying whether the playing contact
     *  still belongs to the ball's flight. */
    function draws(
        clock: ReturnType<typeof createFlashClock>,
        playing: ReturnType<typeof contact> | null,
        owns: boolean,
        launch: number,
    ) {
        return isOverContact(
            readPlayingContact(clock, playing, () => owns),
            ball,
            launch,
        );
    }

    it("leaves a newer contact that still owns its flight to its life, an older word drawing nothing over it", () => {
        const clock = createFlashClock();
        startFlash(clock);
        tickFlash(clock, 1 / 60);
        expect(draws(clock, contact(5), true, 4)).toBe(false);
        tickFlash(clock, 0.3);
        expect(draws(clock, contact(5), true, 4)).toBe(true);
    });

    it("draws an older launch's word over a refused newer guess the ball no longer flies", () => {
        const clock = createFlashClock();
        startFlash(clock);
        tickFlash(clock, 1 / 60);
        expect(draws(clock, contact(5), false, 4)).toBe(true);
    });

    it("counts a contact started since the last draw as playing, so a late older word between two draws draws nothing over it", () => {
        const clock = createFlashClock();
        startFlash(clock);
        expect(draws(clock, contact(5), true, 4)).toBe(false);
        expect(draws(clock, contact(5), true, 6)).toBe(true);
    });

    it("draws any hit where no contact plays", () => {
        expect(draws(createFlashClock(), null, true, 4)).toBe(true);
    });
});
