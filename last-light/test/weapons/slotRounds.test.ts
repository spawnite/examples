// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RoundKind, roundTiers } from "../../src/weapons/arms";
import { readAmmoSlot, readRoundGainLine } from "../../src/weapons/slotRounds";

//  What a gun's ammo slot shows: the kind the gun fires now, its count in
//  the bag, the kind the next reload loads where it differs, and the
//  chosen kind that ran out. And the damage line, from the weapons' data.

/** A bag holding `counts` of each crafted kind, plain endless. */
const bag =
    (counts: Partial<Record<RoundKind, number>>) => (kind: RoundKind) =>
        kind === RoundKind.Plain ? Infinity : (counts[kind] ?? 0);

const { Plain, Charcoal, HeartCharcoal } = RoundKind;

describe("a gun's ammo slot", () => {
    it.each([
        {
            case: "a loaded gun of its chosen kind",
            loaded: 4,
            loadedKind: Charcoal,
            chosen: Charcoal,
            counts: { [Charcoal]: 12 },
            shows: { kind: Charcoal, count: 12, next: null, outOf: null },
        },
        {
            case: "plain loaded, charcoal chosen and in the bag",
            loaded: 6,
            loadedKind: Plain,
            chosen: Charcoal,
            counts: { [Charcoal]: 6 },
            shows: {
                kind: Plain,
                count: Infinity,
                next: Charcoal,
                outOf: null,
            },
        },
        {
            case: "an empty gun, its chosen kind in the bag",
            loaded: 0,
            loadedKind: Plain,
            chosen: HeartCharcoal,
            counts: { [HeartCharcoal]: 3 },
            shows: { kind: HeartCharcoal, count: 3, next: null, outOf: null },
        },
        {
            case: "the last charcoal loaded, none in the bag",
            loaded: 2,
            loadedKind: Charcoal,
            chosen: Charcoal,
            counts: {},
            shows: { kind: Charcoal, count: 0, next: null, outOf: null },
        },
        {
            case: "an empty gun whose chosen kind ran out",
            loaded: 0,
            loadedKind: Charcoal,
            chosen: Charcoal,
            counts: {},
            shows: {
                kind: Plain,
                count: Infinity,
                next: null,
                outOf: Charcoal,
            },
        },
        {
            case: "plain loaded, the chosen kind gone from the bag",
            loaded: 6,
            loadedKind: Plain,
            chosen: Charcoal,
            counts: {},
            shows: {
                kind: Plain,
                count: Infinity,
                next: null,
                outOf: Charcoal,
            },
        },
    ])("shows $case", ({ loaded, loadedKind, chosen, counts, shows }) => {
        expect(
            readAmmoSlot({ loaded, loadedKind, chosen, inBag: bag(counts) }),
        ).toEqual(shows);
    });
});

describe("the damage line", () => {
    it("says how much more each crafted kind deals to the Ashen, from the tiers", () => {
        expect(readRoundGainLine(Charcoal)).toBe(
            "50% more damage to the Ashen than plain rounds",
        );
        expect(readRoundGainLine(HeartCharcoal)).toBe(
            "100% more damage to the Ashen than plain rounds",
        );
        expect(readRoundGainLine(Plain)).toBeNull();
    });

    it("follows the tier's multiplier, never a typed number", () => {
        const percent = Math.round(
            (roundTiers[Charcoal].creatureMultiplier - 1) * 100,
        );
        expect(readRoundGainLine(Charcoal)).toContain(`${percent}%`);
    });
});
