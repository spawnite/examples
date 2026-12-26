// @vitest-environment node
import { expect, vi } from "vitest";
import {
    readLocalCharacter,
    requireAuthority,
    stepSeconds,
    TransformTrait,
    type MountedScene,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    settleHeadlessScene,
    test,
    type Scene,
} from "@spawnite/engine/testing";
import {
    loadSeed,
    readSeedActions,
    Seed,
    seedRules,
    type SeedDriver,
} from "../../src/devtools/seeds";
import { isSwordCrafted } from "../../src/farm/benchWeapons";
import { CartTrait, isHazelWorking } from "../../src/farm/cart";
import { ForgedTrait, ForgeTool } from "../../src/farm/forged";
import {
    GuideStep,
    GuideTrait,
    isStepReached,
    readGuideStep,
    readShownGuideStep,
} from "../../src/farm/guide";
import { isHoeTaken } from "../../src/farm/hoe";
import { isVillageJobHeld, VillagerJob } from "../../src/farm/jobs";
import { readKeptMap } from "../../src/farm/keptLand";
import {
    FarmMap,
    FarmMapTrait,
    findNextMap,
    isMapOpen,
    requireRoad,
} from "../../src/farm/maps";
import { MomentsTrait } from "../../src/farm/momentState";
import {
    isDriftCrossed,
    isMinerHired,
    isMouthSeamMined,
    isVeinCut,
    isWorkingsMined,
} from "../../src/farm/mine";
import { MineDoor } from "../../src/farm/mineRooms";
import { isShipLoadedByHand } from "../../src/farm/mineRoad";
import { readPostTraining } from "../../src/farm/postTraining";
import { Glade } from "../../src/scenes/Glade";
import { game } from "../../src/game";
import { loadFarmWorld, mapScenes } from "../farm/farmyard";
import { untilCommitted } from "../runInAct";

const it = test.extend("plugins", () => game.plugins);

/** What a player holds on reaching each seed's map, read from the world
 *  on any later map, so seed N shows it holds seed N-1's. */
const seedFacts: Record<Seed, (world: World) => boolean> = {
    [Seed.Glade]: () => true,
    [Seed.Farm]: (world) =>
        isSwordCrafted(world) &&
        readPostTraining(world).isComboLanded &&
        isStepReached(readGuideStep(world), GuideStep.ClearLane),
    [Seed.Village]: (world) =>
        isHoeTaken(world) &&
        isHazelWorking(world) &&
        isMapOpen(world, FarmMap.Village) &&
        isStepReached(readGuideStep(world), GuideStep.MeetElder),
    [Seed.Harbour]: (world) =>
        !!world.get(CartTrait)?.isHired &&
        villageJobs.every((job) => isVillageJobHeld(world, job)) &&
        isMapOpen(world, FarmMap.Harbour) &&
        isStepReached(readGuideStep(world), GuideStep.MeetHarbour),
    [Seed.Mine]: (world) =>
        isShipLoadedByHand(world) &&
        isMapOpen(world, FarmMap.Mine) &&
        isStepReached(readGuideStep(world), GuideStep.MineCopper),
    [Seed.Workings]: (world) =>
        isMapOpen(world, FarmMap.MineInside) && isMouthSeamMined(world),
    [Seed.BuiltFarm]: (world) =>
        isWorkingsMined(world) &&
        isDriftCrossed(world) &&
        isMinerHired(world) &&
        !!readKeptMap(world, FarmMap.MineInside)?.jobs[VillagerJob.Mine]
            ?.working &&
        isVeinCut(world) &&
        Object.values(ForgeTool).every((tool) =>
            world.get(ForgedTrait)?.tools.includes(tool),
        ),
};

/** The village's three jobs, each held from the harbour's seed on. */
const villageJobs = [
    VillagerJob.Fields,
    VillagerJob.Woodlot,
    VillagerJob.Bakery,
];

/** The goal the guide shows on arriving at each mine seed's map. */
const shownGoals: Partial<Record<Seed, GuideStep>> = {
    [Seed.Mine]: GuideStep.MineCopper,
    [Seed.Workings]: GuideStep.MineWorkings,
    [Seed.BuiltFarm]: GuideStep.BestOrder,
};

/** The road each seed arrives by, whose end it stands at: the map it
 *  comes from and, into the mine, the door. */
