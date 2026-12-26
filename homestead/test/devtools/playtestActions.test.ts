// @vitest-environment node
import { homeDoorPosition } from "../../src/farm/home";
import { act } from "react";
import { expect, vi } from "vitest";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    ControlledTrait,
    holdInput,
    readTrait,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
    type MountedScene,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    createDevtoolsActionContext,
    pressInteract,
    settleHeadlessScene,
    test,
    type WritableWorld,
} from "@spawnite/engine/testing";
import {
    findHarbourOrderPoint,
    isHarbourOrderOffered,
} from "../../src/farm/harbourRoad";
import { readWeather } from "@spawnite/engine/weather";
import {
    craftStreetRules,
    findCraftStreet,
    isCraftStreetBuilt,
    readStreetStage,
} from "../../src/farm/craftStreet";
import { hillRules } from "../../src/farm/hill";
import { isMineEarned } from "../../src/farm/mineRoad";
import {
    playtestActions,
    playtestActionsByMap,
} from "../../src/devtools/playtestActions";
import { AppearanceTrait } from "../../src/kits/diorama-village";
import {
    CharacterPreset,
    defineCharacterSheet,
} from "../../src/kits/diorama-village/characters";
import {
    BuildStageTrait,
    RequestBoardTrait,
    ResidenceTrait,
    WorkshopMachine,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { houseRules, HouseRepairTrait } from "../../src/farm/houses";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import {
    cottageSidePosition,
    Farm,
    spawnPosition,
} from "../../src/scenes/Farm";
import { plotPosition } from "../../src/maps/farmPlaces";
import { Harbour } from "../../src/scenes/Harbour";
import { Mine } from "../../src/scenes/Mine";
import { Glade } from "../../src/scenes/Glade";
import { MineInside } from "../../src/scenes/MineInside";
import { Village } from "../../src/scenes/Village";
import { FarmItem } from "../../src/farm/items";
import { findLarder, LarderKind, LarderTrait } from "../../src/farm/larder";
import { jobRules } from "../../src/farm/farmJob";
import { JobTrait, VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import {
    FarmMap,
    FarmMapTrait,
    isRoadOpen,
    readArrival,
    requireRoad,
} from "../../src/farm/maps";
import { SavedLandTrait } from "../../src/farm/save";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { PatchTrait, PlotTrait } from "../../src/farm/plot";
import { SleepDoorTrait } from "../../src/farm/sleep";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { game } from "../../src/game";
import {
    harvestCount,
    loadFarmWorld,
    openFarm,
    readPosition,
} from "../farm/farmyard";
import { GuideMoment, isMomentWaiting } from "../../src/farm/moments";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { isSwordCrafted } from "../../src/farm/benchWeapons";
import { SwordTrait } from "../../src/combat/swordplay";
import { runInAct } from "../runInAct";
import { addTrait, setTrait } from "../writes";
const { plugins: gamePlugins } = game;

//  The devtools' playtest steps, as `spawnite play action` runs them by name.
const it = test.extend("plugins", () => gamePlugins);

/** The hand's prompt's reach, as `JobPrompt`'s `Interact` sets it. */
const handReach = 1.6;

it("puts the character back at the start", async ({ scene }) => {
    const game = await scene(Farm);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    holdInput(game, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(game, 1);
    holdInput(game, characters.inputs.move, { x: 0, y: 0 });
    const action = playtestActions.find(({ name }) => name === "Back to start");
    if (!action) throw new Error("no Back to start action");

    await settleHeadlessScene(game, async () => {
        await action.run(actionContext(game.world));
    });
    stepSeconds(game, 0.5);

    const { x, z } =
        character.get(TransformTrait)?.position ??
        expect.unreachable("no transform");
    expect([x, z]).toEqual([
        expect.closeTo(spawnPosition[0], 2),
        expect.closeTo(spawnPosition[2], 2),
    ]);
});

it("ripens the plot, every cell sown", async ({ scene }) => {
    const game = await scene(Farm);
    const action = playtestActions.find(
        ({ name }) => name === "Ripen the plot",
    );
    if (!action) throw new Error("no Ripen the plot action");

    await settleHeadlessScene(game, async () => {
        await action.run(actionContext(game.world));
    });
    stepSeconds(game, 0.1);

    const home = game.world.query(PlotTrait).find((plot) => {
        const position = plot.get(TransformTrait)?.position;
        return (
            position?.x === plotPosition[0] && position.z === plotPosition[2]
        );
    });
    expect(home?.get(PlotTrait)).toMatchObject({
        state: "ripe",
        planted: harvestCount,
    });
});

it.for([
    {
        //  The meadow patch. The home plot starts fallow for the lesson's dig.
        map: "farm",
        Scene: Farm,
        open: [true],
        plots: ["fallow", "fallow"],
    },
    {
        //  The stony and woods patches, and the woodlot.
        map: "village",
        Scene: Village,
        open: [true, true, true],
        plots: ["tilled", "tilled", "tilled", "fallow", "fallow"],
    },
])(
    "opens every locked plot on the $map, leaving each one's plot fallow for a till",
    async ({ Scene, open, plots }, { scene }) => {
        const game = await scene(Scene);
        const action = playtestActions.find(
            ({ name }) => name === "Open every locked plot",
        );
        if (!action) throw new Error("no Open every locked plot action");

        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.1);

        const patches = game.world.query(PatchTrait);
        expect(patches.map((patch) => patch.get(PatchTrait)?.open)).toEqual(
            open,
        );
        expect(
            game.world
                .query(PlotTrait)
                .map((plot) => plot.get(PlotTrait)?.state),
        ).toEqual(plots);
    },
);

it("stands the character beside the hand, within her reach, wherever she wanders", async ({
    scene,
}) => {
    const game = await scene(Farm);
    const run = async (name: string) => {
        const action = playtestActions.find((one) => one.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
    };
    await run("Reach the move-in mark");
    stepSeconds(game, 0.5);
    await act(async () => undefined);
    const hand = game.world.queryFirst(VillagerJobTrait);
    if (!hand) throw new Error("no hand moved in");
    //  The east end of her wander round the door.
    const [x, y, z] = cottageSidePosition;
    teleport(requireAuthority(game.world), hand, {
        position: { x: x + 2.7, y, z: z - 0.9 },
        keepVelocity: false,
    });
    stepSeconds(game, 0.1);

    await run("At the cottage");
    stepSeconds(game, 0.5);

    const at = game.world.queryFirst(ControlledTrait)?.get(TransformTrait);
    const her = hand.get(TransformTrait);
    if (!at || !her) throw new Error("no transforms");
    expect(
        Math.hypot(
            at.position.x - her.position.x,
            at.position.z - her.position.z,
        ),
    ).toBeLessThan(handReach);
    //  Beside her as the camera looks north, so neither hides the other.
    expect(Math.abs(at.position.x - her.position.x)).toBeGreaterThan(0.7);
});

/** A devtools action context with a send that records. */
function actionContext(world: WritableWorld): DevtoolsActionContext {
    return createDevtoolsActionContext(world, {
        authority: requireAuthority(world),
        send: vi.fn(),
    });
}

it("rains and snows on the farm on demand, and clears again", async ({
    scene,
}) => {
    const game = await scene(Farm);
    const run = async (name: string) => {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.1);
        return readWeather(game.world).name;
    };

    expect(await run("Rain now")).toBe("rain");
    expect(await run("Snow now")).toBe("snow");
    expect(await run("Clear now")).toBe("clear");
});

it("stands the farm at the hand-over, the road opening once Hazel takes the job", async ({
    scene,
}) => {
    const game = await scene(Farm);
    const action = playtestActions.find(
        ({ name }) => name === "Reach the hand-over",
    );
    if (!action) throw new Error("no Reach the hand-over action");
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    runInAct(() =>
        addPlayer(game.world, { name: "Ada", controlled: character }),
    );
    stepSeconds(game, 0.1);
    await settleHeadlessScene(game, async () => {
        await action.run(actionContext(game.world));
    });
    stepSeconds(game, 0.5);

    expect(readGuideStep(game.world)).toBe(GuideStep.Hire);
    for (const workshop of game.world.query(WorkshopTrait))
        expect(WorkshopMachine.read(workshop).value).toBe("idle");
    const hand = game.world.queryFirst(VillagerJobTrait);
    if (!hand) throw new Error("Hazel never moved in");
    expect(game.world.get(FarmMapTrait)?.opened).toEqual([]);

    addTrait(requireAuthority(game.world), hand, JobTrait);
    stepSeconds(game, 0.1);

    expect(game.world.get(FarmMapTrait)?.opened).toEqual([FarmMap.Village]);
    expect(readGuideStep(game.world)).toBe(GuideStep.Travel);
});

it("repairs every village house, and each villager moves in", async ({
    scene,
}) => {
    const game = await scene(Village);
    const action = playtestActions.find(
        ({ name }) => name === "Repair the village houses",
    );
    if (!action) throw new Error("no Repair the village houses action");

    await settleHeadlessScene(game, async () => {
        await action.run(actionContext(game.world));
    });
    stepSeconds(game, 0.5);
    await act(async () => undefined);

    const houses = game.world.query(HouseRepairTrait);
    expect(houses).toHaveLength(Object.keys(houseRules).length);
    for (const house of houses)
        expect(house.get(ResidenceTrait)?.occupied).toBe(true);
}, 60_000);

it("hires the village's villagers whose workplace stands", async ({
    scene,
}) => {
    const game = await scene(Village);
    const run = async (name: string) => {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.5);
        await act(async () => undefined);
    };
    await run("Repair the village houses");
    await run("Hire the villagers");

    //  The woodlot stands locked, so only the farmhand takes his job.
    expect(
        game.world
            .query(VillagerJobTrait)
            .filter((villager) => villager.has(JobTrait))
            .map((villager) => villager.get(VillagerJobTrait)?.job),
    ).toEqual(["fields"]);
}, 60_000);

it("opens the hill, stocks the store and hires the harbour's villagers once the quay stands", async ({
    scene,
}) => {
    const game = await scene(Harbour);
    const run = async (name: string) => {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.5);
        await act(async () => undefined);
    };
    await run("Build the quay");
    await run("Open the hill");
    await run("Stock the store");
    await run("Hire the villagers");

    expect(
        findLarder(game.world, LarderKind.Store)?.get(LarderTrait)?.goods,
    ).toMatchObject({ [FarmItem.BreadPudding]: 6 });
    expect(
        game.world
            .query(VillagerJobTrait)
            .filter((villager) => villager.has(JobTrait))
            .map((villager) => villager.get(VillagerJobTrait)?.job),
    ).toEqual(expect.arrayContaining(["quay", "stall"]));
}, 120_000);

