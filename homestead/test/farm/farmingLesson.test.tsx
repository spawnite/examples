// @vitest-environment node
import { act } from "react";
import { create } from "@react-three/test-renderer";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    InteractTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    type Position,
    stepUntil,
} from "@spawnite/engine/core";
import { clearArea, FarmArea } from "../../src/farm/areas";
import { dogLines, readDogLine } from "../../src/farm/dogLines";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import { HoeStandTrait, HoeState, HoeTrait } from "../../src/farm/hoe";
import { FarmItem } from "../../src/farm/items";
import {
    isFarmHeld,
    PatchSignTrait,
    PlotMachine,
    PlotPartTrait,
    PlotTrait,
    StallTrait,
} from "../../src/farm/plot";
import { type SavedLand } from "../../src/farm/save";
import {
    areaOrderLandVersion,
    bakeryLandVersion,
} from "../../src/farm/saves/migrations";
import { FarmLessonReward } from "../../src/farm/FirstGuide";
import { postRewardColour } from "../../src/farm/PostGoal";
import { hoePosition } from "../../src/farm/HoeByPlot";
import { WorkshopMachine } from "../../src/kits/diorama-village";
import { bakery, mill } from "../../src/farm/workshops";
import {
    bakerySidePosition,
    counterSidePosition,
    Farm,
    millSidePosition,
} from "../../src/scenes/Farm";
import {
    findLandOwner,
    findNearest,
    findWorkshop,
    give,
    it,
    openSavedFarm,
    passFirstSale,
    press,
    pressFromPath,
    readCoins,
    readRecord,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { untilCommitted } from "../runInAct";
import { setTrait } from "../writes";

//  Each particle burst a view spawns, by its options, so a test reads the
//  lesson's rewards without a GPU.
const spawned = vi.hoisted(() => vi.fn<(options: unknown) => void>());

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useParticles: () => ({
            spawn: (_effect: unknown, options: unknown) => spawned(options),
            follow: () => ({ stop: () => undefined }),
        }),
    };
});

/** Mounts the lesson's rewards on `yard`'s world, as the page's views. */
async function hearRewards({ farm }: Pick<Farmyard, "farm">) {
    await untilCommitted(farm);
    const view = await create(
        <WorldProvider world={farm.world}>
            <FarmLessonReward />
        </WorldProvider>,
    );
    onTestFinished(() => view.unmount());
    spawned.mockClear();
}

/** The rewards' straw bursts spawned since `hearRewards`. */
async function readRewards() {
    await act(async () => undefined);
    return spawned.mock.calls.filter(
        ([options]) =>
            (options as { color?: string } | undefined)?.color ===
            postRewardColour,
    ).length;
}

//  Once the farm's four areas are clear, the dog leads a new player to
//  the hoe by the home plot, and then through one turn of the farm:
//  dig, plant, water, wait, harvest and sell.

/** The dog's words now, or null for none. */
const readBark = ({ farm }: Pick<Farmyard, "farm">) => {
    const line = readDogLine(farm.world);
    return line && dogLines[line];
};

/** A new farm with every area clear but the meadow, as a new player
 *  meets it before the last fight. */
async function openNewFarm(scene: Parameters<typeof openSavedFarm>[0]) {
    const yard = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Meadow,
    });
    return yard;
}

/** Clears the meadow, the last area, and lets the guide move on. */
async function clearLastArea({ farm }: Pick<Farmyard, "farm">) {
    clearArea(requireAuthority(farm.world), farm.world, FarmArea.Meadow);
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
}

/** Within reach of the hoe, on its east. */
const besideHoe: Position = [hoePosition[0] + 1, 1.5, hoePosition[2]];

/** The hoe standing by the home plot. */
const findHoe = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world.queryFirst(HoeStandTrait) ?? expect.unreachable("no hoe");

/** Presses the hoe from beside it and plays its pull out. */
async function takeHoe(yard: Farmyard) {
    await standAt(yard, besideHoe);
    press(yard, findHoe(yard));
    stepSeconds(yard.farm, 4);
    await act(async () => undefined);
}

const readHoe = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world.get(HoeTrait)?.state;

