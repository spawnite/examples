// @vitest-environment node
import { readFile } from "node:fs/promises";
import { loadMap } from "@spawnite/engine";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepWorld,
} from "@spawnite/engine/core";
import { expect, it } from "vitest";
import { MarketTrait, type Market } from "../../src/market/market";
import { game, IslandScene } from "../../src/scenes/IslandScene";
import { checkpoint, openBareIsland, type Saved } from "../island";

async function open(saved: Saved) {
    const island = await openBareIsland(saved, 1_800_000_000, game, undefined, {
        scene: IslandScene,
    });
    stepWorld(island.world);
    return island;
}
async function restore(fields: Partial<Market>) {
    await loadMap("island");
    const island = await open(null);
    const { world } = island;
    setTrait(
        requireAuthority(world),
        world.query(MarketTrait)[0],
        MarketTrait,
        {
            started: true,
            slots: 5,
            coins: 40,
            built: 15,
            orangeTrees: 2,
            ...fields,
        },
    );
    const next = await open(checkpoint(island));
    return readTrait(next.world.query(MarketTrait)[0], MarketTrait);
}
it("keeps both optional deposits above 255 and every stored orange on restart", async () => {
    const fields = {
        orchardPaid: 323,
        runnerPaid: 472,
        firstOrange: 4,
        secondOrange: 1,
        firstTray: 2,
        secondOrangeTray: 3,
        shelfOranges: 3,
        orangeSales: 2,
        sales: 4,
    };
    expect(await restore(fields)).toMatchObject({
        ...fields,
        coins: 40,
        orangeTrees: 2,
    });
});
it.each([
    { built: 13, orangeTrees: 0, firstOrange: 1 },
    { built: 13, orangeTrees: 0, shelfOranges: 1 },
    { built: 14, runnerPaid: 2 },
    { built: 14, firstTray: 1 },
    { built: 14, secondRunner: true },
    { orangeTrees: 1, secondOrange: 1 },
    { thirdOrangeTray: 1 },
    { firstOrange: 11 },
    { firstOrangeTray: 11 },
    { shelfOranges: 11 },
    { orangeTrees: 3, orchardPaid: 2 },
    { orchardPaid: 480 },
    { runnerPaid: 480 },
    { secondRunner: true, runnerPaid: 1 },
    { orangeTrees: 4 },
])("rejects an impossible orchard record %j", async (fields) => {
    expect(await restore(fields)).toMatchObject({
        started: false,
        coins: 0,
        built: 0,
    });
});

it.each([
    { name: "shore", built: 8, paid: 71 },
    { name: "orchard", built: 11, paid: 103 },
])(
    "restores the earlier market at site $built with its deposit intact",
    async ({ name, built, paid }) => {
        await loadMap("island");
        const path = `${import.meta.dirname}/../fixtures/market-before-${name}.json`;
        const first = await open(JSON.parse(await readFile(path, "utf8")));
        const next = await open(checkpoint(first));
        for (const { world } of [first, next]) {
            expect(
                readTrait(world.query(MarketTrait)[0], MarketTrait),
            ).toMatchObject({
                built,
                paid,
                coins: 38,
                tillCoins: 18,
                slots: 5,
                firstFruit: 3,
                secondFruit: 2,
                sales: 51,
                juiceSales: 23,
                pressPaid: 28,
                orangeTrees: 0,
                orchardPaid: 0,
                runnerPaid: 0,
            });
        }
    },
);