it("stands the character before the inn at bedtime, its door offering a sleep", async ({
    scene,
}) => {
    const game = await scene(Village);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    const run = async (name: string) => {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.5);
    };
    await run("Evening");
    await run("At the inn");

    const [door] = game.world.query(SleepDoorTrait);
    expect(door?.get(SleepDoorTrait)?.isBedtime).toBe(true);
    const at =
        character.get(TransformTrait)?.position ??
        expect.unreachable("no transform");
    const [x, , z] = villagePlaces.innDoor;
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(4.5);
}, 60_000);

it("stands the character before the player's house and owns it, its door offering a free sleep at bedtime", async ({
    scene,
}) => {
    const game = await scene(Village);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    const run = async (name: string) => {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.5);
    };
    await run("At the house for sale");
    await run("Own the house");
    await run("Evening");

    const free = game.world
        .query(SleepDoorTrait)
        .filter((door) => door.get(SleepDoorTrait)?.price === 0);
    expect(free).toHaveLength(1);
    expect(free[0]?.get(SleepDoorTrait)?.isBedtime).toBe(true);
    const at =
        character.get(TransformTrait)?.position ??
        expect.unreachable("no transform");
    const [x, , z] = homeDoorPosition;
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(4);
}, 60_000);

/** Runs the playtest step `name` on `game` as the panel's button does, and
 *  gives its answer. */