const readPlotState = ({ plot }: Pick<Farmyard, "plot">) =>
    PlotMachine.read(plot).value;

it("walks a new farm from the last area cleared to the first sale, the dog naming each step", async ({
    scene,
}) => {
    const yard = await openNewFarm(scene);
    const { world } = yard.farm;
    expect(readPlotState(yard)).toBe("fallow");
    expect(isFarmHeld(world)).toBe(true);
    await standAt(yard, besideHoe);
    press(yard, findHoe(yard));
    stepSeconds(yard.farm, 3);
    expect(readHoe(yard)).toBe(HoeState.Standing);

    await clearLastArea(yard);
    await hearRewards(yard);
    expect(readGuideStep(world)).toBe(GuideStep.TakeHoe);
    expect(isFarmHeld(world)).toBe(true);
    await standAt(yard, besideHoe);
    expect(readBark(yard)).toBe("Grab the hoe!");

    await takeHoe(yard);
    expect(readHoe(yard)).toBe(HoeState.Taken);
    expect(isFarmHeld(world)).toBe(false);
    expect(readGuideStep(world)).toBe(GuideStep.Till);
    expect(readBark(yard)).toBe("Dig here!");

    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 1.5);
    expect(readPlotState(yard)).toBe("tilled");
    expect(readGuideStep(world)).toBe(GuideStep.Sow);
    expect(readBark(yard)).toBe("Plant wheat!");

    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 1.5);
    expect(readGuideStep(world)).toBe(GuideStep.Water);
    expect(readBark(yard)).toBe("Water grows it faster!");

    const before = readPlotState(yard);
    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 0.1);
    //  The lesson's watering ends the stage it lands in, so the crop
    //  jumps on at the press.
    expect(readPlotState(yard)).not.toBe(before);
    expect(readGuideStep(world)).toBe(GuideStep.Grow);
    expect(readBark(yard)).toBe("Let it grow!");

    const wateredAt = readGameSeconds(world);
    stepUntil(yard.farm, () => readPlotState(yard) === "ripe", {
        maxSeconds: 20,
    });
    //  The first wheat ripens before anyone wonders what to do.
    expect(readGameSeconds(world) - wateredAt).toBeLessThan(10);
    stepSeconds(yard.farm, 0.1);
    expect(readGuideStep(world)).toBe(GuideStep.Harvest);
    expect(readBark(yard)).toBe("It's ready!");

    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 3);
    expect(readGuideStep(world)).toBe(GuideStep.Sell);
    expect(readBark(yard)).toBe("Sell it here!");

    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, 4);
    expect(readCoins(yard)).toBeGreaterThan(0);
    expect(readGuideStep(world)).toBe(GuideStep.Gather);
    //  One reward at each step the player's own press ended: the dig,
    //  the sowing, the watering, the harvest and the sale.
    expect(await readRewards()).toBe(5);
}, 180_000);

/** Which of the farm's presses show a plate: the hoe's, any plot's, a
 *  patch sign's and the stall's. */
const readPlates = (yard: Farmyard) => ({
    hoe: yard.farm.world.queryFirst(HoeStandTrait)?.has(InteractTrait) ?? false,
    plot: [...yard.farm.world.query(PlotPartTrait)].some((part) =>
        part.has(InteractTrait),
    ),
    sign: [...yard.farm.world.query(PatchSignTrait)].some((sign) =>
        sign.has(InteractTrait),
    ),
    stall: findNearest(yard, StallTrait).has(InteractTrait),
});

it("shows a press plate only where a press works: the hoe's once the farm is clear, the plots' and the stall's once it is taken", async ({
    scene,
}) => {
    const yard = await openNewFarm(scene);
    give(yard, { [FarmItem.Wheat]: 3 });
    await standAt(yard, besideHoe);
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    expect(readPlates(yard)).toEqual({
        hoe: false,
        plot: false,
        sign: false,
        stall: false,
    });

    await clearLastArea(yard);
    expect(readPlates(yard)).toEqual({
        hoe: true,
        plot: false,
        sign: false,
        stall: false,
    });

    await takeHoe(yard);
    expect(readPlates(yard)).toEqual({
        hoe: false,
        plot: true,
        sign: true,
        stall: true,
    });
}, 180_000);

