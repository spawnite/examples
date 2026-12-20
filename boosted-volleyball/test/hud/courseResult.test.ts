// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readResultBest } from "../../src/hud/CourseHud";

//  What the result says of the best: a new best only against a best seen
//  before the result, and the circuit's saved best beside any other clear,
//  read as it stands, so a screen that first opens on a result shows it.

describe("readResultBest", () => {
    it.each([
        {
            case: "a slower clear",
            read: { seconds: 8, bestBefore: 6, savedBest: 6 },
            says: { isNewBest: false, best: 6 },
        },
        {
            case: "a tie",
            read: { seconds: 6, bestBefore: 6, savedBest: 6 },
            says: { isNewBest: false, best: 6 },
        },
        {
            case: "a faster clear",
            read: { seconds: 5, bestBefore: 6, savedBest: 5 },
            says: { isNewBest: true, best: null },
        },
        {
            case: "a first clear",
            read: { seconds: 9, bestBefore: null, savedBest: 9 },
            says: { isNewBest: true, best: null },
        },
        {
            case: "a screen first opened on the result",
            read: { seconds: 8, bestBefore: undefined, savedBest: 6 },
            says: { isNewBest: false, best: 6 },
        },
        {
            case: "a screen first opened on the result, the best not read yet",
            read: { seconds: 8, bestBefore: undefined, savedBest: null },
            says: { isNewBest: false, best: null },
        },
    ])("says $says of $case", ({ read, says }) => {
        expect(readResultBest(read)).toEqual(says);
    });
});
