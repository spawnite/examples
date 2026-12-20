// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/resources";
import { craftedRoundItems, RoundKind } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";
import {
    readCacheLine,
    readRollLine,
    readStashedLine,
    readOwedLine,
    readWinsLine,
} from "../../src/board/lines";
import { CacheShare } from "../../src/pine/pay";

//  The words the end screens read of a board: the player's own cache of
//  embers, the roll and the stash, and the mark's count.

describe("the board's lines", () => {
    it("reads the player's cache of embers by its share", () => {
        expect(readCacheLine(CacheShare.Full, 20)).toBe(
            "Your full cache: 20 embers",
        );
        expect(readCacheLine(CacheShare.Loss, 1)).toBe(
            "Your share of a fallen Pine: 1 ember",
        );
        expect(readCacheLine(CacheShare.None, 0)).toBe(
            "No cache: be active in 2 windows of 30 s or more",
        );
        expect(readCacheLine("", 0)).toBe("");
    });

    it("names the roll, its embers as more embers, and none for no roll", () => {
        const rounds = craftedRoundItems[GunFamily.Rifle][RoundKind.Charcoal];
        expect(readRollLine([{ item: rounds.item, count: 24 }])).toBe(
            `Your roll: 24 ${rounds.itemName.toLowerCase()}`,
        );
        expect(readRollLine([{ item: Material.Ember, count: 23 }])).toBe(
            "Your roll: 23 embers more",
        );
        expect(readRollLine([{ item: Material.Wood, count: 36 }])).toBe(
            "Your roll: 36 wood",
        );
        expect(readRollLine([{ item: Material.Ore, count: 4 }])).toBe(
            "Your roll: 4 ore",
        );
        expect(readRollLine([])).toBe("");
    });

    it("names what of the roll went to the stash", () => {
        expect(readStashedLine([{ item: HealItem.Bandage, count: 2 }])).toBe(
            "Your pack was full: 2 bandages went to your stash",
        );
        expect(readStashedLine([])).toBe("");
    });

    it("names one event or several on a cache paid on return", () => {
        expect(readOwedLine("13 Nov, 18:40")).toBe(
            "Paid as you came back: the Pine's event that ended 13 Nov, 18:40",
        );
        expect(readOwedLine("13 Nov, 18:40", true)).toBe(
            "Paid as you came back: the Pine's events up to the one that ended 13 Nov, 18:40",
        );
        expect(readCacheLine(CacheShare.Several, 25)).toBe(
            "Your caches from those events together: 25 embers",
        );
    });

    it("counts the world's wins", () => {
        expect(readWinsLine(0)).toBe("");
        expect(readWinsLine(1)).toBe("Held once");
        expect(readWinsLine(4)).toBe("Held 4 times");
    });
});
