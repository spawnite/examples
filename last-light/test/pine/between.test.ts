// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    noteRoar,
    readPick,
    readRoarGap,
    readWardenAim,
    scanSeen,
} from "../../src/pine/between";
import {
    pineBossBetween,
    pineBossStrike,
    readReturnLead,
} from "../../src/pine/bossRules";

//  Whom the Warden faces between its strikes: a pick casts at most eight
//  sight rays, nearest first, and the next goes on past the hidden ones it
//  checked; it roars at each defender it sees once a gap, and at a lone
//  one twice; it turns by the quarters nearest them from where it faces.

describe("the Warden's sight scan", () => {
    const ranked = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const seenOnly =
        (...seen: string[]) =>
        (each: string) =>
            seen.includes(each);

    it("sees the nearest in sight within its eight rays and starts a new sweep", () => {
        expect(scanSeen(ranked, [], seenOnly("c", "e"))).toEqual({
            seen: "c",
            checked: [],
            isSwept: false,
        });
    });

    it("reaches a ninth in sight past eight hidden nearer, on its next pick", () => {
        const first = scanSeen(ranked, [], seenOnly("i"));
        expect(first).toEqual({
            seen: null,
            checked: ranked.slice(0, 8),
            isSwept: false,
        });
        expect(scanSeen(ranked, first.checked, seenOnly("i")).seen).toBe("i");
    });

    it("reaches a defender in sight who moved up the order between two picks", () => {
        const first = scanSeen(ranked, [], seenOnly("i"));
        //  The ninth steps in to eighth, the eighth back to ninth.
        const moved = ["a", "b", "c", "d", "e", "f", "g", "i", "h", "j"];
        expect(scanSeen(moved, first.checked, seenOnly("i")).seen).toBe("i");
    });

    it("casts no ray twice in a sweep and ends it once it has checked them all", () => {
        const cast: string[] = [];
        const isSeen = (each: string) => {
            cast.push(each);
            return false;
        };
        const first = scanSeen(ranked, [], isSeen);
        const second = scanSeen(ranked, first.checked, isSeen);
        expect(cast).toEqual(ranked);
        expect(second).toEqual({ seen: null, checked: [], isSwept: true });
    });

    it("drops a checked defender who left", () => {
        const many = "abcdefghijklmnopqrst".split("");
        const first = scanSeen(many, [], seenOnly());
        const left = many.filter((each) => each !== "c");
        const second = scanSeen(left, first.checked, seenOnly());
        expect(second.checked).toEqual(left.slice(0, 15));
        expect(second.isSwept).toBe(false);
    });

    it("takes a nearer one that came into sight over a further one, from a new sweep", () => {
        expect(scanSeen(ranked, [], seenOnly("b", "i")).seen).toBe("b");
    });
});

describe("whom the Warden faces next", () => {
    const gapWith = (roared: string | null, roaredBefore: string | null) => ({
        roared,
        roaredBefore,
        hasRepeated: false,
        gapDueAtSeconds: 106,
    });
    const counting = (seen: readonly string[]) => {
        const cast: string[] = [];
        return {
            cast,
            isSeen: (each: string) => {
                cast.push(each);
                return seen.includes(each);
            },
        };
    };

    it("roars at a lone defender once more once its sweep found nobody else", () => {
        const { cast, isSeen } = counting(["a"]);
        expect(
            readPick({
                ranked: ["a"],
                checked: [],
                gap: gapWith("a", null),
                isSeen,
            }).target,
        ).toBe("a");
        expect(cast).toEqual(["a"]);
    });

    it("roars at neither of two it roared at, both still in sight", () => {
        const { isSeen } = counting(["a", "b"]);
        expect(
            readPick({
                ranked: ["a", "b"],
                checked: [],
                gap: gapWith("b", "a"),
                isSeen,
            }).target,
        ).toBeNull();
    });

    it("repeats nobody while its sweep has defenders left to check, and counts the repeat's ray in its eight", () => {
        const ranked = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
        const first = counting(["a", "j"]);
        const pick = readPick({
            ranked,
            checked: [],
            gap: gapWith("a", null),
            isSeen: first.isSeen,
        });
        expect(pick.target).toBeNull();
        expect(first.cast.length).toBeLessThanOrEqual(8);
        const second = counting(["a", "j"]);
        expect(
            readPick({
                ranked,
                checked: pick.checked,
                gap: gapWith("a", null),
                isSeen: second.isSeen,
            }).target,
        ).toBe("j");
    });

    it("repeats nobody on a sweep that spanned picks, where one found hidden may have stepped out since", () => {
        const ranked = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
        const first = readPick({
            ranked,
            checked: [],
            gap: gapWith("a", null),
            isSeen: counting(["a"]).isSeen,
        });
        expect(first.target).toBeNull();
        //  b, checked hidden on the first pick, stepped out of cover.
        const second = readPick({
            ranked,
            checked: first.checked,
            gap: gapWith("a", null),
            isSeen: counting(["a", "b"]).isSeen,
        });
        expect(second.target).toBeNull();
        expect(
            readPick({
                ranked,
                checked: second.checked,
                gap: gapWith("a", null),
                isSeen: counting(["a", "b"]).isSeen,
            }).target,
        ).toBe("b");
    });

    it("sweeps the rest and repeats within its eight rays, the others all hidden", () => {
        const { cast, isSeen } = counting(["a"]);
        expect(
            readPick({
                ranked: ["a", "b", "c", "d", "e", "f", "g", "h"],
                checked: [],
                gap: gapWith("a", null),
                isSeen,
            }).target,
        ).toBe("a");
        expect(cast).toEqual(["b", "c", "d", "e", "f", "g", "h", "a"]);
    });

    it("repeats a lone defender only once a gap", () => {
        const { isSeen } = counting(["a"]);
        expect(
            readPick({
                ranked: ["a"],
                checked: [],
                gap: { ...gapWith("a", null), hasRepeated: true },
                isSeen,
            }).target,
        ).toBeNull();
    });
});

