// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Side } from "../../src/rules/sides";
import {
    createEndHeard,
    EndSting,
    endMusicSeconds,
    isEndMusicDue,
    isOwnWin,
    lossMusicHoldSeconds,
    LossSound,
    lossSound,
    noteLossCue,
    readCrowdShare,
    readEndSting,
    stepEndSounds,
    type EndMoment,
    type EndSounds,
} from "../../src/sound/matchEnd";

//  The match's end as the page hears it: both stings on the verdict, the
//  win's on a winner's page and the loss's phrase on a loser's, each at
//  most once a match and never late, the crowd swelling in and falling
//  away as the board opens, and the music 2 s after the win.

/** The match won by orange `elapsedSeconds` ago on the page's clock, and
 *  as long ago at the room's newest state, on orange's page unless
 *  `overrides` says otherwise. */
function moment(
    elapsedSeconds: number,
    overrides: Partial<EndMoment> = {},
): EndMoment {
    return {
        isOver: true,
        winner: Side.Orange,
        phaseAtSeconds: 100,
        elapsedSeconds,
        roomElapsedSeconds: elapsedSeconds,
        ownSide: Side.Orange,
        celebrationSeconds: 5,
        ...overrides,
    };
}

/** The sounds of each moment in turn, from one page's frames. */
function frames(
    moments: readonly EndMoment[],
    loss: LossSound = lossSound,
): EndSounds[] {
    const heard = createEndHeard();
    return moments.map((each) => ({ ...stepEndSounds(heard, each, loss) }));
}

describe("isOwnWin", () => {
    it.each([
        { page: "a page whose side won", ownSide: Side.Orange, isWin: true },
        { page: "a page whose side lost", ownSide: Side.Blue, isWin: false },
        { page: "a page with no car", ownSide: null, isWin: false },
    ])("is $isWin on $page", ({ ownSide, isWin }) => {
        expect(isOwnWin(ownSide, Side.Orange)).toBe(isWin);
    });

    it("is false while nobody has won", () => {
        expect(isOwnWin(null, null)).toBe(false);
    });
});

describe("readCrowdShare", () => {
    it.each([
        { elapsed: -0.1, share: 0 },
        { elapsed: 0, share: 0 },
        { elapsed: 0.2, share: 0.5 },
        { elapsed: 0.4, share: 1 },
        { elapsed: 4.99, share: 1 },
        { elapsed: 5.6, share: 0.5 },
        { elapsed: 6.2, share: 0 },
        { elapsed: 20, share: 0 },
    ])("is $share at $elapsed s", ({ elapsed, share }) => {
        expect(readCrowdShare(elapsed, 5)).toBeCloseTo(share);
    });

    it("falls away as the board opens, wherever the celebration ends", () => {
        expect(readCrowdShare(6.9, 7)).toBe(1);
        expect(readCrowdShare(7.6, 7)).toBeCloseTo(0.5);
    });
});