async function runAction(game: MountedScene, name: string) {
    const action = playtestActions.find((each) => each.name === name);
    if (!action) throw new Error(`no ${name} action`);
    let answer: unknown;
    await settleHeadlessScene(game, async () => {
        answer = await action.run(actionContext(game.world));
    });
    return answer;
}

/** Each map's scene, as a page's switch mounts it. */
const mapScenes = {
    [FarmMap.Farm]: Farm,
    [FarmMap.Village]: Village,
    [FarmMap.Harbour]: Harbour,
    [FarmMap.Mine]: Mine,
    [FarmMap.MineInside]: MineInside,
    [FarmMap.Glade]: Glade,
};

it.for([
    {
        name: "To the harbour",
        from: FarmMap.Farm,
        map: FarmMap.Harbour,
        by: FarmMap.Village,
        opened: [FarmMap.Village, FarmMap.Harbour],
    },
    {
        //  The mine opens by its rule once the jump met its road's steps.
        name: "To the mine",
        from: FarmMap.Farm,
        map: FarmMap.Mine,
        by: FarmMap.Harbour,
        opened: [FarmMap.Village, FarmMap.Harbour, FarmMap.Mine],
    },
    {
        name: "To the mine",
        from: FarmMap.Harbour,
        map: FarmMap.Mine,
        by: FarmMap.Harbour,
        opened: [FarmMap.Village, FarmMap.Harbour, FarmMap.Mine],
    },
    {
        name: "To the village",
        from: FarmMap.Harbour,
        map: FarmMap.Village,
        by: FarmMap.Harbour,
        opened: [FarmMap.Village],
    },
    {
        //  The harbour opened by its address, the village on the way
        //  still shut.
        name: "To the farm",
        from: FarmMap.Harbour,
        map: FarmMap.Farm,
        by: FarmMap.Village,
        opened: [FarmMap.Village],
    },
])(
    "$name takes the player there from another map in one press, the maps on the way opened and the map left kept",
    { timeout: 60_000 },
    async ({ name, from, map, by, opened }, { scene }) => {
        const game = await scene(mapScenes[from]);
        //  The card of what ran on the map stands.
        setTrait(requireAuthority(game.world), game.world, ArrivalReportTrait, {
            map: from,
        });

        await runAction(game, name);

        expect(game.world.get(FarmMapTrait)).toMatchObject({
            map,
            requested: map,
        });
        expect(game.world.get(ArrivalReportTrait)?.map).toBeNull();
        expect(
            typeof game.world.get(SavedLandTrait)?.maps[from]?.leftAtSeconds,
        ).toBe("number");
        //  The character arrives at the end of the road from the map next
        //  on the way back, as a walk there would.
        const [x, , z] = requireRoad(map, by).end.position;
        await game.unmount();
        const there = await scene(mapScenes[map], game.world);
        stepSeconds(there, 0.5);
        expect(there.world.get(FarmMapTrait)?.opened).toEqual(
            expect.arrayContaining(opened),
        );
        const at =
            there.world.queryFirst(ControlledTrait)?.get(TransformTrait)
                ?.position ?? expect.unreachable(`no character on the ${map}`);
        expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(1);
    },
);

