// @vitest-environment node
import { describe, expect, it } from "vitest";
import { drills } from "../../src/practice/drills";

//  The names the engine's Controls lists for practice's keys, which must
//  say what the practice screens call them, and what the same key does in
//  a match: Tab and View hold the scoreboard there.

describe("practice's keys in the Controls", () => {
    it("names both uses of Next and of the training menu's key", () => {
        const { nextDrill, previousDrill, lessonMenu } = drills.actions;
        expect(
            [nextDrill, previousDrill, lessonMenu].map(
                (action) => action.displayName,
            ),
        ).toEqual([
            "Next shot / Skip step",
            "Previous shot",
            "Scoreboard / Practice menu",
        ]);
    });
});