describe("stepEndSounds", () => {
    it("stings once as the match is won, on a page whose side won", () => {
        const heard = frames([moment(0), moment(0.016), moment(0.033)]);
        expect(heard.map(({ sting }) => sting)).toEqual([
            EndSting.Win,
            null,
            null,
        ]);
    });

    it("stings on a page whose own clock runs ahead of the room's newest state", () => {
        expect(
            frames([moment(0.4, { roomElapsedSeconds: 0.02 })])[0]?.sting,
        ).toBe(EndSting.Win);
    });

    it("plays no win's sting on a page that hears of the end late", () => {
        expect(frames([moment(0.5)])[0]?.sting).toBeNull();
    });

    it("plays the loss's phrase once as the verdict shows, with no crowd", () => {
        const sounds = frames(
            [0, 0.016, 2, 4.98, 5.0, 5.6].map((at) =>
                moment(at, { ownSide: Side.Blue }),
            ),
            LossSound.Phrase,
        );
        expect(sounds.map(({ sting }) => sting)).toEqual([
            EndSting.Loss,
            null,
            null,
            null,
            null,
            null,
        ]);
        expect(sounds.map(({ crowd }) => crowd)).toEqual([0, 0, 0, 0, 0, 0]);
    });

    it("plays the loss's phrase on a page whose own clock runs ahead of the room's newest state", () => {
        expect(
            frames([
                moment(0.4, { ownSide: Side.Blue, roomElapsedSeconds: 0.02 }),
            ])[0]?.sting,
        ).toBe(EndSting.Loss);
    });

    it.each([
        { case: "hears of the end late", times: [0.5, 5.0] },
        { case: "first sees the end with the board open", times: [5.4] },
    ])("plays no loss's phrase on a page that $case", ({ times }) => {
        const sounds = frames(
            times.map((at) => moment(at, { ownSide: Side.Blue })),
        );
        expect(sounds.map(({ sting }) => sting)).toEqual(times.map(() => null));
    });

    it("meets the end once, on its first frame", () => {
        const sounds = frames([moment(0.5), moment(0.6), moment(5.2)]);
        expect(sounds.map(({ isMet }) => isMet)).toEqual([true, false, false]);
    });

    it.each([
        {
            page: "a page whose side lost, under the far crowd",
            ownSide: Side.Blue,
            loss: LossSound.FarCrowd,
        },
        {
            page: "a page with no car",
            ownSide: null,
            loss: LossSound.Phrase,
        },
    ])(
        "plays no sting and the crowd at its share on $page",
        ({ ownSide, loss }) => {
            const [start, held, falling] = frames(
                [
                    moment(0, { ownSide }),
                    moment(2, { ownSide }),
                    moment(5.6, { ownSide }),
                ],
                loss,
            );
            expect(start?.sting).toBeNull();
            expect(held?.crowd).toBeCloseTo(1);
            expect(falling?.crowd).toBeCloseTo(0.5);
        },
    );

    it("plays the crowd at its share on a winner's page", () => {
        const [, held, falling] = frames([moment(0), moment(2), moment(5.6)]);
        expect(held?.crowd).toBeCloseTo(1);
        expect(falling?.crowd).toBeCloseTo(0.5);
    });

    it("plays nothing and forgets the match while it is not over", () => {
        const [quiet, won] = frames([
            { ...moment(0), isOver: false },
            moment(0),
        ]);
        expect(quiet).toEqual({ sting: null, isMet: false, crowd: 0 });
        expect(won?.sting).toBe(EndSting.Win);
    });

    it("stings again for a new match", () => {
        const heard = createEndHeard();
        stepEndSounds(heard, moment(0));
        stepEndSounds(heard, { ...moment(0), isOver: false });
        expect(
            stepEndSounds(heard, moment(0, { phaseAtSeconds: 400 })).sting,
        ).toBe(EndSting.Win);
    });
});

describe("readEndSting", () => {
    it.each([
        {
            page: "a winner's",
            ownSide: Side.Orange,
            loss: LossSound.Phrase,
            sting: EndSting.Win,
        },
        {
            page: "a loser's",
            ownSide: Side.Blue,
            loss: LossSound.Phrase,
            sting: EndSting.Loss,
        },
        {
            page: "a loser's under the far crowd",
            ownSide: Side.Blue,
            loss: LossSound.FarCrowd,
            sting: null,
        },
        {
            page: "a carless",
            ownSide: null,
            loss: LossSound.Phrase,
            sting: null,
        },
    ])("gives $sting on $page page", ({ ownSide, loss, sting }) => {
        expect(readEndSting(ownSide, Side.Orange, loss)).toBe(sting);
    });
});

describe("isEndMusicDue", () => {
    //  The match won at 100 s.
    it.each([
        {
            case: "before the verdict's 2 s",
            cue: undefined,
            at: 100 + endMusicSeconds - 0.01,
            isDue: false,
        },
        {
            case: "from the verdict's 2 s on a page with no phrase noted",
            cue: undefined,
            at: 100 + endMusicSeconds,
            isDue: true,
        },
        {
            case: "from the verdict's 2 s where the phrase played none",
            cue: null,
            at: 100 + endMusicSeconds,
            isDue: true,
        },
        {
            case: "past the hold where the phrase started with the verdict",
            cue: 100.02,
            at: 100.02 + lossMusicHoldSeconds,
            isDue: true,
        },
        {
            case: "within the hold where the phrase started late",
            cue: 100.2,
            at: 100.2 + lossMusicHoldSeconds - 0.01,
            isDue: false,
        },
        {
            case: "where the phrase noted is another match's",
            cue: "other",
            at: 100 + endMusicSeconds,
            isDue: true,
        },
    ] as const)("is $isDue $case", ({ cue, at, isDue }) => {
        const world = {};
        if (cue === "other") noteLossCue(world, 40, 40.02);
        else if (cue !== undefined) noteLossCue(world, 100, cue);
        expect(isEndMusicDue(world, 100, at)).toBe(isDue);
    });
});
