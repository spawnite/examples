// @vitest-environment node
import { type Position } from "@spawnite/engine";
import {
    destroy,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    writeCommand,
    type World,
} from "@spawnite/engine/core";
import { expect } from "vitest";
import {
    DebrisKind,
    DebrisTrait,
    GatherableTrait,
    RequestBoardTrait,
} from "../../src/kits/diorama-village";
import { farm } from "../../src/farm/farm.plugin";
import { jobRules } from "../../src/farm/farmJob";
import { ForgedTrait } from "../../src/farm/forged";
import {
    findPipSpan,
    goalChapters,
    readWorldChapter,
} from "../../src/farm/goalPlate";
import {
    findGoalPlace,
    findPlayersCharacter,
    GuideStep,
    guideSteps,
    GuideTrait,
    readGuideStep,
    readLedStep,
    readTrackedSpan,
    TrackedStepTrait,
} from "../../src/farm/guide";
import { HillHouse } from "../../src/farm/hill";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { MineMilestoneTrait } from "../../src/farm/mine";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import {
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { StallTrait } from "../../src/farm/plot";
import {
    isShipBerthed,
    QuayHandLoadTrait,
    shipRules,
} from "../../src/farm/quay";
import { readRoute, RouteState } from "../../src/farm/route";
import { keepMouthOpen } from "../../src/farm/save";
import { CartTrait } from "../../src/farm/cart";
import { bakery, mill, villageBakery } from "../../src/farm/workshops";
import { woodlotPosition } from "../../src/farm/woodlot";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { counterSidePosition } from "../../src/scenes/Farm";
import { hireTobin, keepHazelWorking } from "./cartYard";
import {
    findBoard,
    findNearest,
    give,
    it,
    openFarm,
    openMap,
    openVillage,
    press,
    repairHouse,
    shakeWith,
    standAt,
    openSavedHarbour,
    standWorkshopBuilt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { holdBuildCosts, settle } from "./guideYard";
import {
    buildCraftStreet,
    buildQuay,
    findBerth,
    forgeEveryTool,
    hireHillVillager,
    openBuiltQuay,
    openGalleryDoor,
    openHillSite,
    openRunningTown,
    repairHillHouse,
    requireQuay,
    setClock,
} from "./harbourYard";
import { addTrait, removeTrait, setTrait } from "../writes";
import { commitWrites, runInAct } from "../runInAct";

//  Each step of the book's Route tab, played as its words say, must stand
//  to do before the act its words name and tick on it, and the goal plate
//  and the book must agree on where the player stands: no step the book
//  marks done holds the step the plate leads to, each of the plate's pips
//  reads as the book's row, and a step the two cards of the book share
//  reads alike on both.

/** The mine's milestones on `world`. */
const readMilestones = (world: World) =>
    world.get(MineMilestoneTrait) ?? expect.unreachable("no milestones");

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

/** Where the player walks a villager's handshake off to. */
const away: Position = [20, 1.5, -10];

/** Stands the chain at `step`, every lesson but `open` done, so no
 *  lesson holds the plate. */
function standChainAt(
    { farm }: Pick<Farmyard, "farm">,
    step: GuideStep,
    open: readonly GuideMoment[] = [],
) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, GuideTrait, { step });
    setTrait(authority, farm.world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => !open.includes(moment)),
        crop: null,
    });
}

/** The Route step ending at `end` on every card of the book that lists
 *  it, with the card's chapter. */
function readRouteSteps(world: World, end: GuideStep) {
    return readRoute(world).flatMap((stop) =>
        stop.steps
            .filter((step) => step.end === end)
            .map((step) => ({ ...step, map: stop.map, state: stop.state })),
    );
}

/** Whether the Route step ending at `end` reads done on each card that
 *  lists it. */
const readDone = (world: World, end: GuideStep) =>
    readRouteSteps(world, end).map(({ isDone }) => isDone);

const readIndex = (step: GuideStep) => guideSteps.indexOf(step);

/** The plate and the book agree: no step a chapter not yet running marks
 *  done spans the step the plate leads to, each of the plate's pips reads
 *  as its row on the book, and a step two cards list reads alike on
 *  both. */