const arrivedBy: Partial<Record<Seed, [FarmMap, MineDoor?]>> = {
    [Seed.Farm]: [FarmMap.Glade],
    [Seed.Village]: [FarmMap.Farm],
    [Seed.Harbour]: [FarmMap.Village],
    [Seed.Mine]: [FarmMap.Harbour],
    [Seed.Workings]: [FarmMap.Mine, MineDoor.Main],
    [Seed.BuiltFarm]: [
        findNextMap(FarmMap.Farm, FarmMap.MineInside) ??
            expect.unreachable("no road from the farm toward the mine"),
    ],
};

/** A new farm on the glade, as a page opens one, and the driver that
 *  mounts each map's scene as the page's switch would. */
async function openSeedWorld(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    let mounted: MountedScene = await scene(Glade, world, {
        name: FarmMap.Glade,
    });
    stepSeconds(mounted, 0.5);
    await untilCommitted(mounted);
    const settle = () =>
        settleHeadlessScene(mounted, () => {
            stepSeconds(mounted, 0.5);
        });
    const driver: SeedDriver = {
        settle,
        showMap: async (map) => {
            await mounted.unmount();
            mounted = await scene(mapScenes[map], world, { name: map });
            await settle();
        },
    };
    const context = createDevtoolsActionContext(world, { authority });
    return { world, driver, context };
}

/** Loads a seed as a page does, with React's act flag off: a seed writes,
 *  steps and waits in turns of its own, which no one act can hold, and its
 *  driver settles the scene after each. */
async function playSeed(...given: Parameters<typeof loadSeed>) {
    const flag = "IS_REACT_ACT_ENVIRONMENT";
    const was: unknown = Reflect.get(globalThis, flag);
    Reflect.set(globalThis, flag, false);
    try {
        await loadSeed(...given);
    } finally {
        Reflect.set(globalThis, flag, was);
    }
}

it.for(seedRules.map(({ seed }) => seed))(
    "loads the %s seed on a new farm, holding every seed before it",
    { timeout: 240_000 },
    async (seed, { scene }) => {
        const { world, driver, context } = await openSeedWorld(scene);
        const rule = seedRules.find((each) => each.seed === seed);
        if (!rule) throw new Error(`no ${seed} seed`);

        await playSeed(context, seed, driver);

        expect(world.get(FarmMapTrait)).toMatchObject({
            map: rule.map,
            requested: null,
        });
        const earlier = seedRules.slice(0, seedRules.indexOf(rule) + 1);
        for (const { seed: each } of earlier)
            expect({ seed: each, holds: seedFacts[each](world) }).toEqual({
                seed: each,
                holds: true,
            });
        //  No road's cheer follows the player onto the seed's map.
        expect(world.get(GuideTrait)?.cheerTo).toBeNull();
        const goal = shownGoals[seed];
        if (goal) expect(readShownGuideStep(world)).toBe(goal);
        const due = world.get(MomentsTrait)?.due ?? [];
        const taught = earlier.slice(0, -1).flatMap((each) => each.taught);
        expect(due.filter((moment) => taught.includes(moment))).toEqual([]);
        const road = arrivedBy[seed];
        if (road) {
            const [from, door] = road;
            const [x, , z] = requireRoad(rule.map, from, door).end.position;
            const at =
                readLocalCharacter(world)?.get(TransformTrait)?.position ??
                expect.unreachable("no character");
            expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(2);
        }
    },
);

it("replaces the farm it loads over, so an earlier seed after a later one stands as its own", async ({
    scene,
}) => {
    const { world, driver, context } = await openSeedWorld(scene);
    await playSeed(context, Seed.Village, driver);

    await playSeed(context, Seed.Farm, driver);

    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Farm);
    expect(isMapOpen(world, FarmMap.Village)).toBe(false);
    expect(isHoeTaken(world)).toBe(false);
}, 120_000);

it("offers the Start at steps on a development page alone, never on a built one", () => {
    expect(readSeedActions().map((action) => action.name)).toEqual(
        seedRules.map((rule) => rule.name),
    );
    vi.stubEnv("DEV", false);
    try {
        expect(readSeedActions()).toEqual([]);
    } finally {
        vi.unstubAllEnvs();
    }
});
