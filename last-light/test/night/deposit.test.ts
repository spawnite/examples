// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    addPut,
    readDue,
    shareReturn,
    spendLatest,
    sumPuts,
    takePut,
    trimPuts,
    type LanternPut,
} from "../../src/night/deposit";
import { Material } from "../../src/gathering/resources";

//  What players put into a lantern, as plain lists: what counts toward the
//  need, what comes back out, and who gets a return.

const ember = (account: string, count: number): LanternPut => ({
    account,
    material: Material.Ember,
    count,
});
const sulfur = (account: string, count: number): LanternPut => ({
    account,
    material: Material.Sulfur,
    count,
});

describe("what is put in", () => {
    it("adds to the player's last put of the same thing, and keeps the order otherwise", () => {
        const puts = [ember("ada", 5), ember("ben", 3)];
        expect(addPut(puts, ember("ben", 2))).toEqual([
            ember("ada", 5),
            ember("ben", 5),
        ]);
        //  Ada's earlier put keeps its place, and the new one is the latest.
        expect(addPut(puts, ember("ada", 2))).toEqual([
            ember("ada", 5),
            ember("ben", 3),
            ember("ada", 2),
        ]);
    });

    it("sums every put, or the named players' alone", () => {
        const puts = [ember("ada", 5), sulfur("ben", 4), ember("ben", 3)];
        expect(sumPuts(puts)).toEqual({ ember: 8, sulfur: 4 });
        expect(sumPuts(puts, ["ben"])).toEqual({ ember: 3, sulfur: 4 });
        expect(sumPuts(puts, [])).toEqual({});
    });

    it("leaves due what the counted players have not put in, never under none", () => {
        const need = { ember: 45, sulfur: 12 };
        const puts = [ember("ada", 40), sulfur("ben", 12), ember("cy", 9)];
        expect(readDue(need, puts, ["ada", "ben"])).toEqual({ ember: 5 });
        expect(readDue(need, puts, ["ada"])).toEqual({ ember: 5, sulfur: 12 });
        expect(readDue(need, puts, ["ada", "ben", "cy"])).toEqual({});
    });
});

describe("what a player takes back", () => {
    it("is the player's own, the latest put first", () => {
        const puts = [ember("ada", 5), ember("ben", 3), ember("ada", 2)];
        expect(takePut(puts, ember("ada", 4))).toEqual([
            ember("ada", 3),
            ember("ben", 3),
        ]);
        expect(takePut(puts, ember("ada", 7))).toEqual([ember("ben", 3)]);
    });

    it("is never more than the player put in", () => {
        const puts = [ember("ada", 5), ember("ben", 3)];
        expect(() => takePut(puts, ember("ben", 4))).toThrow("put in");
        expect(() => takePut(puts, sulfur("ben", 1))).toThrow("put in");
    });
});

describe("what passes the need", () => {
    it("goes back latest first, across the counted players", () => {
        const puts = [ember("ada", 20), ember("ben", 20), ember("cy", 10)];
        expect(trimPuts(puts, { ember: 35 }, ["ada", "ben", "cy"])).toEqual({
            kept: [ember("ada", 20), ember("ben", 15)],
            back: [ember("cy", 10), ember("ben", 5)],
        });
    });

    it("leaves a player who does not count alone", () => {
        const puts = [ember("ada", 20), ember("ben", 20)];
        expect(trimPuts(puts, { ember: 20 }, ["ada"])).toEqual({
            kept: puts,
            back: [],
        });
    });

    it("is all of a material the need does not name", () => {
        expect(trimPuts([sulfur("ada", 4)], { ember: 5 }, ["ada"])).toEqual({
            kept: [],
            back: [sulfur("ada", 4)],
        });
    });
});

describe("what a replay's boost spends", () => {
    it("takes the boost's embers from the counted players' latest puts, and leaves the rest for the rise", () => {
        const puts = [
            ember("ada", 20),
            sulfur("ada", 4),
            ember("ben", 10),
            ember("cy", 5),
        ];
        expect(spendLatest(puts, { ember: 12 }, ["ada", "ben"])).toEqual({
            kept: [ember("ada", 18), sulfur("ada", 4), ember("cy", 5)],
            spent: [ember("ben", 10), ember("ada", 2)],
        });
    });
});

describe("a return", () => {
    it("shares the design page's worked loss: 45 embers and 12 sulfur, 23, 15 and 7 put in", () => {
        const puts = [
            ember("ada", 23),
            sulfur("ben", 12),
            ember("ben", 15),
            ember("cy", 7),
        ];
        expect(shareReturn(puts, { ember: 40, sulfur: 10 })).toEqual(
            new Map([
                ["ada", { ember: 21 }],
                ["ben", { ember: 13, sulfur: 10 }],
                ["cy", { ember: 6 }],
            ]),
        );
    });

    it("gives a left over ember on a tie to whose put came first", () => {
        const puts = [ember("ben", 5), ember("ada", 5)];
        expect(shareReturn(puts, { ember: 9 })).toEqual(
            new Map([
                ["ben", { ember: 5 }],
                ["ada", { ember: 4 }],
            ]),
        );
    });

    it("counts a player's puts of one thing together", () => {
        const puts = [ember("ada", 1), ember("ben", 8), ember("ada", 1)];
        expect(shareReturn(puts, { ember: 9 })).toEqual(
            new Map([
                ["ada", { ember: 2 }],
                ["ben", { ember: 7 }],
            ]),
        );
    });

    it("gives everything back whole, and nothing to nobody", () => {
        const puts = [ember("ada", 23), sulfur("ben", 12)];
        expect(shareReturn(puts, sumPuts(puts))).toEqual(
            new Map([
                ["ada", { ember: 23 }],
                ["ben", { sulfur: 12 }],
            ]),
        );
        expect(shareReturn(puts, {})).toEqual(new Map());
        expect(shareReturn([], { ember: 4 })).toEqual(new Map());
    });

    //  Every split of a return adds up to it, and pays nobody more than
    //  they put in.
    it.each([1, 2, 7, 44, 89, 90])("adds up for %i of 90", (back) => {
        const puts = [ember("a", 1), ember("b", 29), ember("c", 60)];
        const shares = shareReturn(puts, { ember: back });
        const sum = [...shares.values()].reduce(
            (total, { ember: count = 0 }) => total + count,
            0,
        );
        expect(sum).toBe(back);
        for (const { account, count } of puts)
            expect(shares.get(account)?.ember ?? 0).toBeLessThanOrEqual(count);
    });
});