function expectPlateAndBookAgree(world: World) {
    const led = readLedStep(world);
    const at = readIndex(led);
    const route = readRoute(world);
    const plate = readWorldChapter(world);
    const chapter = goalChapters.find(({ title }) => title === plate?.title);
    const stop = route.find(({ map }) => map === chapter?.map);
    for (const [index, { end }] of (chapter?.pips ?? []).entries()) {
        const row = stop?.steps.find((step) => step.end === end);
        if (!row || stop?.state === "running") continue;
        expect(
            row.isDone,
            `the plate's pip and the book's row for ${end}`,
        ).toBe(plate?.pips[index]);
    }
    for (const stop of route) {
        const chapter = goalChapters.find(({ map }) => map === stop.map);
        for (const step of stop.steps) {
            const isOwn = chapter?.pips.some(({ end }) => end === step.end);
            const span = findPipSpan(step.end);
            if (!isOwn || !span || stop.state === "running") continue;
            const isHeld =
                at >= readIndex(span.from) && at <= readIndex(span.end);
            expect(
                isHeld && step.isDone,
                `"${step.name}" reads done while the plate leads to ${led}`,
            ).toBe(false);
        }
    }
    for (const { end } of goalChapters.flatMap(({ pips }) => pips)) {
        const done = new Set(readDone(world, end));
        expect(done.size, `the book's cards disagree on ${end}`).toBeLessThan(
            2,
        );
    }
}

/** One Route step: the act its words name, played on the yard. */
interface RouteAct<T extends Yard> {
    end: GuideStep;
    act: (yard: T) => Promise<void>;
}

/** Presses the Route step that ends at `end`, as its button does. */
async function pressStep(yard: Yard, end: GuideStep) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.trackStep,
        payload: { step: end },
    });
    await settle(yard);
}

/** Plays each of `acts` in order: its step to do on the book and taken
 *  by a press before its act, then done on the book with the plate's
 *  track of it ended, the plate and the book agreeing throughout. */
async function playRoute<T extends Yard>(
    yard: T,
    acts: readonly RouteAct<T>[],
) {
    const { world } = yard.farm;
    expectPlateAndBookAgree(world);
    for (const { end, act } of acts) {
        expect(readDone(world, end), `${end} before its act`).toContain(false);
        expect(readDone(world, end)).not.toContain(true);
        await pressStep(yard, end);
        expect(world.get(TrackedStepTrait)?.end, `${end} pressed`).toBe(end);
        expectPlateAndBookAgree(world);
        await act(yard);
        await settle(yard);
        expect(readDone(world, end), `${end} after its act`).toContain(true);
        expect(readDone(world, end)).not.toContain(false);
        expect(readTrackedSpan(world)?.end, `${end}'s track`).not.toBe(end);
        expectPlateAndBookAgree(world);
    }
}

/** Sells one wheat over the stall's counter, beyond the mill's first
 *  grind it leaves in the bag. */
async function sellWheat(yard: Farmyard) {
    give(yard, { [FarmItem.Wheat]: mill.input.count + 1 });
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, 1);
}

/** Raises the board's trust to the mark Hazel moves in at. */
async function winTrust(yard: Farmyard) {
    setTrait(
        requireAuthority(yard.farm.world),
        findBoard(yard),
        RequestBoardTrait,
        {
            reputation: jobRules.reputationMark,
        },
    );
    stepSeconds(yard.farm, 0.5);
}

/** Hazel, once she has moved in. */
const requireHazel = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world.query(VillagerJobTrait)[0] ??
    expect.unreachable("Hazel has not moved in");

/** The farm's Route steps, each with the act its words name. */
const farmWalk: readonly RouteAct<Farmyard>[] = [
    { end: GuideStep.Sell, act: sellWheat },
    {
        end: GuideStep.BuildMill,
        act: async (yard) => {
            holdBuildCosts(yard);
            await commitWrites(yard.farm, () =>
                standWorkshopBuilt(yard, mill.name),
            );
        },
    },
    {
        //  The first flour counts toward the bakery's step.
        end: GuideStep.BuildBakery,
        act: async (yard) => {
            give(yard, { [FarmItem.Flour]: 1 });
            await settle(yard);
            expectPlateAndBookAgree(yard.farm.world);
            await commitWrites(yard.farm, () =>
                standWorkshopBuilt(yard, bakery.name),
            );
        },
    },
    {
        //  The first loaf counts toward the trust's step.
        end: GuideStep.FillRequests,
        act: async (yard) => {
            give(yard, { [FarmItem.Bread]: 1 });
            await settle(yard);
            expectPlateAndBookAgree(yard.farm.world);
            await winTrust(yard);
        },
    },
    {
        end: GuideStep.Travel,
        act: async (yard) => {
            await shakeWith(yard, requireHazel(yard), counterSidePosition);
            stepSeconds(yard.farm, 3);
        },
    },
];

