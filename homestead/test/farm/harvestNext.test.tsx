// @vitest-environment node
import { act } from "react";
import { afterEach, expect } from "vitest";
import {
    OneShotClipTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    stepUntil,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { pressInteract } from "@spawnite/engine/testing";
import {
    FieldAct,
    measureFieldAct,
    playAct,
    usePickups,
} from "../../src/kits/diorama-village";
import { PlotPartTrait, PlotTrait } from "../../src/farm/plot";
import { launchHarvest } from "../../src/farm/FarmPlot";
import { FarmItem } from "../../src/farm/items";
import {
    findMeadow,
    findNearest,
    harvestCount,
    it,
    meadowPosition,
    openFarm,
    press,
    readPlotSide,
    readPosition,
    standAt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { untilCommitted, runInAct } from "../runInAct";
import { setTrait } from "../writes";

//  While one plot's harvest still flies into the farmer, a press on the
//  next ripe plot cuts it, one made during the first cut's stoop as that
//  stoop ends.

const stepLength = 1 / 60;

//  A card still in the air keeps its plot's prompt away, in the next
//  test's farm too.
afterEach(() => usePickups.setState({ flights: [], run: null }));

function writeRipe({ farm }: Pick<Farmyard, "farm">, plot: Entity) {
    setTrait(requireAuthority(farm.world), plot, PlotTrait, {
        state: "ripe",
        planted: harvestCount,
        waitStartAtSeconds: null,
    });
}

/** Two ripe plots, the first cut from its path with its cards in the
 *  air as its view throws them, since a headless page runs no cut wave. */
async function cutFirst(yard: Farmyard, next: Entity) {
    writeRipe(yard, yard.plot);
    writeRipe(yard, next);
    runInAct(() => usePickups.setState({ flights: [], run: null }));
    await standAt(yard, readPlotSide(yard.plot));
    press(yard, findNearest(yard, PlotPartTrait));
    expect(yard.plot.get(PlotTrait)?.state).toBe("stubble");
    const { x, y, z } = readPosition(yard.plot);
    launchHarvest(
        FarmItem.Wheat,
        pressDelaysSeconds.map((delaySeconds) => ({
            at: [x, y, z],
            delaySeconds,
        })),
        yard.character,
    );
    await untilCommitted(yard.farm);
    await act(async () => undefined);
}

/** Stands the character on `next`'s path, its act unbroken, and presses
 *  the nearest of its press points. */
async function pressNext(yard: Farmyard, next: Entity, clicked: boolean) {
    const [x, y, z] = readPlotSide(next);
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    stepSeconds(yard.farm, 0.05);
    await untilCommitted(yard.farm);
    await act(async () => undefined);
    pressInteract(
        yard.farm.world,
        yard.character,
        findNearest(yard, PlotPartTrait),
        { clicked },
    );
}

/** Game seconds left of the character's stoop, or none once it ended. */
function readStoopLeft({ farm, character }: Farmyard) {
    const atSeconds = character.get(OneShotClipTrait)?.atSeconds ?? 0;
    const endsAt = atSeconds + measureFieldAct(FieldAct.Stoop).seconds;
    return Math.max(0, endsAt - readGameSeconds(farm.world));
}

//  Every 50 ms through the stoop and past it: a headless page's cards
//  never land, so later moments read the same.
const pressDelaysSeconds = Array.from(
    { length: 17 },
    (_, index) => index * 0.05,
);

it("cuts the next ripe plot at every moment of the last one's collection, by key and by click", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await writePatchOpen(yard, meadowPosition);
    const next = findMeadow(yard).plot;
    const missedHarvests: string[] = [];
    for (const clicked of [false, true])
        for (const delaySeconds of pressDelaysSeconds) {
            await cutFirst(yard, next);
            stepSeconds(yard.farm, delaySeconds);
            await pressNext(yard, next, clicked);
            //  Cut on the press's step, or the step the first stoop ends.
            const deadline = readStoopLeft(yard) + 3 * stepLength;
            try {
                stepUntil(
                    yard.farm,
                    () => next.get(PlotTrait)?.state === "stubble",
                    { maxSeconds: deadline },
                );
            } catch {
                missedHarvests.push(
                    `${clicked ? "click" : "key"} at ${delaySeconds.toFixed(2)} s`,
                );
            }
        }
    expect(missedHarvests).toEqual([]);
}, 180_000);

it("drops a harvest kept through the stoop once the plot is cut or another act takes over", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await writePatchOpen(yard, meadowPosition);
    const next = findMeadow(yard).plot;
    const { world } = yard.farm;

    //  A second press as the kept one cuts keeps nothing for the stubble.
    await cutFirst(yard, next);
    await pressNext(yard, next, false);
    stepUntil(yard.farm, () => next.get(PlotTrait)?.state === "stubble", {
        maxSeconds: 1,
    });
    pressInteract(world, yard.character, findNearest(yard, PlotPartTrait));
    stepSeconds(yard.farm, 1.5);
    expect(next.get(PlotTrait)?.state).toBe("stubble");

    //  An act that cuts the stoop short, as a dash does, drops it.
    await cutFirst(yard, next);
    await pressNext(yard, next, false);
    stepSeconds(yard.farm, 0.05);
    playAct(requireAuthority(world), yard.character, FieldAct.Cheer);
    stepSeconds(yard.farm, 1.5);
    expect(next.get(PlotTrait)?.state).toBe("ripe");
}, 60_000);