it("never sends back a player who lets the crop ripen unwatered", async ({
    scene,
}) => {
    const yard = await openNewFarm(scene);
    const { world } = yard.farm;
    await clearLastArea(yard);
    await takeHoe(yard);
    await hearRewards(yard);
    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 1.5);
    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 1.5);
    expect(readGuideStep(world)).toBe(GuideStep.Water);

    stepUntil(yard.farm, () => readPlotState(yard) === "ripe", {
        maxSeconds: 20,
    });
    stepSeconds(yard.farm, 0.1);
    expect(readGuideStep(world)).toBe(GuideStep.Harvest);
    expect(await readRewards()).toBe(2);
}, 180_000);

it("passes the lesson for a player who sold before taking its steps", async ({
    scene,
}) => {
    const yard = await openNewFarm(scene);
    const { world } = yard.farm;
    await clearLastArea(yard);
    await takeHoe(yard);
    give(yard, { [FarmItem.Wheat]: 3 });
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, 4);
    expect(readGuideStep(world)).toBe(GuideStep.Gather);
}, 180_000);

/** Puts `items` in at the workshop named `name`, lets the batch finish,
 *  and answers whether the guide still asks for it while it waits. */
async function runBatch(
    yard: Farmyard,
    name: string,
    items: Partial<Record<FarmItem, number>>,
) {
    const workshop = findWorkshop(yard, name);
    give(yard, items);
    press(yard, workshop);
    stepUntil(yard.farm, () => workshop.has(WorkshopMachine.is.ready), {
        maxSeconds: 120,
    });
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    return workshop;
}

it("passes the mill's and the bakery's steps on the first flour and bread taken, each with the lesson's reward", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    await passFirstSale(yard);
    standWorkshopBuilt(yard, mill.name);
    stepSeconds(yard.farm, 0.5);
    expect(readGuideStep(world)).toBe(GuideStep.Grind);
    await hearRewards(yard);

    await standAt(yard, millSidePosition);
    const theMill = await runBatch(yard, mill.name, {
        [FarmItem.Wheat]: mill.input.count,
    });
    //  The flour waits at the mill's door, so the guide waits with it.
    expect(readGuideStep(world)).toBe(GuideStep.Grind);
    expect(await readRewards()).toBe(0);
    press(yard, theMill);
    stepSeconds(yard.farm, 0.5);
    expect(readGuideStep(world)).toBe(GuideStep.BuildBakery);
    expect(await readRewards()).toBe(1);

    standWorkshopBuilt(yard, bakery.name);
    stepSeconds(yard.farm, 0.5);
    expect(readGuideStep(world)).toBe(GuideStep.Bake);
    await standAt(yard, bakerySidePosition);
    const theBakery = await runBatch(yard, bakery.name, {
        [FarmItem.Flour]: bakery.input.count,
    });
    expect(readGuideStep(world)).toBe(GuideStep.Bake);
    press(yard, theBakery);
    stepSeconds(yard.farm, 0.5);
    expect(readGuideStep(world)).toBe(GuideStep.FillRequests);
    expect(await readRewards()).toBe(2);
}, 180_000);

it("loads a farm saved mid-lesson at its step, the hoe in hand", async ({
    scene,
}) => {
    const first = await openNewFarm(scene);
    await clearLastArea(first);
    await takeHoe(first);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const next = await openSavedFarm(scene, record, Farm, {
        heldFrom: FarmArea.Lane,
    });
    expect(readHoe(next)).toBe(HoeState.Taken);
    expect(readGuideStep(next.farm.world)).toBe(GuideStep.Till);
    expect(next.farm.world.queryFirst(HoeStandTrait)).toBeUndefined();
}, 180_000);