it("keeps the map left's land through a jump out and back", async ({
    scene,
}) => {
    const farm = await scene(Farm);
    await runAction(farm, "Ripen the plot");
    await runAction(farm, "To the village");
    await farm.unmount();
    const village = await scene(Village, farm.world);
    stepSeconds(village, 0.5);
    await runAction(village, "To the farm");
    await village.unmount();
    const back = await scene(Farm, farm.world);
    stepSeconds(back, 0.5);

    const home = back.world.query(PlotTrait).find((plot) => {
        const position = plot.get(TransformTrait)?.position;
        return (
            position?.x === plotPosition[0] && position.z === plotPosition[2]
        );
    });
    expect(home?.get(PlotTrait)).toMatchObject({
        state: "ripe",
        planted: harvestCount,
    });
}, 60_000);

it.for([
    //  A place on the map the jump goes to, which has yet to mount.
    {
        from: FarmMap.Farm,
        jump: "To the village",
        step: "At the village bakery",
        to: FarmMap.Village,
    },
    //  A set-up step on the map left, whose land the jump has kept.
    {
        from: FarmMap.Village,
        jump: "To the farm",
        step: "Own the house",
        to: FarmMap.Farm,
    },
])(
    "refuses $step while the page switches to the map $jump named",
    { timeout: 60_000 },
    async ({ from, jump, step, to }, { scene }) => {
        const game = await scene(mapScenes[from]);
        await runAction(game, jump);
        const action = playtestActions.find((each) => each.name === step);
        if (!action) throw new Error(`no ${step} action`);

        await expect(async () =>
            action.run(actionContext(game.world)),
        ).rejects.toThrow(`waits for the ${to} to show`);
        expect(game.world.get(FarmMapTrait)).toMatchObject({
            map: to,
            from,
            arrival: null,
        });
    },
);

