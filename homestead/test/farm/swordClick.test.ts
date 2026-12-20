// @vitest-environment jsdom
import { expect, it } from "vitest";
import { takeInput } from "@spawnite/engine";
import { isSwordPress } from "../../src/farm/SwordClick";

const left = { pointerType: "mouse", button: 0 };

it("swings on a left mouse press alone, and not while a panel such as the Book holds the input", () => {
    expect(isSwordPress(left)).toBe(true);
    expect(isSwordPress({ pointerType: "mouse", button: 2 })).toBe(false);
    expect(isSwordPress({ pointerType: "touch", button: 0 })).toBe(false);

    const giveBack = takeInput();
    expect(isSwordPress(left)).toBe(false);

    giveBack();
    expect(isSwordPress(left)).toBe(true);
});
