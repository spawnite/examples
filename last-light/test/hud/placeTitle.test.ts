// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    advanceTitles,
    dropTitles,
    emptyTitles,
    isLessonTaught,
    noteTaughtLesson,
    postTitle,
    readTitleEnd,
    readTitleSeconds,
    settleTaughtLessons,
    TitleSource,
    TitleTone,
    titleWaitSeconds,
    type PlaceTitle,
    type TitleQueue,
} from "../../src/hud/placeTitle";
import { Lesson } from "../../src/hud/lessons";
import type { World } from "@spawnite/engine/core";

//  The place's title: one at a time, a newer crossing of the same place
//  replacing its own, another place's waiting behind it, and every one
//  waiting while a fight's prompt holds the top of the screen.

const deep: PlaceTitle = {
    source: TitleSource.Deep,
    title: "The Deep",
    line: "Its creatures spot you up close, and hear gunshots from farther off",
    tone: TitleTone.Deep,
};
const deep2: PlaceTitle = { ...deep, title: "Deep 2", line: undefined };
const pvp: PlaceTitle = {
    source: TitleSource.Pvp,
    title: "PvP zone",
    line: "Players can hurt you here",
    tone: TitleTone.Danger,
};

/** The title `queue` shows, by its name. */
const readShown = (queue: TitleQueue) => queue.shown?.title.title ?? null;

