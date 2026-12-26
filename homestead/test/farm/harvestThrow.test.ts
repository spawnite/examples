// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    defaultMostInAir,
    Pickups,
    usePickups,
} from "../../src/kits/diorama-village";
import { groupHarvestCuts, launchHarvest } from "../../src/farm/FarmPlot";
import { FarmItem } from "../../src/farm/items";

//  The farmer, a stand-in: the mocked readTrait reads nothing from it.
const farmer = vi.hoisted(() => ({}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => farmer,
    readTrait: () => undefined,
    usePixelTexture: () => ({ map: null }),
}));
vi.mock("../../src/kits/diorama-village/oneShots", () => ({
    useOneShots: () => [() => undefined, null],
}));

/** A plot's cut wave as the kit calls it: east column first, a column's
 *  rows 0.04 s apart, its columns 0.13 s apart, west column called first. */
function cutWave(columns: number, rows: number) {
    const cuts = [];
    for (let column = 0; column < columns; column += 1)
        for (let row = 0; row < rows; row += 1)
            cuts.push({
                at: [column, 1, row] as [number, number, number],
                delaySeconds: (columns - 1 - column) * 0.13 + row * 0.04,
            });
    return cuts;
}

describe("a harvest's cards", () => {
    it("carries a 6 by 4 plot's 24 cells on 8 cards, each leaving after the one before", () => {
        const cards = groupHarvestCuts(cutWave(6, 4));
        expect(cards).toHaveLength(8);
        expect(cards.reduce((sum, { amount }) => sum + amount, 0)).toBe(24);
        for (let index = 1; index < cards.length; index += 1)
            expect(
                cards[index].delaySeconds - cards[index - 1].delaySeconds,
            ).toBeGreaterThanOrEqual(0.12 - 1e-9);
    });

    it("throws no card before the last cell it carries is cut", () => {
        const cuts = cutWave(3, 3);
        const cards = groupHarvestCuts(cuts);
        const cutSeconds = cuts
            .map(({ delaySeconds }) => delaySeconds)
            .sort((one, other) => one - other);
        cards.forEach((card, index) =>
            expect(card.delaySeconds).toBeGreaterThanOrEqual(
                cutSeconds[Math.min(index * 3 + 2, cutSeconds.length - 1)],
            ),
        );
    });

    it("gives the cells left over a card of their own, so every cell lands", () => {
        const cards = groupHarvestCuts(cutWave(4, 2));
        expect(cards.map(({ amount }) => amount)).toEqual([3, 3, 2]);
    });
});

describe("a harvest's stream", () => {
    afterEach(() =>
        act(async () => usePickups.setState({ flights: [], run: null })),
    );

    it("lands a 6 by 4 plot's 24 cells with no more than the most in the air at once", async () => {
        const view = await create(createElement(Pickups));
        await act(async () =>
            launchHarvest(FarmItem.Wheat, cutWave(6, 4), null),
        );
        let mostSeen = 0;
        //  Six seconds, well past the last card's landing.
        for (let frame = 0; frame < 120; frame += 1) {
            await act(() => view.advanceFrames(1, 0.05));
            const inAir = view.scene
                .findAllByType("Mesh")
                .filter(({ instance }) => instance.visible).length;
            mostSeen = Math.max(mostSeen, inAir);
        }

        expect(mostSeen).toBe(defaultMostInAir);
        expect(usePickups.getState().flights).toEqual([]);
        expect(usePickups.getState().run?.landed).toBe(24);
        await view.unmount();
    });
});
