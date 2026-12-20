// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    GatherRefusal,
    readPastReachRefusal,
} from "../../src/gathering/gather";
import { NodeKind } from "../../src/gathering/resources";
import { Tool } from "../../src/gathering/tool";

//  What a click with the crosshair on a stone past the reach tells the
//  player, by the tool in hand: the reach only where the tool would mine
//  the stone once the player moves closer, and the right tool first otherwise,
//  since moving closer would not help.

describe("a click on a stone past the reach", () => {
    it.each([
        [NodeKind.OreOutcrop, Tool.Pick, GatherRefusal.OutOfReach],
        [NodeKind.SulfurVein, Tool.Pick, GatherRefusal.OutOfReach],
        [NodeKind.OreOutcrop, Tool.Axe, GatherRefusal.WrongTool],
        [NodeKind.SulfurVein, Tool.Axe, GatherRefusal.WrongTool],
        [NodeKind.OreOutcrop, undefined, GatherRefusal.NoTool],
    ] as const)("%s with %s in hand says %s", (kind, tool, refusal) => {
        expect(readPastReachRefusal(tool, kind)).toBe(refusal);
    });
});