it("ticks each of the farm's Route steps on its act, the plate and the book agreeing at each", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standChainAt(yard, GuideStep.Sell);
    await settle(yard);
    await playRoute(yard, farmWalk);
}, 120_000);

/** Builds the mill, or the bakery after it, with the chain at its step,
 *  and reads whether its Route step ticks. */
async function readBuildTicks(
    scene: Parameters<typeof openFarm>[0],
    step: GuideStep.BuildMill | GuideStep.BuildBakery,
) {
    const yard = await openFarm(scene);
    holdBuildCosts(yard);
    if (step === GuideStep.BuildBakery) standWorkshopBuilt(yard, mill.name);
    standChainAt(yard, step);
    await settle(yard);
    standWorkshopBuilt(
        yard,
        step === GuideStep.BuildMill ? mill.name : bakery.name,
    );
    await settle(yard);
    return readDone(yard.farm.world, step);
}

it('ticks "Build the mill" once the mill stands, before its first flour', async ({
    scene,
}) => {
    expect(await readBuildTicks(scene, GuideStep.BuildMill)).toEqual([true]);
}, 60_000);

it('ticks "Build the bakery" once the bakery stands, before its first loaf', async ({
    scene,
}) => {
    expect(await readBuildTicks(scene, GuideStep.BuildBakery)).toEqual([true]);
}, 60_000);

it("leads a Hazel who moved in before the mill and the bakery to each build first, as her handshake waits on both", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    holdBuildCosts(yard);
    standChainAt(yard, GuideStep.FillRequests);
    await settle(yard);
    await winTrust(yard);
    await settle(yard);
    const { world } = yard.farm;
    //  Her move-in closes the steps before it, as a save past it does.
    expect(readGuideStep(world)).toBe(GuideStep.Hire);
    expect(readLedStep(world)).toBe(GuideStep.BuildMill);
    expectPlateAndBookAgree(world);
    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    expect(readLedStep(world)).toBe(GuideStep.BuildBakery);
    expectPlateAndBookAgree(world);
    standWorkshopBuilt(yard, bakery.name);
    await settle(yard);
    expect(readLedStep(world)).toBe(GuideStep.Hire);
    expectPlateAndBookAgree(world);
}, 60_000);

it("holds Gather wood and stone until the bag holds both", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standChainAt(yard, GuideStep.Gather);
    await settle(yard);
    const { world } = yard.farm;
    give(yard, { [FarmItem.Wood]: 1 });
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.Gather);
    //  The marker leads to the stone the bag lacks.
    const target =
        findGoalPlace(world, yard.character, GuideStep.Gather) ??
        expect.unreachable("the gathering goal marks nothing");
    expect(
        target.get(GatherableTrait)?.item ?? target.get(DebrisTrait)?.kind,
    ).toBe(target.has(DebrisTrait) ? DebrisKind.Rock : FarmItem.Stone);
    give(yard, { [FarmItem.Stone]: 1 });
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.BuildMill);
}, 60_000);

/** Repairs `house` and gives its villager the job. */
const hireVillager = (house: VillageHouse) => async (yard: Farmyard) => {
    const villager =
        (await repairHouse(yard, house)) ??
        expect.unreachable(`${house} did not move in`);
    await settle(yard);
    await shakeWith(yard, villager, away);
};

/** The village's Route steps, each with the act its words name. */
const villageWalk: readonly RouteAct<Farmyard>[] = [
    { end: GuideStep.HireFarmhand, act: hireVillager(VillageHouse.Farmhand) },
    {
        end: GuideStep.HireWoodcutter,
        act: hireVillager(VillageHouse.Woodcutter),
    },
    {
        end: GuideStep.BuildVillageBakery,
        act: (yard) =>
            commitWrites(yard.farm, () =>
                standWorkshopBuilt(yard, villageBakery.name),
            ),
    },
    { end: GuideStep.HireBaker, act: hireVillager(VillageHouse.Baker) },
    {
        //  The cart's first unload, as its trip leaves it.
        end: GuideStep.CartRun,
        act: async (yard) => {
            keepHazelWorking(yard);
            await repairHouse(yard, VillageHouse.CartDriver);
            await commitWrites(yard.farm, () => {
                hireTobin(yard);
                setTrait(
                    requireAuthority(yard.farm.world),
                    yard.farm.world,
                    CartTrait,
                    { delivered: 1 },
                );
            });
        },
    },
    {
        //  The order handed over opens the harbour's road.
        end: GuideStep.FillOrder,
        act: (yard) =>
            commitWrites(yard.farm, () => openMap(yard, FarmMap.Harbour)),
    },
];

