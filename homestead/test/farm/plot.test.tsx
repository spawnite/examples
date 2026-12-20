// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    holdInput,
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { DebrisKind, DebrisTrait } from "../../src/kits/diorama-village";
import { FarmCrop, farmCrops } from "../../src/farm/crops";
import {
    PatchBoughtEvent,
    PressRefusedEvent,
    PatchSignTrait,
    patchPrices,
    PatchTrait,
    PlotPartTrait,
    PlotTrait,
    StallTrait,
    ItemsSoldEvent,
    PlotHarvestedEvent,
} from "../../src/farm/plot";
import { Village } from "../../src/scenes/Village";
import { FarmPlot } from "../../src/farm/FarmPlot";
import {
    counterSidePosition,
    Farm,
    plotSidePosition,
} from "../../src/scenes/Farm";
import { plotPosition } from "../../src/maps/farmPlaces";
import {
    clear,
    findLoosePieces,
    findAt,
    findMeadow,
    findPatchSign,
    give,
    firstSaleCount,
    harvestCount,
    meadowPosition,
    readCoins,
    readPlotSide,
    expectWaitBegun,
    findNearest,
    growRipe,
    it,
    openFarm,
    openMeadow,
    press,
    pressFromPath,
    readPlot,
    readPosition,
    ripen,
    standAt,
} from "./farmyard";
import { farmerSpeeds } from "../../src/farm/farmer";

it("sows every cell of the plot on one press", async ({ scene }) => {
    const yard = await openFarm(scene);
    expect(readPlot(yard)).toMatchObject({ state: "tilled", planted: 0 });

    await standAt(yard, plotSidePosition);
    press(yard, findNearest(yard, PlotPartTrait));

    expect(readPlot(yard)).toMatchObject({
        state: "seeded",
        planted: harvestCount,
    });
});

it("grows through each stage on its seconds", async ({ scene }) => {
    const yard = await openFarm(scene);
    await standAt(yard, plotSidePosition);
    press(yard, findNearest(yard, PlotPartTrait));

    const { growSeconds } = farmCrops[FarmCrop.Wheat];
    const { world } = yard.farm;
    for (const [state, seconds, next] of [
        ["seeded", growSeconds.seeded, "sprouts"],
        ["sprouts", growSeconds.sprouts, "growing"],
        ["growing", growSeconds.growing, "ripe"],
    ] as const) {
        //  Each stage's wait starts at its entry, then runs on to a second
        //  short of its seconds, and the steps cross its end.
        expectWaitBegun(yard, readPlot(yard).waitStartAtSeconds);
        setTrait(requireAuthority(world), yard.plot, PlotTrait, {
            waitStartAtSeconds: readGameSeconds(world) - seconds + 1,
        });
        stepSeconds(yard.farm, 0.8);
        expect(readPlot(yard)).toMatchObject({ state, planted: harvestCount });
        stepSeconds(yard.farm, 0.3);
        expect(readPlot(yard).state).toBe(next);
    }
    stepSeconds(yard.farm, 1);
    expect(readPlot(yard).state).toBe("ripe");
}, 20_000);

it("cuts a ripe plot to its stubble and puts every sheaf in the character's bag", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await ripen(yard);

    press(yard, findNearest(yard, PlotPartTrait));

    expect(readPlot(yard)).toMatchObject({ state: "stubble", planted: 0 });
    expect(countItem(yard.character, "wheat")).toBe(harvestCount);
}, 20_000);

it("names the presser and what it cut on the harvest's event", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await ripen(yard);

    press(yard, findNearest(yard, PlotPartTrait));

    expect(readHeldEvents(yard.farm.world, PlotHarvestedEvent)).toEqual([
        { item: "wheat", count: harvestCount, by: yard.character },
    ]);
}, 20_000);

it("sells the first harvest at the stall but the mill's first grind", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await ripen(yard);
    press(yard, findNearest(yard, PlotPartTrait));

    await standAt(yard, counterSidePosition);
    const stall = findNearest(yard, StallTrait);
    press(yard, stall);

    expect(countItem(yard.character, "wheat")).toBe(
        harvestCount - firstSaleCount,
    );
    expect(readHeldEvents(yard.farm.world, ItemsSoldEvent)).toContainEqual(
        expect.objectContaining({
            item: "wheat",
            count: firstSaleCount,
            by: yard.character,
        }),
    );
}, 20_000);

it("presses only the plot whose press point was pressed, beside a plot of the same name", async ({
    scene,
}) => {
    const [x, y, z] = plotPosition;
    const yard = await openFarm(scene, () => (
        <>
            <Farm />
            <FarmPlot name="home" position={[x, y, z - 6]} />
        </>
    ));
    const other = findAt(yard.farm, PlotTrait, [x, y, z - 6]);
    const readOther = () => other?.get(PlotTrait)?.state;

    await standAt(yard, plotSidePosition);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(readPlot(yard).state).toBe("seeded");
    expect(readOther()).toBe("tilled");

    const [sideX, sideY, sideZ] = plotSidePosition;
    await standAt(yard, [sideX, sideY, sideZ - 6]);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(readOther()).toBe("seeded");
});

it("clears one loose piece on the meadow with one press", async ({ scene }) => {
    const yard = await openFarm(scene);
    const pieces = findLoosePieces(yard);
    expect(pieces.length).toBeGreaterThan(3);

    await clear(yard, pieces[0]);

    expect(pieces.map((piece) => piece.get(DebrisTrait)?.cleared)).toEqual(
        pieces.map((_, index) => index === 0),
    );
});