describe("the Warden's aim", () => {
    const degrees = (value: number) => (value * Math.PI) / 180;
    const windUp = pineBossStrike.windUpSeconds;
    const roomy = { trunkYaw: 0, nowSeconds: 100, dueAtSeconds: 200 };

    it.each([
        //  Facing, the defender, both from the trunk's bearing, and the
        //  quarters it turns, 0 to roar where it stands.
        [40, 46, 0],
        [40, 84, 0],
        [40, 86, 1],
        [-40, 6, 1],
        [-40, -84, 0],
        [-40, -86, -1],
        [40, -30, -1],
        [40, 180, 2],
    ])(
        "facing %s degrees, a defender at %s turns it %s quarters, from where it faces",
        (facing, bearing, quarters) => {
            expect(
                readWardenAim({
                    ...roomy,
                    yaw: degrees(facing),
                    bearing: degrees(bearing),
                }),
            ).toBe(quarters);
        },
    );

    it("budgets the turn back from the heading its turn ends at", () => {
        //  From 40 degrees left a quarter ends 130 degrees off the trunk:
        //  a quarter back and 40 degrees more.
        const needs =
            pineBossBetween.quarterSeconds +
            pineBossBetween.roarSeconds +
            readReturnLead(true, degrees(130)) +
            windUp;
        const aim = (dueAtSeconds: number) =>
            readWardenAim({
                yaw: degrees(40),
                bearing: degrees(130),
                trunkYaw: 0,
                nowSeconds: 100,
                dueAtSeconds,
            });
        expect(aim(100 + needs + 0.01)).toBe(1);
        expect(aim(100 + needs - 0.01)).toBeNull();
    });

    it("roars where it stands only where the roar and the turn back fit", () => {
        const needs =
            pineBossBetween.roarSeconds +
            readReturnLead(true, degrees(40)) +
            windUp;
        const aim = (dueAtSeconds: number) =>
            readWardenAim({
                yaw: degrees(40),
                bearing: degrees(50),
                trunkYaw: 0,
                nowSeconds: 100,
                dueAtSeconds,
            });
        expect(aim(100 + needs + 0.01)).toBe(0);
        expect(aim(100 + needs - 0.01)).toBeNull();
    });
});

describe("whom the Warden roared at", () => {
    it("starts each gap empty, its first included", () => {
        expect(readRoarGap(undefined, 106)).toEqual({
            roared: null,
            roaredBefore: null,
            hasRepeated: false,
            gapDueAtSeconds: 106,
        });
        const kept = noteRoar(readRoarGap<string>(undefined, 106), "a");
        expect(readRoarGap(kept, 106)).toBe(kept);
        expect(readRoarGap(kept, 112).roared).toBeNull();
    });

    it("keeps both of two defenders it roared at in one gap, and one repeat", () => {
        let gap = readRoarGap<string>(undefined, 106);
        gap = noteRoar(gap, "a");
        gap = noteRoar(gap, "b");
        expect([gap.roared, gap.roaredBefore]).toEqual(["b", "a"]);
        expect(gap.hasRepeated).toBe(false);
        gap = noteRoar(gap, "b");
        expect([gap.roared, gap.roaredBefore]).toEqual(["b", "a"]);
        expect(gap.hasRepeated).toBe(true);
    });
});