it.for([
    { state: "growing", at: GuideStep.Grow, bark: dogLines.grow },
    { state: "stubble", at: GuideStep.Sell, bark: dogLines.sell },
] as const)(
    "gives the hoe and no lesson to a farm saved before the hoe with a $state plot",
    { timeout: 180_000 },
    async ({ state, at, bark }, { scene }) => {
        const first = await openSavedFarm(scene, null, Farm);
        setPlot(first, state);
        const record = readRecord(first.session);
        await first.farm.unmount();
        const owner = findLandOwner(record) ?? expect.unreachable("no land");
        const land = { ...(owner.state as SavedLand) } as Partial<SavedLand>;
        delete land.hoe;
        owner.state = { ...land, guide: GuideStep.ClearStall };
        owner.version = areaOrderLandVersion;

        const next = await openSavedFarm(scene, record, Farm, {
            heldFrom: FarmArea.Stall,
        });
        const { world } = next.farm;
        expect(readHoe(next)).toBe(HoeState.Kept);
        for (const area of [FarmArea.Stall, FarmArea.Meadow])
            clearArea(requireAuthority(world), world, area);
        stepSeconds(next.farm, 0.5);
        expect(isFarmHeld(world)).toBe(false);
        expect(world.queryFirst(HoeStandTrait)).toBeUndefined();
        expect(readGuideStep(world)).toBe(at);
        expect(readBark(next)).toBe(bark);

        //  A sale is a farmer's own, with no lesson's reward.
        await hearRewards(next);
        give(next, { [FarmItem.Wheat]: 3 });
        await standAt(next, counterSidePosition);
        press(next, findNearest(next, StallTrait));
        stepSeconds(next.farm, 4);
        expect(readCoins(next)).toBeGreaterThan(0);
        expect(await readRewards()).toBe(0);
    },
);

it("keeps a new farm saved before the hoe's pickup asking for it", async ({
    scene,
}) => {
    const first = await openNewFarm(scene);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    const land = { ...(owner.state as SavedLand) } as Partial<SavedLand>;
    delete land.hoe;
    owner.state = land;
    owner.version = areaOrderLandVersion;

    const next = await openSavedFarm(scene, record, Farm, {
        heldFrom: FarmArea.Meadow,
    });
    expect(readHoe(next)).toBe(HoeState.Standing);
    await clearLastArea(next);
    expect(readGuideStep(next.farm.world)).toBe(GuideStep.TakeHoe);
}, 180_000);

it("sends a farm saved at the planting before the hoe back to the hoe", async ({
    scene,
}) => {
    const record = await saveFarmBeforeHoe(scene, {
        guide: GuideStep.Sow,
        version: areaOrderLandVersion,
    });

    const next = await openSavedFarm(scene, record, Farm, {
        heldFrom: FarmArea.Lane,
    });
    stepSeconds(next.farm, 0.5);
    expect(readHoe(next)).toBe(HoeState.Standing);
    expect(readGuideStep(next.farm.world)).toBe(GuideStep.TakeHoe);
    expect(isFarmHeld(next.farm.world)).toBe(true);
}, 180_000);

it("gives the hoe to a farm saved at its sale under the old area order", async ({
    scene,
}) => {
    const record = await saveFarmBeforeHoe(scene, {
        guide: GuideStep.Sell,
        version: bakeryLandVersion,
    });

    const next = await openSavedFarm(scene, record, Farm, {
        heldFrom: FarmArea.Lane,
    });
    expect(readHoe(next)).toBe(HoeState.Kept);
}, 180_000);

/** The record of a farm with every area clear and its home plot dug,
 *  saved at `guide` under land `version`, before the hoe stood. */
async function saveFarmBeforeHoe(
    scene: Parameters<typeof openSavedFarm>[0],
    { guide, version }: { guide: GuideStep; version: number },
) {
    const first = await openSavedFarm(scene, null, Farm);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    const land = { ...(owner.state as SavedLand) } as Partial<SavedLand>;
    delete land.hoe;
    owner.state = { ...land, guide };
    owner.version = version;
    return record;
}

/** Writes the yard's home plot to `state`, as a farm played on left it. */
function setPlot(
    { farm, plot }: Pick<Farmyard, "farm" | "plot">,
    state: "growing" | "stubble",
) {
    setTrait(requireAuthority(farm.world), plot, PlotTrait, {
        state,
        waitStartAtSeconds:
            state === "growing" ? readGameSeconds(farm.world) : null,
    });
    stepSeconds(farm, 0.05);
}
