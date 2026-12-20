// @vitest-environment node
import { describe, expect } from "vitest";
import {
    CommandRefusal,
    CommandStatus,
    maxRefusalDetailLength,
    Refusal,
} from "@spawnite/engine/core";
import { BuildRefusal } from "@spawnite/engine/building";
import { it } from "@spawnite/engine/testing";
import { HomePiece, Material } from "../../src/home/pieces";
import {
    formatMissingMaterialLine,
    formatRefundLine,
    homeCommandRefusalLines,
    readHomeRefusalLine,
    refundDroppedLine,
    TakeDownRefusalLine,
} from "../../src/home/refusals";
import { HomeRefusal, homeRefusalLines } from "../../src/home/rules";
import { blockCell, makeSite, placeAs } from "./site";

//  Every refusal a player can meet on placement or take-down has one short
//  line in words, and a missing material names its material and count.

describe("refusal lines in words", () => {
    it("maps every engine, building and home refusal code explicitly without falling back", () => {
        const codes: string[] = [
            ...Object.values(CommandRefusal),
            ...Object.values(BuildRefusal),
            Refusal.Downed,
            Refusal.OutOfRange,
            Refusal.NoResource,
            "not-a-piece",
        ];
        for (const code of codes) {
            const mapped = homeCommandRefusalLines[code];
            expect(mapped, `explicit entry for ${code}`).toBeDefined();
            const line = readHomeRefusalLine({ refusal: code });
            expect(line).toBe(mapped);
            expect(line).not.toBe("Can't do that here");
            expect(line.length, `line for ${code}`).toBeGreaterThan(0);
            expect(line.length, `line for ${code} length`).toBeLessThanOrEqual(
                maxRefusalDetailLength,
            );
        }
        for (const [code, line] of Object.entries(homeRefusalLines)) {
            expect(line.length, `home refusal ${code}`).toBeGreaterThan(0);
            expect(line.length, `home refusal ${code}`).toBeLessThanOrEqual(
                maxRefusalDetailLength,
            );
        }
        for (const [name, line] of Object.entries(TakeDownRefusalLine)) {
            expect(line.length, `take-down line ${name}`).toBeGreaterThan(0);
            expect(line.length, `take-down line ${name}`).toBeLessThanOrEqual(
                maxRefusalDetailLength,
            );
        }
        expect(refundDroppedLine.length).toBeGreaterThan(0);
        expect(refundDroppedLine.length).toBeLessThanOrEqual(
            maxRefusalDetailLength,
        );
        //  Pin home-specific overrides directly so deleting an override cannot
        //  pass by falling through to the engine's default wording.
        expect(homeCommandRefusalLines[Refusal.Downed]).toBe(
            "You are knocked out",
        );
        expect(readHomeRefusalLine({ refusal: Refusal.Downed })).toBe(
            "You are knocked out",
        );
        expect(homeCommandRefusalLines["not-a-piece"]).toBe(
            "Aim at a piece of your home",
        );
        expect(readHomeRefusalLine({ refusal: "not-a-piece" })).toBe(
            "Aim at a piece of your home",
        );
    });

    it("prefers a refusal's own detail over its code fallback", () => {
        expect(
            readHomeRefusalLine({
                refusal: BuildRefusal.Invalid,
                detail: "Take down what it holds first",
            }),
        ).toBe("Take down what it holds first");
    });

    it("formats missing materials with the material name and missing count", () => {
        expect(
            formatMissingMaterialLine({
                material: Material.Wood,
                need: 4,
                have: 0,
                missing: 4,
            }),
        ).toBe("Need 4 Wood");
        expect(
            formatMissingMaterialLine({
                material: Material.Wood,
                need: 4,
                have: 2,
                missing: 2,
            }),
        ).toBe("Need 2 more Wood");
        expect(
            formatMissingMaterialLine({
                material: Material.Iron,
                need: 10,
                have: 3,
                missing: 7,
            }),
        ).toBe("Need 7 more Iron");
    });

    it("formats take-down refunds clearly", () => {
        expect(formatRefundLine({ [Material.Wood]: 3 })).toBe("+3 Wood");
        expect(
            formatRefundLine({ [Material.Wood]: 40, [Material.Iron]: 10 }),
        ).toBe("+40 Wood, +10 Iron");
        expect(
            formatRefundLine({ [Material.Blackwood]: 3, [Material.Wood]: 1 }),
        ).toBe("+1 Wood, +3 Blackwood");
    });

    it("names the missing material and its count when a placement cannot be paid", async ({
        createTestWorld,
    }) => {
        //  Floor costs 16 Wood: carrying 0 says "Need 16 Wood", carrying 4 says "Need 12 more Wood".
        const empty = makeSite(createTestWorld, {
            materials: { [Material.Wood]: 0 },
        });
        const zeroAnswer = await placeAs(
            empty,
            HomePiece.Floor,
            blockCell(0, 0),
        );
        expect(zeroAnswer.answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.NoResource,
            detail: "Need 16 Wood",
        });

        const partial = makeSite(createTestWorld, {
            materials: { [Material.Wood]: 4 },
        });
        const partialAnswer = await placeAs(
            partial,
            HomePiece.Floor,
            blockCell(0, 0),
        );
        expect(partialAnswer.answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.NoResource,
            detail: "Need 12 more Wood",
        });
    });

    it("names every HomeRefusal code in homeRefusalLines", () => {
        for (const refusal of Object.values(HomeRefusal))
            expect(homeRefusalLines[refusal].length).toBeGreaterThan(0);
    });
});
