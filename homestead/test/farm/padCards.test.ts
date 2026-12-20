import { describe, expect, it } from "vitest";
import { findPadStart, type PadCard } from "../../src/farm/padCards";

const on: PadCard = { isPressable: true, isLit: false };
const off: PadCard = { isPressable: false, isLit: false };
const lit: PadCard = { isPressable: true, isLit: true };
const litOff: PadCard = { isPressable: false, isLit: true };

describe("findPadStart", () => {
    it.each<[string, readonly PadCard[], number | undefined]>([
        ["no cards", [], undefined],
        [
            "none a press acts on, as a board the bag falls short of",
            [off, off],
            undefined,
        ],
        ["the first a press acts on, past one it does not", [off, on, on], 1],
        ["the lit card", [on, lit, on], 1],
        ["past a lit card a press does not act on", [litOff, off, on], 2],
        ["the lit card past an earlier one", [on, on, lit], 2],
    ])("%s", (_case, cards, start) => {
        expect(findPadStart(cards)).toBe(start);
    });
});
