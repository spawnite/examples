// @vitest-environment node
import { expect, it } from "vitest";
import { TableRefusal, TableTier } from "../../src/home/table";
import { readCraftPlace } from "../../src/lantern/CraftingPane";

//  The crafting pane's place, beside the open table's name or the tab
//  strip: a table in reach by its tier or by what it waits for, in a few
//  words, else the field.

it.for([
    {
        name: "a ready table names its tier",
        snapshot: { table: { tier: TableTier.Two, refusal: null } },
        place: {
            place: "Tier II",
            isLive: true,
            icon: "hammer",
        },
    },
    {
        name: "an uncovered table asks for a roof",
        snapshot: {
            table: { tier: TableTier.One, refusal: TableRefusal.NoCover },
        },
        place: {
            place: "Needs a roof",
            isLive: false,
            icon: null,
        },
    },
    {
        name: "a table during its home's night is shut for the night",
        snapshot: {
            table: { tier: TableTier.One, refusal: TableRefusal.Night },
        },
        place: {
            place: "Shut for the night",
            isLive: false,
            icon: null,
        },
    },
    {
        name: "a table after the night, it or its roof still away, is not back",
        snapshot: {
            table: { tier: TableTier.One, refusal: TableRefusal.NotBack },
        },
        place: {
            place: "Not back yet",
            isLive: false,
            icon: null,
        },
    },
    {
        name: "the field, with no table in reach",
        snapshot: { table: null },
        place: { place: "In the field", isLive: false, icon: null },
    },
] as const)("$name", ({ snapshot, place }) => {
    expect(readCraftPlace(snapshot)).toEqual(place);
});
