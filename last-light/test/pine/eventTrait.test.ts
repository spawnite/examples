// @vitest-environment node
import { expect, it } from "vitest";
import { PineBossFaceTrait, PineEnd } from "../../src/pine/eventTrait";

//  The trait module is a leaf the Pine's rules and the siege import: it
//  loads first, alone, with nothing of theirs it would wait on.
it("loads the Pine's traits first and alone", () => {
    expect(PineEnd.Held).toBe("held");
    expect(PineBossFaceTrait).toBeDefined();
});