it("stops the character at a rock until the rock is cleared", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    //  The loose rock furthest west, in the open meadow.
    const [rock] = findLoosePieces(yard)
        .filter((piece) => piece.get(DebrisTrait)?.kind === DebrisKind.Rock)
        .sort((a, b) => readPosition(a).x - readPosition(b).x);
    const { x, z } = readPosition(rock);
    const walkWest = async () => {
        await standAt(yard, [x + 1.2, 1.5, z]);
        holdInput(yard.farm, characters.inputs.move, { x: -1, y: 0 });
        //  A walk of 2.5 m: past the rock in the open, against it where it
        //  stands, before the walk slides round its side.
        stepSeconds(yard.farm, 2.5 / farmerSpeeds.walk);
        holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
        return readPosition(yard.character).x;
    };

    expect(await walkWest()).toBeGreaterThan(x + 0.5);
    await clear(yard, rock);
    stepSeconds(yard.farm, 0.5);
    expect(await walkWest()).toBeLessThan(x - 0.5);
}, 20_000);

it("opens a locked plot at a press of its sign for its price, its plot fallow for a tilling, and buys nothing short of it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { patch, plot } = findMeadow(yard);
    const sign = findPatchSign(yard, meadowPosition);
    const price = patch.get(PatchTrait)?.price ?? 0;
    expect(price).toBe(patchPrices.meadow);
    expect(plot.get(PlotTrait)?.state).toBe("wild");
    const { x, y, z } = readPosition(sign);

    give(yard, {}, price - 1);
    await standAt(yard, [x + 0.6, y + 0.5, z]);
    press(yard, sign);
    stepSeconds(yard.farm, 0.1);
    expect(patch.get(PatchTrait)?.open).toBe(false);
    expect(readCoins(yard)).toBe(price - 1);
    expect(readHeldEvents(yard.farm.world, PressRefusedEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: price }),
    );

    give(yard, {}, 1);
    press(yard, sign);
    stepSeconds(yard.farm, 0.1);

    expect(patch.get(PatchTrait)?.open).toBe(true);
    expect(plot.get(PlotTrait)?.state).toBe("fallow");
    expect(readCoins(yard)).toBe(0);
    expect(readHeldEvents(yard.farm.world, PatchBoughtEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: price }),
    );
    await act(async () => undefined);
    expect(yard.farm.world.query(PatchSignTrait)).toHaveLength(0);
}, 20_000);

it("takes no press on a wild plot", async ({ scene }) => {
    const yard = await openFarm(scene);
    const { plot } = findMeadow(yard);
    const part = [...yard.farm.world.query(PlotPartTrait)].find(
        (entity) => entity.get(PlotPartTrait)?.plot === plot,
    );
    if (!part) throw new Error("no press point");

    await standAt(yard, readPlotSide(plot));
    press(yard, part);

    expect(plot.get(PlotTrait)).toMatchObject({ state: "wild", planted: 0 });
});

it("runs a new plot through its whole cycle", async ({ scene }) => {
    const yard = await openFarm(scene);
    const plot = await openMeadow(yard);

    await pressFromPath(yard, plot);
    expect(plot.get(PlotTrait)).toMatchObject({
        state: "seeded",
        planted: harvestCount,
    });
    growRipe(yard, plot);
    await pressFromPath(yard, plot);

    expect(plot.get(PlotTrait)).toMatchObject({ state: "stubble", planted: 0 });
    expect(countItem(yard.character, "wheat")).toBe(harvestCount);
}, 30_000);

it("grows two plots side by side, and the count gathers both", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const meadow = await openMeadow(yard);

    await pressFromPath(yard, yard.plot);
    await pressFromPath(yard, meadow);
    expect([readPlot(yard).state, meadow.get(PlotTrait)?.state]).toEqual([
        "seeded",
        "seeded",
    ]);

    //  The home plot's growth leaves the meadow's on its own seconds.
    growRipe(yard, yard.plot);
    expect(meadow.get(PlotTrait)?.state).toBe("sprouts");
    growRipe(yard, meadow);

    await pressFromPath(yard, yard.plot);
    await pressFromPath(yard, meadow);
    expect(countItem(yard.character, "wheat")).toBe(harvestCount * 2);
}, 30_000);

it("lays no debris on a locked plot on either map, and leaves the farm's loose pieces outside them", async ({
    scene,
}) => {
    /** The debris standing inside any locked plot's fence on `world`. */
    const readDebrisOnPatches = ({ world }: HeadlessGame) =>
        world.query(DebrisTrait).filter((piece) =>
            world.query(PatchTrait).some((patch) => {
                const middle = readPosition(patch);
                const size = patch.get(PatchTrait);
                const at = readPosition(piece);
                return (
                    !!size &&
                    Math.abs(at.x - middle.x) <= size.width / 2 &&
                    Math.abs(at.z - middle.z) <= size.depth / 2
                );
            }),
        );
    const farm = await scene(Farm);
    stepSeconds(farm, 0.1);
    expect(farm.world.query(PatchTrait).length).toBeGreaterThan(0);
    expect(farm.world.query(DebrisTrait).length).toBeGreaterThan(3);
    expect(readDebrisOnPatches(farm)).toEqual([]);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await farm.unmount();

    const village = await scene(Village);
    stepSeconds(village, 0.1);
    expect(village.world.query(PatchTrait).length).toBe(3);
    expect(readDebrisOnPatches(village)).toEqual([]);
}, 60_000);