it("stands the character at a place on another map in one press, once its scene mounts", async ({
    scene,
}) => {
    const farm = await scene(Farm);

    await runAction(farm, "At the forge");

    const [anvilX, , z] = harbourPlaces.forgeAnvil;
    const x = anvilX - 0.5;
    expect(farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Harbour,
        requested: FarmMap.Harbour,
    });
    const arrival = readArrival(farm.world, FarmMap.Harbour);
    expect(arrival?.position[0]).toBeCloseTo(x);
    expect(arrival?.position[2]).toBeCloseTo(z);

    await farm.unmount();
    const harbour = await scene(Harbour, farm.world);
    stepSeconds(harbour, 0.5);
    const character = harbour.world.queryFirst(ControlledTrait);
    const at =
        character?.get(TransformTrait)?.position ??
        expect.unreachable("no character on the harbour");
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(1);
    //  The scene's claim clears the place, so the next arrival is a
    //  road's end again.
    expect(readArrival(harbour.world, FarmMap.Harbour)).toEqual(
        requireRoad(FarmMap.Harbour, FarmMap.Village).end,
    );
}, 60_000);

it("meets the harbour road's steps, so the press at Merrow's order opens the road", async ({
    scene,
}) => {
    const game = await scene(Village);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    runInAct(() =>
        addPlayer(game.world, { name: "Ada", controlled: character }),
    );
    stepSeconds(game, 0.5);
    for (const name of [
        "Open the village bakery",
        "Repair the village houses",
        "Meet the harbour road's steps",
    ]) {
        const action = playtestActions.find((each) => each.name === name);
        if (!action) throw new Error(`no ${name} action`);
        await settleHeadlessScene(game, async () => {
            await action.run(actionContext(game.world));
        });
        stepSeconds(game, 0.5);
        await act(async () => undefined);
    }

    expect(isHarbourOrderOffered(game.world)).toBe(true);
    const point = findHarbourOrderPoint(game.world);
    if (!point) throw new Error("no order at the gate");
    pressInteract(game.world, character, point);
    stepSeconds(game, 0.2);

    expect(game.world.get(FarmMapTrait)?.opened).toContain(FarmMap.Harbour);
}, 60_000);

it.for([
    { harbour: "unvisited", from: FarmMap.Farm, stage: 0 },
    { harbour: "its street begun", from: FarmMap.Harbour, stage: 1 },
])(
    "builds the craft street on the jump to the mine, $harbour, so the road back reaches the square",
    { timeout: 120_000 },
    async ({ from, stage }, { scene }) => {
        const game = await scene(mapScenes[from]);
        const street = findCraftStreet(game.world);
        expect(readStreetStage(street)).toBe(0);
        if (street)
            setTrait(requireAuthority(game.world), street, BuildStageTrait, {
                stage,
            });

        await runAction(game, "To the mine");

        await game.unmount();
        const mine = await scene(Mine, game.world);
        const walker = mine.world.queryFirst(ControlledTrait);
        if (!walker) throw new Error("no character on the mine");
        runInAct(() =>
            addPlayer(mine.world, { name: "Ada", controlled: walker }),
        );
        stepSeconds(mine, 0.5);
        const [x, y, z] = requireRoad(FarmMap.Mine, FarmMap.Harbour).position;
        teleport(requireAuthority(mine.world), walker, {
            position: { x, y: y + 0.5, z },
            keepVelocity: false,
        });
        stepSeconds(mine, 0.5);
        expect(mine.world.get(FarmMapTrait)).toMatchObject({
            map: FarmMap.Harbour,
            requested: FarmMap.Harbour,
        });
        await mine.unmount();
        const harbour = await scene(Harbour, mine.world);
        stepSeconds(harbour, 0.5);
        await act(async () => undefined);
        expect(isCraftStreetBuilt(harbour.world)).toBe(true);

        //  South past where the builders' gate stands shut, onto the
        //  square.
        const character = harbour.world.queryFirst(ControlledTrait);
        if (!character) throw new Error("no character on the harbour");
        const [gateX, gateY, gateZ] = harbourPlaces.craftGate;
        teleport(requireAuthority(harbour.world), character, {
            position: { x: gateX, y: gateY + 0.5, z: gateZ - 1.5 },
            keepVelocity: false,
        });
        holdInput(harbour, characters.inputs.move, { x: 0, y: -1 });
        stepSeconds(harbour, 2);
        holdInput(harbour, characters.inputs.move, { x: 0, y: 0 });
        const at =
            character.get(TransformTrait)?.position ??
            expect.unreachable("no transform");
        expect(at.z).toBeGreaterThan(gateZ + 1);
    },
);

