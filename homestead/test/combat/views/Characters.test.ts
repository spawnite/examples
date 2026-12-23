// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { describe, expect, it } from "vitest";
import { readSheetDirections } from "../../../src/combat/kits/diorama-village/characters";
import {
    playerDirections,
    playerSheet,
} from "../../../src/combat/views/Swordplay";

holdTestTempo();

const diagonals = ["down-right", "down-left", "up-right", "up-left"] as const;

//  The sprite plays a diagonal's own row only where it faces eight ways,
//  and the layers over the body play the body's frame only where they
//  face the same ways it does.
describe("the adventurer on a diagonal", () => {
    it("faces eight ways, the layers over it the same", () => {
        expect(readSheetDirections(playerSheet)).toBe(8);
        expect(playerDirections).toBe(8);
    });

    it.each(diagonals)("draws its own rows facing %s", (way) => {
        for (const clip of [
            `run-${way}`,
            `idle-${way}`,
            `staff-run-${way}`,
            `staff-idle-${way}`,
        ])
            expect(Object.hasOwn(playerSheet.clips, clip), clip).toBe(true);
    });
});