it("ticks each of the village's Route steps on its act, the plate and the book agreeing at each", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    holdBuildCosts(yard);
    standChainAt(yard, GuideStep.RepairFarmhand);
    await writePatchOpen(yard, woodlotPosition);
    await settle(yard);
    await playRoute(yard, villageWalk);
}, 120_000);

/** Writes the mine's milestones on `yard`, as the act that keeps them
 *  does. */
const markMilestones = (
    { farm }: Pick<Farmyard, "farm">,
    milestones: Partial<ReturnType<typeof readMilestones>>,
) =>
    setTrait(
        requireAuthority(farm.world),
        farm.world,
        MineMilestoneTrait,
        milestones,
    );

/** Keeps the mine's `door` open on `yard`. */
const keepDoorOpen = ({ farm }: Pick<Farmyard, "farm">, door: MineDoor) =>
    keepMouthOpen(requireAuthority(farm.world), farm.world, door);

/** The harbour's Route steps, then the mine's, each with the act its
 *  words name. */
const harbourWalk: readonly RouteAct<Yard>[] = [
    {
        end: GuideStep.BuildQuay,
        act: (yard) => commitWrites(yard.farm, () => buildQuay(yard)),
    },
    {
        end: GuideStep.LoadShip,
        act: async (yard) => {
            const { world } = yard.farm;
            setTimeOfDay(requireAuthority(world), shipRules.dockHour);
            stepUntil(
                yard.farm,
                () => isShipBerthed(world, requireQuay(yard)),
                { maxSeconds: 20 },
            );
            give(yard, { [FarmItem.Bread]: 1 });
            await standAt(yard, harbourPlaces.berthSide);
            press(yard, findBerth(yard));
            stepSeconds(yard.farm, 1);
        },
    },
    {
        end: GuideStep.OpenHill,
        act: (yard) => commitWrites(yard.farm, () => openHillSite(yard)),
    },
    {
        end: GuideStep.RepairCarter,
        act: async (yard) => {
            await hireHillVillager(yard, HillHouse.Stallkeeper);
            await hireHillVillager(yard, HillHouse.QuayHand);
            await repairHillHouse(yard, HillHouse.Carter);
        },
    },
    {
        end: GuideStep.BuildCraftStreet,
        act: (yard) => commitWrites(yard.farm, () => buildCraftStreet(yard)),
    },
    {
        end: GuideStep.ShipOnItsOwn,
        act: ({ farm }) =>
            commitWrites(farm, () =>
                setTrait(
                    requireAuthority(farm.world),
                    farm.world,
                    QuayHandLoadTrait,
                    { isShipLoadedByHand: true },
                ),
            ),
    },
    {
        end: GuideStep.MineCopper,
        act: (yard) =>
            commitWrites(yard.farm, () =>
                markMilestones(yard, { isMouthSeamMined: true }),
            ),
    },
    {
        end: GuideStep.MineWorkings,
        act: (yard) =>
            commitWrites(yard.farm, () => {
                keepDoorOpen(yard, MineDoor.Main);
                markMilestones(yard, {
                    firstSeams: { [MineRoom.Workings]: "seam" },
                });
            }),
    },
    {
        end: GuideStep.ForgeTool,
        act: (yard) => commitWrites(yard.farm, () => forgeEveryTool(yard)),
    },
    {
        end: GuideStep.CrossDrift,
        act: (yard) =>
            commitWrites(yard.farm, () => {
                keepDoorOpen(yard, MineDoor.West);
                markMilestones(yard, { isDriftCrossed: true });
            }),
    },
    {
        end: GuideStep.HireMiner,
        act: (yard) =>
            commitWrites(yard.farm, () =>
                markMilestones(yard, { isMinerHired: true }),
            ),
    },
    {
        end: GuideStep.CutVein,
        act: (yard) =>
            commitWrites(yard.farm, () => {
                openGalleryDoor(yard);
                markMilestones(yard, { isVeinCut: true });
            }),
    },
];