it("keeps what the harbour holds as the jump to the mine meets its road's steps", async ({
    scene,
}) => {
    const harbour = await scene(Harbour);
    await runAction(harbour, "Build the quay");
    await runAction(harbour, "To the farm");
    await harbour.unmount();
    const farm = await scene(Farm, harbour.world);
    stepSeconds(farm, 0.5);
    const before = farm.world.get(SavedLandTrait)?.maps[FarmMap.Harbour];

    await runAction(farm, "To the mine");

    expect(before?.quay?.stage).toBeGreaterThan(0);
    expect(farm.world.get(SavedLandTrait)?.maps[FarmMap.Harbour]).toEqual({
        ...before,
        quay: before?.quay,
        hill: { stage: hillRules.buildStages },
        houses: expect.any(Array),
        residents: expect.any(Array),
        jobs: expect.any(Object),
        craftStreet: { stage: craftStreetRules.buildStages },
    });
    expect(isMineEarned(farm.world)).toBe(true);
}, 60_000);

it("draws every step under its map's group, in the maps' order, or under Anywhere last, the map jumps alone in none", () => {
    expect(
        playtestActions
            .filter((action) => action.group === undefined)
            .map((action) => action.name),
    ).toEqual([
        "To the farm",
        "To the village",
        "To the harbour",
        "To the mine",
        "To the workings",
    ]);
    expect(
        new Set(
            playtestActions
                .filter((action) => action.group === undefined)
                .map((action) => action.subgroup),
        ),
    ).toEqual(new Set(["Go to"]));
    expect([...new Set(playtestActions.map((action) => action.group))]).toEqual(
        [
            undefined,
            "Farm",
            "Village",
            "Harbour",
            "Mine",
            "Mine inside",
            "Glade",
            "Anywhere",
        ],
    );
    expect(
        playtestActions.filter(
            (action) =>
                action.group !== undefined && action.subgroup === undefined,
        ),
    ).toEqual([]);
});

it.for([
    "Ripen the plot",
    "Open every locked plot",
    "Hire the villagers",
    "Hire Tobin",
    "Fill the farm's crate",
    "Send a trip now",
])("draws %s, which works on every map, under Anywhere", (name) => {
    expect(
        playtestActions.find((action) => action.name === name),
    ).toMatchObject({ group: "Anywhere", subgroup: "Set-up" });
});

it("draws the harbour road's steps under the village's set-up, where Elsie and Merrow stand", () => {
    expect(
        playtestActions.find(
            ({ name }) => name === "Meet the harbour road's steps",
        ),
    ).toMatchObject({ group: "Village", subgroup: "Set-up" });
});

it.for(Object.values(FarmMap).filter((map) => map !== FarmMap.Glade))(
    "hides the jump to the %s there, and keeps every step listed for the cli",
    (map) => {
        const steps = playtestActionsByMap[map];

        expect(
            steps.filter((action) => action.hidden).map(({ name }) => name),
        ).toEqual([
            map === FarmMap.MineInside ? "To the workings" : `To the ${map}`,
        ]);
        expect(steps.map(({ name }) => name)).toEqual(
            playtestActions.map(({ name }) => name),
        );
    },
);

//  The glade is left once, and no road leads back, so no step jumps there.
it("hides no step on the glade, as none jumps to it", () => {
    expect(
        playtestActions.filter(({ name }) => name === "To the glade"),
    ).toEqual([]);
    expect(playtestActionsByMap[FarmMap.Glade]).toEqual(playtestActions);
});

it("answers the hidden jump from the map in play, as the cli runs it", async ({
    scene,
}) => {
    const game = await scene(Farm);
    const toTheFarm = playtestActionsByMap[FarmMap.Farm].find(
        ({ name }) => name === "To the farm",
    );
    if (!toTheFarm) throw new Error("no To the farm action");

    expect(await toTheFarm.run(actionContext(game.world))).toBe(
        "The character stands on the farm already.",
    );
});

it.for([
    { name: "Fill the farm's crate", Scene: Village, map: "village" },
    { name: "Reach the move-in mark", Scene: Village, map: "village" },
    //  The harbour mounts a request board of its own.
    { name: "Reach the move-in mark", Scene: Harbour, map: "harbour" },
])(
    "refuses $name on the $map before the farm was played, naming the way there",
    async ({ name, Scene }, { scene }) => {
        const game = await scene(Scene);
        const reputations = () =>
            game.world
                .query(RequestBoardTrait)
                .map((board) => board.get(RequestBoardTrait)?.reputation);
        const before = reputations();

        await expect(runAction(game, name)).rejects.toThrow(
            /run "To the farm" first/,
        );

        expect(reputations()).toEqual(before);
    },
);

