// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds, type Entity } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    DebrisClearedEvent,
    DebrisKind,
    DebrisTrait,
} from "../../src/kits/diorama-village";
import { FarmCrop, farmCrops } from "../../src/farm/crops";
import {
    PatchTrait,
    PlotMachine,
    PlotTrait,
    StallTrait,
    ItemsSoldEvent,
} from "../../src/farm/plot";
import { itemPrices } from "../../src/farm/items";
import { counterSidePosition } from "../../src/scenes/Farm";
import {
    clear,
    findLoosePieces,
    findMeadow,
    findNearest,
    it,
    openFarm,
    openMeadow,
    openSavedFarm,
    press,
    pressFromPath,
    readCoins,
    readRecord,
    ripen,
    sow,
    standAt,
    type Farmyard,
    firstSaleCount,
    harvestCount,
} from "./farmyard";

/** The first piece of `kind` the farm lays. */
function findPiece({ farm }: Farmyard, kind: DebrisKind): Entity {
    const piece = [...farm.world.query(DebrisTrait)].find(
        (entity) => entity.get(DebrisTrait)?.kind === kind,
    );
    if (!piece) throw new Error(`no ${kind} on the farm`);
    return piece;
}

const wheatPrice = itemPrices.wheat ?? 0;

it("cracks a rock into one or two stones in the character's bag", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await clear(yard, findPiece(yard, DebrisKind.Rock));

    const stones = countItem(yard.character, "stone");
    expect([1, 2]).toContain(stones);
    expect(readHeldEvents(yard.farm.world, DebrisClearedEvent)).toContainEqual(
        expect.objectContaining({ item: "stone", count: stones }),
    );
});

it("pops a stump into one or two logs of wood in the character's bag", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await clear(yard, findPiece(yard, DebrisKind.Stump));

    expect([1, 2]).toContain(countItem(yard.character, "wood"));
});

it("pays the crop's price for each sheaf sold into the player's wallet", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await ripen(yard);
    await pressFromPath(yard, yard.plot);
    expect(readCoins(yard)).toBe(0);

    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    expect(readCoins(yard)).toBe(firstSaleCount * wheatPrice);
    expect(readHeldEvents(yard.farm.world, ItemsSoldEvent)).toContainEqual({
        item: "wheat",
        count: firstSaleCount,
        coins: firstSaleCount * wheatPrice,
        by: yard.character,
    });
}, 20_000);

it("brings back the coins, the materials, a cleared patch and a plot mid-growth after a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await clear(first, findPiece(first, DebrisKind.Rock));
    await clear(first, findPiece(first, DebrisKind.Stump));
    await ripen(first);
    await pressFromPath(first, first.plot);
    await standAt(first, counterSidePosition);
    press(first, findNearest(first, StallTrait));
    const meadow = await openMeadow(first);
    await pressFromPath(first, meadow);
    stepSeconds(first.farm, farmCrops[FarmCrop.Wheat].growSeconds.seeded + 1);
    //  The home plot's stubble is tilled, then sown.
    await sow(first);
    await sow(first);
    const kept = {
        coins: readCoins(first),
        stone: countItem(first.character, "stone"),
        wood: countItem(first.character, "wood"),
        meadow: PlotMachine.read(meadow),
    };
    expect(kept.coins).toBe(firstSaleCount * wheatPrice);
    expect(kept.meadow.value).toBe("sprouts");

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(readCoins(next)).toBe(kept.coins);
    expect(countItem(next.character, "stone")).toBe(kept.stone);
    expect(countItem(next.character, "wood")).toBe(kept.wood);
    const nextMeadow = findMeadow(next);
    expect(nextMeadow.patch.get(PatchTrait)?.open).toBe(true);
    expect(
        findLoosePieces(next)
            .filter(
                (piece) => piece.get(DebrisTrait)?.kind === DebrisKind.Stump,
            )
            .some((piece) => piece.get(DebrisTrait)?.cleared),
    ).toBe(true);
    expect(nextMeadow.plot.get(PlotTrait)).toMatchObject({
        state: "sprouts",
        planted: harvestCount,
    });
    //  The next farm's own first steps, under a second, wait on top.
    const waited = PlotMachine.read(nextMeadow.plot).waitedSeconds ?? -1;
    const keptWaited = kept.meadow.waitedSeconds ?? -1;
    expect(waited).toBeGreaterThanOrEqual(keptWaited);
    expect(waited).toBeLessThan(keptWaited + 1);
    expect(next.plot.get(PlotTrait)?.state).toBe("seeded");
}, 60_000);