describe("the place's title", () => {
    it("stays 6 s with a sentence, 15 s with a first visit's lines, 3 s as a name alone, or an explicit hold", () => {
        expect(readTitleSeconds(deep)).toBe(6);
        expect(readTitleSeconds({ ...deep, seconds: 8 })).toBe(8);
        expect(readTitleSeconds(pvp)).toBe(6);
        expect(readTitleSeconds(deep2)).toBe(3);
        expect(
            readTitleSeconds({ ...deep, more: ["One line.", "Another."] }),
        ).toBe(15);
    });

    it("shows a title as it is posted, for its seconds, then nothing", () => {
        let queue = postTitle(emptyTitles, deep, 10);
        queue = advanceTitles(queue, 10, false);
        expect(readShown(queue)).toBe("The Deep");
        expect(readShown(advanceTitles(queue, 15.9, false))).toBe("The Deep");
        expect(readShown(advanceTitles(queue, 16, false))).toBeNull();
    });

    it("replaces a place's own title at once, as a depth crossed reads over the Deep's", () => {
        let queue = advanceTitles(postTitle(emptyTitles, deep, 10), 10, false);
        queue = advanceTitles(postTitle(queue, deep2, 11), 11, false);
        expect(readShown(queue)).toBe("Deep 2");
        expect(queue.waiting).toHaveLength(0);
        //  Its own seconds, from its own post.
        expect(readShown(advanceTitles(queue, 13.9, false))).toBe("Deep 2");
    });

    it("shows another place's title after the one showing, never both at once", () => {
        //  Into the Deep inside the PvP wedge: both cross at one step.
        let queue = postTitle(emptyTitles, deep, 10);
        queue = advanceTitles(postTitle(queue, pvp, 10), 10, false);
        expect(readShown(queue)).toBe("The Deep");
        expect(readShown(advanceTitles(queue, 15, false))).toBe("The Deep");
        queue = advanceTitles(queue, 16, false);
        expect(readShown(queue)).toBe("PvP zone");
        expect(readShown(advanceTitles(queue, 22, false))).toBeNull();
    });

    it("waits while a fight's prompt holds the top, then shows for its whole seconds", () => {
        let queue = advanceTitles(postTitle(emptyTitles, deep, 10), 10, true);
        expect(readShown(queue)).toBeNull();
        queue = advanceTitles(queue, 20, true);
        expect(readShown(queue)).toBeNull();
        queue = advanceTitles(queue, 21, false);
        expect(readShown(queue)).toBe("The Deep");
        expect(readShown(advanceTitles(queue, 26.9, false))).toBe("The Deep");
    });

    it("drops a title that has waited too long to name a place still near", () => {
        let queue = advanceTitles(postTitle(emptyTitles, deep, 10), 10, true);
        queue = advanceTitles(queue, 10 + titleWaitSeconds, false);
        expect(readShown(queue)).toBeNull();
        expect(queue.waiting).toHaveLength(0);
    });

    it("keeps the clock of a title a hold falls on, so it ends on time", () => {
        let queue = advanceTitles(postTitle(emptyTitles, deep, 10), 10, false);
        queue = advanceTitles(queue, 12, true);
        expect(queue.shown?.atSeconds).toBe(10);
        expect(readShown(advanceTitles(queue, 16, false))).toBeNull();
    });

    it("stands a shown title's clock still while a higher news line holds the row, so it goes on for the seconds it missed", () => {
        let queue = advanceTitles(postTitle(emptyTitles, deep, 10), 10, false);
        //  Read for two seconds, then a wave cleared takes the row for four.
        queue = advanceTitles(queue, 12, false, undefined, true);
        queue = advanceTitles(queue, 16, false, undefined, true);
        expect(queue.shown?.atSeconds).toBe(10);
        queue = advanceTitles(queue, 16, false);
        expect(queue.shown?.atSeconds).toBe(14);
        expect(readShown(advanceTitles(queue, 19.9, false))).toBe("The Deep");
        expect(readShown(advanceTitles(queue, 20, false))).toBeNull();
    });

    it("keeps a title waiting behind a higher news line past the wait that drops a stale one", () => {
        let queue = advanceTitles(
            postTitle(emptyTitles, deep, 10),
            10,
            false,
            undefined,
            true,
        );
        queue = advanceTitles(
            queue,
            10 + titleWaitSeconds + 5,
            false,
            undefined,
            true,
        );
        expect(readShown(queue)).toBeNull();
        queue = advanceTitles(queue, 10 + titleWaitSeconds + 5, false);
        expect(readShown(queue)).toBe("The Deep");
    });

    it.each([
        ["another place's title posted", "PvP zone"],
        ["another place's title dropped", null],
        ["another place's title posted with a deadline that passes", null],
    ])(
        "keeps the pause of a shown title through %s during it, and credits a title posted then only from its post",
        (crossing, after) => {
            //  The Deep's title read for two seconds, held from 12 to 20.
            let queue = postTitle(emptyTitles, deep, 10);
            if (crossing === "another place's title dropped")
                queue = postTitle(queue, pvp, 10);
            queue = advanceTitles(queue, 10, false);
            queue = advanceTitles(queue, 12, false, undefined, true);
            if (crossing === "another place's title dropped")
                queue = dropTitles(queue, TitleSource.Pvp);
            else
                queue = postTitle(
                    queue,
                    pvp,
                    18,
                    crossing === "another place's title posted"
                        ? undefined
                        : 22,
                );
            queue = advanceTitles(queue, 18, false, undefined, true);
            queue = advanceTitles(queue, 20, false);
            expect(queue.shown?.atSeconds).toBe(18);
            expect(queue.waiting.map((each) => each.sinceSeconds)).toEqual(
                crossing === "another place's title dropped" ? [] : [20],
            );
            expect(readShown(advanceTitles(queue, 23.9, false))).toBe(
                "The Deep",
            );
            expect(readShown(advanceTitles(queue, 24, false))).toBe(after);
        },
    );

    it.each([
        [13, 18, ["PvP zone", "The Deep"]],
        [18, 13, ["The Deep", "PvP zone"]],
        [15, 15, ["The Deep", "PvP zone"]],
    ])(
        "shows two titles posted during a news line's hold in the order they came, PvP at %s and the Deep at %s",
        (pvpAt, deepAt, order) => {
            let queue = advanceTitles(emptyTitles, 12, false, undefined, true);
            for (const [title, at] of [
                [pvp, pvpAt],
                [deep, deepAt],
            ] as const)
                if (at === Math.min(pvpAt, deepAt))
                    queue = postTitle(queue, title, at);
            for (const [title, at] of [
                [pvp, pvpAt],
                [deep, deepAt],
            ] as const)
                if (at !== Math.min(pvpAt, deepAt))
                    queue = postTitle(queue, title, at);
            queue = advanceTitles(queue, 20, false);
            expect(readShown(queue)).toBe(order[0]);
            const first = queue.shown ? readTitleEnd(queue.shown) : 0;
            expect(readShown(advanceTitles(queue, first, false))).toBe(
                order[1],
            );
        },
    );

    it("lets a title's deadline run through a news line's pause", () => {
        let queue = advanceTitles(
            postTitle(emptyTitles, pvp, 10, 14),
            10,
            false,
            undefined,
            true,
        );
        queue = advanceTitles(queue, 15, false);
        expect(readShown(queue)).toBeNull();
        expect(queue.waiting).toHaveLength(0);
    });

    it("shows the Deep's title first where the PvP zone's was shown on the same step, whichever view read first", () => {
        //  The PvP view posts and steps the queue before the Deep view posts.
        let queue = advanceTitles(postTitle(emptyTitles, pvp, 10), 10, false);
        expect(readShown(queue)).toBe("PvP zone");
        queue = advanceTitles(postTitle(queue, deep, 10), 10, false);
        expect(readShown(queue)).toBe("The Deep");
        queue = advanceTitles(queue, 16, false);
        expect(readShown(queue)).toBe("PvP zone");
    });

    it("keeps a title shown a step earlier in front of a newer post", () => {
        let queue = advanceTitles(postTitle(emptyTitles, pvp, 10), 10, false);
        queue = advanceTitles(postTitle(queue, deep, 10.1), 10.1, false);
        expect(readShown(queue)).toBe("PvP zone");
    });

    it("shows the Deep's title first of two that waited out a hold together", () => {
        let queue = postTitle(emptyTitles, pvp, 10);
        queue = advanceTitles(postTitle(queue, deep, 10), 10, true);
        queue = advanceTitles(queue, 12, false);
        expect(readShown(queue)).toBe("The Deep");
    });

    it("ends a title by its deadline, waiting or shown, as the PvP zone's in a claim's light runs from the crossing", () => {
        //  Posted in a claim's light behind a lesson: never shown once its
        //  deadline passes.
        let queue = postTitle(emptyTitles, pvp, 10, 14);
        queue = advanceTitles(queue, 10, true);
        queue = advanceTitles(queue, 16, false);
        expect(readShown(queue)).toBeNull();
        expect(queue.waiting).toHaveLength(0);
        //  Released at 12: what is left of its seconds.
        queue = advanceTitles(postTitle(emptyTitles, pvp, 10, 14), 12, false);
        expect(readShown(queue)).toBe("PvP zone");
        expect(readShown(advanceTitles(queue, 14, false))).toBeNull();
    });

    it("lets another title show while a quiet source's waits, as the PvP zone's in a claim's light", () => {
        const quiet = new Set([TitleSource.Pvp]);
        let queue = advanceTitles(
            postTitle(emptyTitles, pvp, 10, 14),
            10,
            false,
            quiet,
        );
        expect(readShown(queue)).toBeNull();
        queue = advanceTitles(postTitle(queue, deep, 11), 11, false, quiet);
        expect(readShown(queue)).toBe("The Deep");
    });

    it("ends a title shown late at its deadline, so its fade fits what is left", () => {
        let queue = advanceTitles(
            postTitle(emptyTitles, pvp, 10, 14),
            10,
            true,
        );
        queue = advanceTitles(queue, 12, false);
        expect(readShown(queue)).toBe("PvP zone");
        expect(queue.shown && readTitleEnd(queue.shown)).toBe(14);
    });

    it("takes a shown title down while its source is quiet, and brings it back with what was left of its seconds", () => {
        let queue = advanceTitles(postTitle(emptyTitles, pvp, 10), 10, false);
        queue = advanceTitles(queue, 11, false, new Set([TitleSource.Pvp]));
        expect(readShown(queue)).toBeNull();
        queue = advanceTitles(queue, 12, false);
        expect(readShown(queue)).toBe("PvP zone");
        expect(queue.shown && readTitleEnd(queue.shown)).toBe(16);
        expect(readShown(advanceTitles(queue, 16, false))).toBeNull();
    });
});

describe("a lesson a title teaches", () => {
    it("stays taught until the player's record holds it, and is taught again when a start over takes the mark off", () => {
        const world = {} as World;
        noteTaughtLesson(world, Lesson.Deep);
        //  The link lost the mark: still owed.
        expect(settleTaughtLessons(world, [])).toEqual([Lesson.Deep]);
        expect(isLessonTaught(world, Lesson.Deep)).toBe(true);
        //  The record holds it: nothing owed.
        expect(settleTaughtLessons(world, [Lesson.Deep])).toEqual([]);
        expect(isLessonTaught(world, Lesson.Deep)).toBe(true);
        //  A play check's start over took it off: untaught.
        expect(settleTaughtLessons(world, [])).toEqual([]);
        expect(isLessonTaught(world, Lesson.Deep)).toBe(false);
    });
});
