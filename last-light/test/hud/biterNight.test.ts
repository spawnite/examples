import { describe, expect, it } from "vitest";
import type { Entity } from "@spawnite/engine/core";
import {
    noBiterNight,
    readAfterLine,
    readAfterMark,
    readAfterRecord,
    readMarksBiters,
    type BiterNight,
} from "../../src/hud/biterNight";

//  Which night a page marks its flame-biters on: the decision the lesson
//  line and the night's marks share.

const lost = 11 as Entity;
const retry = 12 as Entity;
const later = 13 as Entity;

/** One step of a page: a mark it drew while untaught, the line showing on
 *  a night or by day, or the record's flame-biter mark before and after a
 *  change. */
type Step =
    | { mark: Entity }
    | { line: Entity | null }
    | { record: { wasTaught: boolean; isTaught: boolean } };

/** Plays `steps` from no night. */
function play(steps: readonly Step[]): BiterNight {
    return steps.reduce<BiterNight>((state, step) => {
        if ("mark" in step) return readAfterMark(state, step.mark);
        if ("line" in step) return readAfterLine(state, step.line);
        return readAfterRecord(state, step.record);
    }, noBiterNight);
}

describe("the night that marks the flame-biters", () => {
    it.for([
        {
            case: "an untaught player's first night, before the line",
            steps: [{ mark: lost }],
            isTaught: false,
            marked: { [lost]: true, [retry]: true },
        },
        {
            case: "the night the line shows, its mark not yet kept by the room",
            steps: [{ mark: lost }, { line: lost }],
            isTaught: false,
            marked: { [lost]: true, [retry]: false },
        },
        {
            case: "the night the line shows, once the room keeps its mark",
            steps: [{ mark: lost }, { line: lost }],
            isTaught: true,
            marked: { [lost]: true, [retry]: false },
        },
        {
            case: "a line that resumes on the retry after a menu held it",
            steps: [{ mark: lost }, { line: lost }, { line: retry }],
            isTaught: true,
            marked: { [lost]: true, [retry]: false },
        },
        {
            case: "a lost night whose line never showed, and its retry",
            steps: [{ mark: lost }, { mark: retry }],
            isTaught: false,
            marked: { [retry]: true },
        },
        {
            case: "a line first shown in a retry's countdown",
            steps: [{ mark: lost }, { line: retry }],
            isTaught: true,
            marked: { [lost]: false, [retry]: true },
        },
        {
            case: "a line shown by day, then a later night",
            steps: [{ mark: lost }, { line: null }, { mark: later }],
            isTaught: true,
            marked: { [lost]: true, [later]: false },
        },
        {
            case: "a play check's start over, which takes the record's mark off",
            steps: [
                { mark: lost },
                { line: lost },
                { record: { wasTaught: true, isTaught: false } },
            ],
            isTaught: false,
            marked: { [lost]: true, [later]: true },
        },
        {
            case: "the night the line shows, while the room's first keeping waits",
            steps: [
                { mark: lost },
                { line: lost },
                { record: { wasTaught: false, isTaught: false } },
            ],
            isTaught: false,
            marked: { [lost]: true, [later]: false },
        },
        {
            case: "a returning player, taught on another page",
            steps: [],
            isTaught: true,
            marked: { [lost]: false, [later]: false },
        },
    ] satisfies readonly {
        case: string;
        steps: readonly Step[];
        isTaught: boolean;
        marked: Record<number, boolean>;
    }[])("marks on $case", ({ steps, isTaught, marked }) => {
        const state = play(steps);
        for (const [siege, isMarked] of Object.entries(marked))
            expect(
                readMarksBiters({
                    siege: Number(siege) as Entity,
                    isTaught,
                    state,
                }),
                `night ${siege}`,
            ).toBe(isMarked);
    });
});