it("ticks each of the harbour's Route steps on its act, then each of the mine's, the plate and the book agreeing at each", async ({
    scene,
}) => {
    //  The bread day, before its ship docks at the quay to build.
    const yard = await openSavedHarbour(scene, null);
    setClock(yard, 3, 6.5);
    standChainAt(yard, GuideStep.MeetHarbour, [GuideMoment.Ship]);
    await settle(yard);
    await playRoute(yard, harbourWalk);
    expect(yard.farm.world.get(ForgedTrait)?.tools.length).toBeGreaterThan(0);
}, 180_000);

it("keeps the hill houses' step to do while a hill job stands vacant, before the craft street's build and after it, as the plate leads back to the hire", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    openHillSite(yard);
    const posy = await hireHillVillager(yard, HillHouse.Stallkeeper);
    const corin = await hireHillVillager(yard, HillHouse.QuayHand);
    await repairHillHouse(yard, HillHouse.Carter);
    standChainAt(yard, GuideStep.BuildCraftStreet);
    await settle(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    expectPlateAndBookAgree(world);
    removeTrait(authority, posy, JobTrait);
    await settle(yard);
    expect(readLedStep(world)).toBe(GuideStep.HireStallkeeper);
    expectPlateAndBookAgree(world);
    expect(readDone(world, GuideStep.RepairCarter)).not.toContain(true);

    addTrait(authority, posy, JobTrait);
    buildCraftStreet(yard);
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.ShipOnItsOwn);
    removeTrait(authority, corin, JobTrait);
    await settle(yard);
    expect(readLedStep(world)).toBe(GuideStep.HireQuayHand);
    expectPlateAndBookAgree(world);
    expect(readDone(world, GuideStep.RepairCarter)).not.toContain(true);
}, 120_000);

it("leads an early press on the hill's houses or Corin's own load to the hill's gate while it stands shut, then to Posy's house, and one on the craft street to its build", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    standChainAt(yard, GuideStep.OpenHill);
    await settle(yard);
    const { world } = yard.farm;
    //  The houses stand behind the gate's fence.
    for (const end of [GuideStep.ShipOnItsOwn, GuideStep.RepairCarter]) {
        await pressStep(yard, end);
        expect(readLedStep(world), `${end} pressed`).toBe(GuideStep.OpenHill);
        expectPlateAndBookAgree(world);
    }
    openHillSite(yard);
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.RepairStallkeeper);
    await pressStep(yard, GuideStep.BuildCraftStreet);
    expect(readLedStep(world)).toBe(GuideStep.BuildCraftStreet);
    expectPlateAndBookAgree(world);
    await pressStep(yard, GuideStep.ShipOnItsOwn);
    expect(readLedStep(world)).toBe(GuideStep.RepairStallkeeper);
    expectPlateAndBookAgree(world);
}, 120_000);

it("reads Corin's own load alike on the harbour's chapter and the mine road's card while the road waits on Posy", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    //  The road in stands open, so the shut mine's card lists its road.
    openMap(yard, FarmMap.Harbour);
    standChainAt(yard, GuideStep.ShipOnItsOwn);
    removeTrait(authority, yard.posy, JobTrait);
    await settle(yard);
    await pressStep(yard, GuideStep.ShipOnItsOwn);
    expect(readTrackedSpan(world)?.end).toBe(GuideStep.ShipOnItsOwn);
    setTrait(authority, world, QuayHandLoadTrait, {
        isShipLoadedByHand: true,
    });
    await settle(yard);
    expect(readDone(world, GuideStep.ShipOnItsOwn)).toEqual([true, true]);
    //  The plate's track ends with the book's row, though the road still
    //  waits on Posy.
    expect(readTrackedSpan(world)).toBeUndefined();
    expectPlateAndBookAgree(world);
}, 120_000);

it("reads a fresh farm's chapter to do before the player's character stands to read its goals", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standChainAt(yard, GuideStep.Sell);
    await settle(yard);
    const { world } = yard.farm;
    runInAct(() => destroy(requireAuthority(world), yard.character));
    expect(findPlayersCharacter(world)).toBeUndefined();
    expect(
        readRoute(world).find(({ map }) => map === FarmMap.Farm)?.state,
    ).toBe(RouteState.Now);
    expect(readDone(world, GuideStep.BuildMill)).toEqual([false]);
}, 60_000);

it("gives every Route step an act in a walk above", () => {
    expect(
        [...farmWalk, ...villageWalk, ...harbourWalk].map(({ end }) => end),
    ).toEqual(goalChapters.flatMap(({ pips }) => pips.map(({ end }) => end)));
});
