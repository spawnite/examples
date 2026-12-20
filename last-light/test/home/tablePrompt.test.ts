// @vitest-environment node
import { expect, it } from "vitest";
import { TableRefusal, TableTier } from "../../src/home/table";
import { readReadyLine, readTablePromptLine } from "../../src/home/TablePrompt";

//  A crafting table's prompt: what stands ready on it, else what it waits
//  for, else the first hour's step made there, such as "Make charcoal
//  rounds", else its tier.

it.for([
    {
        name: "a table with no roof names the move under one, whatever the card leads with",
        refusal: TableRefusal.NoCover,
        hint: "Make charcoal rounds",
        line: "Place your crafting table under your home's roof",
    },
    {
        name: "what stands ready leads, even on a table with no roof",
        refusal: TableRefusal.NoCover,
        hint: "Make charcoal rounds",
        ready: "Bandage ×2 ready",
        line: "Bandage ×2 ready",
    },
    {
        name: "a ready table names the card's step made there",
        refusal: null,
        hint: "Make charcoal rounds",
        line: "Make charcoal rounds",
    },
    {
        name: "a ready table names its tier with no step made there",
        refusal: null,
        hint: null,
        line: "Crafting table · Tier I",
    },
] as const)("$name", (row) => {
    const ready = "ready" in row ? row.ready : null;
    expect(
        readTablePromptLine(row.refusal, TableTier.One, {
            hint: row.hint,
            ready,
        }),
    ).toBe(row.line);
});

it("names what stands ready on a table: one item, a stack, or the first and how many more", () => {
    expect(readReadyLine([])).toBeNull();
    expect(readReadyLine([{ item: "bandage", count: 1 }])).toBe(
        "Bandage ready",
    );
    expect(readReadyLine([{ item: "bandage", count: 2 }])).toBe(
        "Bandage ×2 ready",
    );
    expect(
        readReadyLine([
            { item: "bandage", count: 1 },
            { item: "pick", count: 1 },
        ]),
    ).toBe("Bandage and 1 more ready");
});
