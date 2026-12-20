// @vitest-environment node
import { CommandStatus } from "@spawnite/engine";
import { expect, it } from "vitest";
import { describeStartFailure } from "./pageStartLine";

//  The first session's line for a start that did not go through: the
//  command of the three that failed, and its reason or status.

it.each([
    {
        name: "a refused pick",
        failed: {
            command: "pickNight",
            status: CommandStatus.Refused,
            reason: "too-far",
        },
        line: "the window's pickNight was refused: too-far",
    },
    {
        name: "a refused deposit",
        failed: {
            command: "putIn",
            status: CommandStatus.Refused,
            reason: "not-needed",
        },
        line: "the window's putIn was refused: not-needed",
    },
    {
        name: "a refused start",
        failed: {
            command: "start",
            status: CommandStatus.Refused,
            reason: "locked",
        },
        line: "the window's start was refused: locked",
    },
    {
        name: "a start whose answer was lost",
        failed: { command: "start", status: CommandStatus.Unknown },
        line: `the window's start ended ${CommandStatus.Unknown}`,
    },
] as const)("names $name", ({ failed, line }) => {
    expect(describeStartFailure(failed)).toBe(line);
});
