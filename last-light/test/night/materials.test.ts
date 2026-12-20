import { expect, it } from "vitest";
import { Material } from "../../src/gathering/kinds";
import { readStillOwed, rewardsSave } from "../../src/night/materials";

it("moves a version-7 player's rewards to the version now with the stone it was owed gone and every other amount kept", () => {
    const toEight = rewardsSave.migrations?.[8];
    const toNine = rewardsSave.migrations?.[9];
    const toTen = rewardsSave.migrations?.[10];
    const toEleven = rewardsSave.migrations?.[11];
    const toTwelve = rewardsSave.migrations?.[12];
    if (!toEight || !toNine || !toTen || !toEleven || !toTwelve)
        throw new Error("No steps to version 12.");
    const before = {
        droppedLevels: [2],
        owed: { stone: 8, [Material.Wood]: 3 },
        thanks: [],
        pineFullAtSeconds: -1,
        isRehearsed: true,
    };
    const after = rewardsSave.schema?.parse(
        toTwelve(toEleven(toTen(toNine(toEight(before))))),
    );
    expect(after).toEqual({
        droppedLevels: [2],
        owed: { [Material.Wood]: 3 },
        owedItems: {},
    });
});

it("moves a version-10 player's rewards to version 11 with the resin it was owed as embers beside any owed", () => {
    const toEleven = rewardsSave.migrations?.[11];
    if (!toEleven) throw new Error("No step to version 11.");
    const before = {
        droppedLevels: [2, 3],
        owed: { resin: 8, ember: 2, [Material.Wood]: 3 },
        thanks: [],
        owedItems: { tonic: 1 },
    };
    expect(toEleven(before)).toEqual({
        ...before,
        owed: { ember: 7, [Material.Wood]: 3 },
    });
});

it("cuts a list of stacks to what is still owed of each", () => {
    const stacks = [
        { item: "bandage", count: 2 },
        { item: Material.Wood, count: 8 },
        { item: "tonic", count: 1 },
    ];
    expect(
        readStillOwed(stacks, { bandage: 1 }, { [Material.Wood]: 12 }),
    ).toEqual([
        { item: "bandage", count: 1 },
        { item: Material.Wood, count: 8 },
    ]);
    expect(readStillOwed(stacks, {}, {})).toEqual([]);
});
