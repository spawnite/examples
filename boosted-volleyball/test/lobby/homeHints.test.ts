// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isRankSelectShown } from "../../src/lobby/homeHints";
import { hintWords, stripWords } from "../../src/lobby/homeContent";
import { menuWords } from "../../src/lobby/menuContent";
import { HomeMode } from "../../src/lobby/homeModes";

describe("isRankSelectShown", () => {
    const searching = {
        title: stripWords.searching("Ranked"),
        clock: "0:22",
        line: null,
        canCancel: true,
        isWorking: true,
        nextMode: HomeMode.Ranked,
    };

    it("offers Select while Play Ranked is open", () => {
        expect(isRankSelectShown({ canPlay: true, strip: null })).toBe(true);
    });

    it("offers nothing while nothing on the page takes Select", () => {
        expect(isRankSelectShown({ canPlay: false, strip: null })).toBe(false);
    });

    it("leaves Cancel on the strip while the queue runs", () => {
        expect(isRankSelectShown({ canPlay: false, strip: searching })).toBe(
            false,
        );
        expect(isRankSelectShown({ canPlay: true, strip: searching })).toBe(
            false,
        );
    });
});

it("names the search's cancel alike on the strip and in the menu", () => {
    expect(stripWords.cancel).toBe(menuWords.cancelSearch);
    expect(hintWords.cancelSearch).toBe(menuWords.cancelSearch);
    expect(menuWords.cancelSearch).toBe("Cancel search");
});
