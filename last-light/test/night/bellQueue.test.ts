// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readRingAnswer,
    RingAnswer,
    stepBellQueue,
    type QueuedBell,
} from "../../src/night/admission";

//  The queue at the bells and the ring's answer, as two decisions over
//  plain facts: whose turn it is, what an offer that lapses costs, and what
//  a press does.

type Bell = QueuedBell<string>;

const bell = (wait: string, turn: number, extra: Partial<Bell> = {}): Bell => ({
    wait,
    turn,
    isMissed: false,
    offeredUntilSeconds: -1,
    isStanding: true,
    ...extra,
});

/** The queue from `bells` run for `seconds` steps of a second, with the
 *  waits in `rings` starting their night as soon as they are offered: who
 *  was offered a place, in order. */
function run(
    bells: Bell[],
    seconds: number,
    { rings = [] as string[], fits = () => true } = {},
) {
    let held = bells;
    const offers: string[] = [];
    for (let now = 0; now < seconds; now++) {
        const { queue } = stepBellQueue(held, {
            nowSeconds: now,
            offerSeconds: 60,
            fits,
        });
        const offered = queue.find(
            (each) => each.offeredUntilSeconds === now + 60,
        );
        if (offered) offers.push(offered.wait);
        const isStarted = offered !== undefined && rings.includes(offered.wait);
        held = held
            .filter(({ wait }) => !isStarted || wait !== offered?.wait)
            .map((each) => {
                const next = queue.find(({ wait }) => wait === each.wait);
                return next ? { ...each, ...next } : each;
            });
    }
    return offers;
}

