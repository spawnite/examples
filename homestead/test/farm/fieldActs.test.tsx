// @vitest-environment node
import { expect } from "vitest";
import {
    holdInput,
    OneShotClipTrait,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { FieldAct, measureFieldAct } from "../../src/kits/diorama-village";
import { PlotPartTrait, PlotTrait, WateredTrait } from "../../src/farm/plot";
import { plotSidePosition } from "../../src/scenes/Farm";
import {
    findMeadow,
    findNearest,
    it,
    meadowPosition,
    openFarm,
    openPatchAt,
    press,
    pressFromPath,
    readPlot,
    readPosition,
    ripen,
    sow,
    standAt,
    type Farmyard,
    harvestCount,
} from "./farmyard";

/** The one-shot clip the character's body last played. */
const readAct = ({ character }: Farmyard) =>
    character.get(OneShotClipTrait)?.name;

/** How many one-shots the character's body has been asked for. */
const readPlays = ({ character }: Farmyard) =>
    character.get(OneShotClipTrait)?.plays ?? 0;

/** The state of `plot`'s cycle. */
const readPlotState = (plot: Entity) => plot.get(PlotTrait)?.state;

/** Steps past `act`, so the next press is taken. */
const waitOut = (yard: Farmyard, act: FieldAct) =>
    stepSeconds(yard.farm, measureFieldAct(act).seconds + 0.05);

it("stoops to sow, and the plot takes its seed", async ({ scene }) => {
    const yard = await openFarm(scene);

    await sow(yard);

    expect(readAct(yard)).toBe(FieldAct.Stoop);
    expect(readPlot(yard)).toMatchObject({
        state: "seeded",
        planted: harvestCount,
    });
});

it("tills fallow ground with a hoe's stroke, and stubble after a harvest", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await openPatchAt(yard, meadowPosition);
    const { plot } = findMeadow(yard);
    expect(readPlotState(plot)).toBe("fallow");

    await pressFromPath(yard, plot);

    expect(readAct(yard)).toBe(FieldAct.Till);
    expect(readPlotState(plot)).toBe("tilled");

    waitOut(yard, FieldAct.Till);
    await ripen(yard);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(readPlot(yard).state).toBe("stubble");
    waitOut(yard, FieldAct.Stoop);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(readAct(yard)).toBe(FieldAct.Till);
    expect(readPlot(yard).state).toBe("tilled");
}, 30_000);

it("pours on a growing stage once, and the soil keeps the watering", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await sow(yard);
    waitOut(yard, FieldAct.Stoop);

    press(yard, findNearest(yard, PlotPartTrait));

    expect(readAct(yard)).toBe(FieldAct.Pour);
    const watered = yard.plot.get(WateredTrait);
    expect(watered?.state).toBe("seeded");
    const atSeconds = watered?.atSeconds;
    waitOut(yard, FieldAct.Pour);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(yard.plot.get(WateredTrait)?.atSeconds).toBe(atSeconds);
}, 20_000);

it("stoops to harvest, and the plot keeps its stubble", async ({ scene }) => {
    const yard = await openFarm(scene);
    await ripen(yard);
    //  The sowing left a stoop on the body: the harvest must ask for one
    //  more.
    const plays = readPlays(yard);

    press(yard, findNearest(yard, PlotPartTrait));

    expect(readPlays(yard)).toBe(plays + 1);
    expect(readAct(yard)).toBe(FieldAct.Stoop);
    expect(readPlot(yard)).toMatchObject({ state: "stubble", planted: 0 });
}, 20_000);

it("stands the farmer through a pour with a move held, and walks on once it ends", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await sow(yard);
    waitOut(yard, FieldAct.Stoop);
    press(yard, findNearest(yard, PlotPartTrait));
    expect(readAct(yard)).toBe(FieldAct.Pour);
    const { x, z } = readPosition(yard.character).clone();

    holdInput(yard.farm, characters.inputs.move, { x: 1, y: 0 });
    stepSeconds(yard.farm, measureFieldAct(FieldAct.Pour).seconds - 0.05);
    expect(readPosition(yard.character).x).toBeCloseTo(x, 3);
    expect(readPosition(yard.character).z).toBeCloseTo(z, 3);
    expect(readAct(yard)).toBe(FieldAct.Pour);

    stepSeconds(yard.farm, 0.3);
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    expect(readPosition(yard.character).x).toBeGreaterThan(x + 0.1);
}, 20_000);

it("drops a press while the last act plays", async ({ scene }) => {
    const yard = await openFarm(scene);
    await standAt(yard, plotSidePosition);
    await sow(yard);

    stepSeconds(yard.farm, 0.1);
    press(yard, findNearest(yard, PlotPartTrait));

    expect(yard.plot.get(WateredTrait)).toBeUndefined();
});