it("fills the farm's crate from the village, on the land the farm kept", async ({
    scene,
}) => {
    const farm = await scene(Farm);
    await runAction(farm, "To the village");
    await farm.unmount();
    const village = await scene(Village, farm.world);
    stepSeconds(village, 0.5);

    await runAction(village, "Fill the farm's crate");

    expect(
        village.world.get(SavedLandTrait)?.maps[FarmMap.Farm]?.jobs[
            VillagerJob.Farm
        ]?.crate,
    ).toMatchObject({ [FarmItem.Bread]: jobRules.crateLoaves });
}, 60_000);

it("dresses the farmer as the Scarecrow in slate, its patchwork", async ({
    scene,
}) => {
    const game = await scene(Farm);
    await runAction(game, "Dress as the scarecrow");
    const character =
        game.world.queryFirst(ControlledTrait) ??
        expect.unreachable("no character");
    const appearance =
        character.get(AppearanceTrait) ?? expect.unreachable("no appearance");
    expect(appearance.kind).toBe(CharacterPreset.Scarecrow);
    const sheet = defineCharacterSheet({
        preset: CharacterPreset.Scarecrow,
        seed: appearance.seed,
    });
    expect(sheet.parts.topColor).toBe("slate");
});

it("hands the farmer the sword in one press, as the bench's craft does", async ({
    scene,
}) => {
    const { farm, character } = await openFarm(scene);
    expect(readTrait(character, SwordTrait)).toBeUndefined();

    await runAction(farm, "Craft the sword");
    stepSeconds(farm, 0.5);

    expect(isSwordCrafted(farm.world)).toBe(true);
    expect(readTrait(character, SwordTrait)).toBeDefined();
});

it("opens the glade at its sword lesson, the farmer beside the dummy with the sword", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    session.attachPlayer(addPlayer(world, { name: "Ada" }), authority);
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);
    expect(readGuideStep(world)).toBe(GuideStep.PullAxe);

    const answer = await runAction(glade, "Start the sword lesson");
    stepSeconds(glade, 0.5);

    expect(answer).toContain("beside the dummy");
    expect(readGuideStep(world)).toBe(GuideStep.TrainPost);
    //  The title and the movement controls would dim the glade over it.
    expect(isMomentWaiting(world, GuideMoment.Title)).toBe(false);
    expect(isMomentWaiting(world, GuideMoment.Run)).toBe(false);
    const character =
        world.queryFirst(ControlledTrait) ?? expect.unreachable("no character");
    expect(readTrait(character, SwordTrait)).toBeDefined();
    const at = readPosition(character);
    const [x, , z] = gladePlaces.trainingPost;
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(1.5);
});

it("wins the glade's lessons and stands the farmer on the path below the open road", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    session.attachPlayer(addPlayer(world, { name: "Ada" }), authority);
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);

    await runAction(glade, "Win the glade's lessons");
    stepSeconds(glade, 0.5);

    expect(isRoadOpen(world, FarmMap.Glade, FarmMap.Farm)).toBe(true);
    const character =
        world.queryFirst(ControlledTrait) ?? expect.unreachable("no character");
    const at = readPosition(character);
    const [x, , z] = gladePlaces.road;
    expect(Math.abs(at.x - x)).toBeLessThan(0.5);
    expect(z - at.z).toBeLessThan(-3);
    expect(z - at.z).toBeGreaterThan(-8);
});

it("refuses to start the sword lesson off the glade, or once it is won, naming the way there", async ({
    scene,
}) => {
    const farm = await scene(Farm);
    await expect(runAction(farm, "Start the sword lesson")).rejects.toThrow(
        /on the farm: start a fresh playtest/,
    );
    expect(isSwordCrafted(farm.world)).toBe(false);
    await farm.unmount();

    const { world } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    setTrait(authority, world, PostTrainingTrait, { isComboLanded: true });
    await expect(runAction(glade, "Start the sword lesson")).rejects.toThrow(
        /won already: start a fresh playtest/,
    );
    expect(isSwordCrafted(world)).toBe(false);
});