describe("the queue at the bells", () => {
    it("offers the head's list a place where it fits, and nobody where it does not", () => {
        const bells = [bell("ben", 2), bell("ada", 1)];
        const step = (fits: (wait: string) => boolean) =>
            stepBellQueue(bells, { nowSeconds: 10, offerSeconds: 60, fits });
        expect(step(() => true).queue).toEqual([
            {
                wait: "ada",
                turn: 1,
                isMissed: false,
                offeredUntilSeconds: 70,
                ahead: 0,
            },
            {
                wait: "ben",
                turn: 2,
                isMissed: false,
                offeredUntilSeconds: -1,
                ahead: 1,
            },
        ]);
        //  Ben's smaller list never passes Ada's.
        expect(
            step((wait) => wait === "ben").queue.map(
                (each) => each.offeredUntilSeconds,
            ),
        ).toEqual([-1, -1]);
    });

    it("holds one offer to its deadline, offering nothing beside it", () => {
        const held = [
            bell("ada", 1, { offeredUntilSeconds: 70 }),
            bell("ben", 2),
        ];
        const at = (nowSeconds: number) =>
            stepBellQueue(held, {
                nowSeconds,
                offerSeconds: 60,
                fits: () => true,
            }).queue.map(({ wait, offeredUntilSeconds, isMissed }) => [
                wait,
                offeredUntilSeconds,
                isMissed,
            ]);
        expect(at(70)).toEqual([
            ["ada", 70, false],
            ["ben", -1, false],
        ]);
        //  Lapsed: Ada's turn goes behind Ben's, who is offered in the step.
        expect(at(70.1)).toEqual([
            ["ben", 130.1, false],
            ["ada", -1, true],
        ]);
    });

    it("keeps an offer whose list no longer fits until its deadline, so a step in and out of the circle renews nothing", () => {
        const { queue } = stepBellQueue(
            [bell("ada", 1, { offeredUntilSeconds: 70 })],
            { nowSeconds: 20, offerSeconds: 60, fits: () => false },
        );
        expect(queue[0].offeredUntilSeconds).toBe(70);
    });

    it("passes two waits queued on one tick in turn, and a third between two absent homes' turns", () => {
        //  Both queued at one moment: their turns still differ.
        expect(run([bell("ada", 1), bell("ben", 2)], 200)).toEqual([
            "ada",
            "ben",
            "ada",
            "ben",
        ]);
        expect(
            run([bell("ada", 1), bell("ben", 2), bell("cy", 3)], 180, {
                rings: ["cy"],
            }),
        ).toEqual(["ada", "ben", "cy", "ada"]);
    });

    it("keeps a missed wait behind a third once the second home starts", () => {
        expect(
            run([bell("ada", 1), bell("ben", 2), bell("cy", 3)], 120, {
                rings: ["ben"],
            }),
        ).toEqual(["ada", "ben", "cy"]);
    });

    it("keeps a missed wait ahead of one that queues after its lapse, whoever goes between", () => {
        const step = (bells: Bell[], nowSeconds: number) =>
            stepBellQueue(bells, {
                nowSeconds,
                offerSeconds: 60,
                fits: () => false,
            }).queue;
        const lapsed = step(
            [
                bell("ada", 1, { offeredUntilSeconds: 5 }),
                bell("ben", 2),
                bell("cy", 3),
            ],
            6,
        );
        expect(lapsed.map(({ wait }) => wait)).toEqual(["ben", "cy", "ada"]);
        //  Cy stops waiting, and Dee's bell queues behind every turn.
        const later = lapsed
            .filter(({ wait }) => wait !== "cy")
            .map((each) => ({ ...each, isStanding: true }));
        expect(
            step([bell("dee", 5), ...later], 7).map(({ wait }) => wait),
        ).toEqual(["ben", "ada", "dee"]);
    });

    it("offers a lone wait again at once, marked missed for good", () => {
        const { queue } = stepBellQueue(
            [bell("ada", 1, { offeredUntilSeconds: 5 })],
            { nowSeconds: 6, offerSeconds: 60, fits: () => true },
        );
        expect(queue).toEqual([
            {
                wait: "ada",
                turn: 2,
                isMissed: true,
                offeredUntilSeconds: 66,
                ahead: 0,
            },
        ]);
    });

    it("drops a wait that stands no more, an offered one too, and offers the next its place in the step", () => {
        const { queue, dropped } = stepBellQueue(
            [
                bell("ada", 1, { offeredUntilSeconds: 70, isStanding: false }),
                bell("ben", 2),
            ],
            { nowSeconds: 20, offerSeconds: 60, fits: () => true },
        );
        expect(dropped).toEqual(["ada"]);
        expect(queue).toMatchObject([
            { wait: "ben", offeredUntilSeconds: 80, isMissed: false, ahead: 0 },
        ]);
    });

    it("offers nothing while the Pine's fight holds the bells, and lapses a standing offer with no miss", () => {
        const { queue } = stepBellQueue(
            [bell("ada", 1, { offeredUntilSeconds: 70 }), bell("ben", 2)],
            {
                nowSeconds: 20,
                offerSeconds: 60,
                fits: () => true,
                isHeld: true,
            },
        );
        expect(queue).toMatchObject([
            { wait: "ada", turn: 1, offeredUntilSeconds: -1, isMissed: false },
            { wait: "ben", turn: 2, offeredUntilSeconds: -1, isMissed: false },
        ]);
    });

    it("offers the head again once the Pine's fight ends", () => {
        const held = stepBellQueue(
            [bell("ada", 1, { offeredUntilSeconds: 70 })],
            {
                nowSeconds: 20,
                offerSeconds: 60,
                fits: () => true,
                isHeld: true,
            },
        );
        const { queue } = stepBellQueue(
            held.queue.map((each) => ({ ...each, isStanding: true })),
            { nowSeconds: 400, offerSeconds: 60, fits: () => true },
        );
        expect(queue).toMatchObject([
            { wait: "ada", offeredUntilSeconds: 460, isMissed: false },
        ]);
    });

    it("is empty with no bells", () => {
        expect(
            stepBellQueue([], {
                nowSeconds: 1,
                offerSeconds: 60,
                fits: () => true,
            }),
        ).toEqual({ queue: [], dropped: [] });
    });
});

describe("a ring's answer", () => {
    const answer = (facts: Partial<Parameters<typeof readRingAnswer>[0]>) =>
        readRingAnswer({
            isOffered: false,
            isQueueEmpty: true,
            fits: true,
            ...facts,
        });

    it("starts where nothing waits and the list fits, and queues the home otherwise", () => {
        expect(answer({})).toBe(RingAnswer.Start);
        expect(answer({ fits: false })).toBe(RingAnswer.Queue);
        expect(answer({ isQueueEmpty: false })).toBe(RingAnswer.Queue);
    });

    it("queues every ring while the Pine's fight holds the bells", () => {
        expect(answer({ isHeld: true })).toBe(RingAnswer.Queue);
    });

    it("starts or refuses an offered home by its list alone", () => {
        const offered = { isOffered: true, isQueueEmpty: false };
        expect(answer(offered)).toBe(RingAnswer.Start);
        expect(answer({ ...offered, fits: false })).toBe(RingAnswer.NoRoom);
    });
});
