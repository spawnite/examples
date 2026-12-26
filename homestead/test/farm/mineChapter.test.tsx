import { expect } from "vitest";
import {
    InteractTrait,
    requireAuthority,
    stepSeconds,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import type { WritableWorld } from "@spawnite/engine/testing";
import { BuildStageTrait, readStageCost } from "../../src/kits/diorama-village";
import { mineMouths } from "../../src/maps/minePlaces";
import { forgeOffers } from "../../src/farm/craftStreet";
import {
    readGoalChapter,
    readWorldChapter,
    type ChapterFacts,
} from "../../src/farm/goalPlate";
import {
    findGuideTarget,
    GuideStep,
    GuideTrait,
    isSavingForMouth,
    readGuideStep,
    readShownGuideStep,
} from "../../src/farm/guide";
import { removeItem } from "@spawnite/engine/inventory";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import { MineMilestoneTrait } from "../../src/farm/mine";
import {
    findNodeRoom,
    findNodeSpot,
    DriftBridgeEndTrait,
} from "../../src/farm/mineInside";
import { MineDoor, MineRoom, roomDoors } from "../../src/farm/mineRooms";
import {
    driftBridge,
    driftStream,
    mineInsidePlaces,
    readRoomPoint,
} from "../../src/maps/mineInsidePlaces";
import {
    give,
    it,
    openMap,
    openResumedFarm,
    press,
    readRecord,
    standAt,
    swingSeconds,
} from "./farmyard";
import {
    followSwitch,
    openMine,
    openMouth,
    standing,
    walkIn,
    type MineYard,
} from "./mineYard";
import { ForgeTool, ForgedTrait } from "../../src/farm/forged";
import { findMouth, mouthRules } from "../../src/farm/mineDoors";
import { setTrait } from "../writes";

//  The mine's chapter on the goal plate: the first pip that is
//  built and unmet in order, a pip met out of order kept, the chapter
//  ending once Isla is hired last, and each step's target across the
//  mountainside and the rooms of the inside.

/** What the plate reads with the mine's road open and nothing else met. */
const opened: ChapterFacts = {
    isMillBuilt: true,
    isBakeryBuilt: true,
    isMineOpen: true,
};

/** The mine's chapter's milestones, each alone, by the pip it fills. */
const eachMilestone: readonly (readonly [number, ChapterFacts])[] = [
    [0, { ...opened, isMouthSeamMined: true }],
    [1, { ...opened, isWorkingsMined: true }],
    [3, { ...opened, isDriftCrossed: true }],
    [4, { ...opened, isMinerHired: true }],
    [5, { ...opened, isVeinCut: true }],
];

it("fills each pip from the milestone a save kept before its step existed, wherever the guide stood", () => {
    for (const step of [
        GuideStep.MineCopper,
        GuideStep.ForgeTool,
        GuideStep.BestOrder,
    ])
        for (const [pip, facts] of eachMilestone)
            expect(
                readGoalChapter(step, facts)?.pips,
                `${step}, pip ${pip + 1}`,
            ).toEqual([0, 1, 2, 3, 4, 5].map((index) => index === pip));
    //  A tool forged meets the first pip too, as the design's table says.
    expect(
        readGoalChapter(GuideStep.BestOrder, { ...opened, isAnyForged: true })
            ?.pips,
    ).toEqual([true, false, true, false, false, false]);
});

it("keeps a vein cut before Isla's hire, and ends the chapter once she is hired last", () => {
    const beforeHire: ChapterFacts = {
        ...opened,
        isMouthSeamMined: true,
        isWorkingsMined: true,
        isAnyForged: true,
        isDriftCrossed: true,
        isVeinCut: true,
    };
    expect(readGoalChapter(GuideStep.HireMiner, beforeHire)).toEqual({
        title: "Bring ore to the smith",
        pips: [true, true, true, true, false, true],
    });
    //  Her hire last: the plate drops the chapter for the best-paying
    //  order.
    expect(
        readGoalChapter(GuideStep.BestOrder, {
            ...beforeHire,
            isMinerHired: true,
        }),
    ).toBeNull();
});

it("hands the harbour's chapter on to the mine's past the walk up its road", () => {
    expect(readGoalChapter(GuideStep.TravelMine, opened)?.title).toBe(
        "Get the harbour running",
    );
    expect(readGoalChapter(GuideStep.MineCopper, opened)).toEqual({
        title: "Bring ore to the smith",
        pips: [false, false, false, false, false, false],
    });
});

/** The mine's milestones, as its trait keeps them. */
type MineMilestones = TraitRecord<typeof MineMilestoneTrait>;

/** Sets the mine's milestones on `world`. */
const markMilestones = (
    world: WritableWorld,
    milestones: Partial<MineMilestones>,
) => setTrait(requireAuthority(world), world, MineMilestoneTrait, milestones);

/** Takes down every stage of `door`'s mouth where the mountainside
 *  stands. */
function openSite(world: WritableWorld, door: MineDoor) {
    const mouth = findMouth(world, door);
    if (!mouth) throw new Error(`no ${door} mouth`);
    setTrait(requireAuthority(world), mouth, BuildStageTrait, {
        stage: mouthRules[door]?.buildStages ?? 0,
    });
}

/** `door`'s mouth's rules, which every door has once its room is built. */
function requireMouthRules(door: MineDoor) {
    const rules = mouthRules[door];
    if (!rules) throw new Error(`the ${door} mouth has no price`);
    return rules;
}

/** Gives the yard's player what `door`'s mouth asks, whole. */
function giveMouthCost(yard: MineYard, door: MineDoor) {
    const { cost } = requireMouthRules(door);
    give(yard, cost.items, cost.coins);
}

/** The road on the map that stands through `door`, toward `to`. */
const findDoorRoad = (world: World, door: MineDoor, to: FarmMap) =>
    world
        .query(RoadTrait)
        .find(
            (road: Entity) =>
                road.get(RoadTrait)?.door === door &&
                road.get(RoadTrait)?.to === to,
        );

/** Walks into `room` through its door and stands at its landing, where
 *  the crossing leaves the character in a test's scene switch. */
async function enterRoom(
    scene: Parameters<typeof openMine>[0],
    yard: MineYard,
    room: MineRoom,
) {
    const inside = await walkIn(scene, yard, roomDoors[room]);
    await standAt(inside, mineInsidePlaces.rooms[room].landing.position);
    return inside;
}

/** The drift's bridge's column on `row`, where a character stands. */
const atDrift = (row: number) =>
    standing(readRoomPoint(MineRoom.Drift, [driftBridge.column, row]));

/** The shown step, after a step of the world. */
function readShownAfterStep(yard: MineYard) {
    stepSeconds(yard.farm, 0.2);
    return readShownGuideStep(yard.farm.world);
}

it("leads a new save through the chapter in its pips' order, to each boarded mouth, a player ahead of the guide keeping what they met", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    const { world } = yard.farm;
    openMap(yard, FarmMap.Mine);
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.MineCopper,
    });
    //  Ahead of the guide: the gallery opened and its vein cut first.
    openSite(world, MineDoor.Ledge);
    markMilestones(world, { isVeinCut: true });
    expect(readShownAfterStep(yard)).toBe(GuideStep.MineCopper);
    expect(readWorldChapter(world)?.pips).toEqual([
        false,
        false,
        false,
        false,
        false,
        true,
    ]);

    markMilestones(world, { isMouthSeamMined: true });
    expect(readShownAfterStep(yard)).toBe(GuideStep.MineWorkings);
    //  Saving for the boarded mouth, a lesson may take the marker; with
    //  one board's cost held, the mouth keeps it, and once that board is
    //  paid, the next one's saving yields again.
    expect(isSavingForMouth(world, GuideStep.MineWorkings)).toBe(true);
    const main = findMouth(world, MineDoor.Main);
    const board = readStageCost(requireMouthRules(MineDoor.Main), 0);
    give(yard, board.items, board.coins);
    stepSeconds(yard.farm, 0.2);
    expect(isSavingForMouth(world, GuideStep.MineWorkings)).toBe(false);
    expect(findGuideTarget(world)).toBe(main);
    await standAt(yard, mineMouths[MineDoor.Main].end.position);
    expect(main?.get(InteractTrait)?.prompt).toMatch(/^Open the workings · /);
    expect(findMouth(world, MineDoor.West)?.get(InteractTrait)?.prompt).toMatch(
        /^Open the drift · /,
    );
    stepSeconds(yard.farm, swingSeconds);
    if (main) press(yard, main);
    stepSeconds(yard.farm, swingSeconds);
    expect(main?.get(BuildStageTrait)?.stage).toBe(1);
    expect(isSavingForMouth(world, GuideStep.MineWorkings)).toBe(true);
    giveMouthCost(yard, MineDoor.Main);
    expect(isSavingForMouth(world, GuideStep.MineWorkings)).toBe(false);
    //  Open, the main door's road into the workings.
    openSite(world, MineDoor.Main);
    stepSeconds(yard.farm, 0.2);
    expect(findGuideTarget(world)).toBe(
        findDoorRoad(world, MineDoor.Main, FarmMap.MineInside),
    );

    markMilestones(world, { firstSeams: { [MineRoom.Workings]: "seam" } });
    expect(readShownAfterStep(yard)).toBe(GuideStep.ForgeTool);

    setTrait(requireAuthority(world), world, ForgedTrait, {
        tools: [ForgeTool.Pickaxe],
    });
    expect(readShownAfterStep(yard)).toBe(GuideStep.CrossDrift);
    giveMouthCost(yard, MineDoor.West);
    expect(findGuideTarget(world)).toBe(findMouth(world, MineDoor.West));
    openSite(world, MineDoor.West);
    stepSeconds(yard.farm, 0.2);
    expect(findGuideTarget(world)).toBe(
        findDoorRoad(world, MineDoor.West, FarmMap.MineInside),
    );

    //  Isla's hire, from the mountainside the road into the workings,
    //  where she keeps her cart.
    markMilestones(world, { isDriftCrossed: true });
    expect(readShownAfterStep(yard)).toBe(GuideStep.HireMiner);
    expect(findGuideTarget(world)).toBe(
        findDoorRoad(world, MineDoor.Main, FarmMap.MineInside),
    );
    expect(readWorldChapter(world)).toEqual({
        title: "Bring ore to the smith",
        pips: [true, true, true, true, false, true],
    });

    //  The vein was cut first, so her hire, last, ends the chapter.
    markMilestones(world, { isMinerHired: true });
    expect(readShownAfterStep(yard)).toBe(GuideStep.BestOrder);
    expect(readWorldChapter(world)).toBeNull();
}, 120_000);

it("leads out of the room the player stands in toward a goal in another, through the mountainside, to the room's own place, and out to the forge", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    openMap(yard, FarmMap.Mine);
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step: GuideStep.MineCopper,
    });
    //  The main mouth by its stages alone, so its last press stands no
    //  one on its threshold.
    await openMouth(yard, MineDoor.West);
    openSite(yard.farm.world, MineDoor.Main);
    markMilestones(yard.farm.world, { isMouthSeamMined: true });

    //  In the drift, the workings' step leads out of it.
    const drift = await enterRoom(scene, yard, MineRoom.Drift);
    expect(readShownAfterStep(drift)).toBe(GuideStep.MineWorkings);
    expect(findGuideTarget(drift.farm.world)).toBe(
        findDoorRoad(drift.farm.world, MineDoor.West, FarmMap.Mine),
    );

    //  Out on the mountainside, the main door; in the workings, a seam.
    await standAt(drift, standing(mineInsidePlaces.rooms[MineRoom.Drift].door));
    const outside = await followSwitch(scene, drift);
    expect(findGuideTarget(outside.farm.world)).toBe(
        findDoorRoad(outside.farm.world, MineDoor.Main, FarmMap.MineInside),
    );
    const workings = await enterRoom(scene, outside, MineRoom.Workings);
    const { world } = workings.farm;
    stepSeconds(workings.farm, 0.2);
    const seam = findGuideTarget(world);
    const spot = seam && findNodeSpot(world, seam);
    expect(spot && findNodeRoom(spot)).toBe(MineRoom.Workings);

    //  The forge's step: a seam here while short of a tool's copper, and
    //  with it held, the way out toward the harbour's smith.
    markMilestones(world, { firstSeams: { [MineRoom.Workings]: "seam" } });
    expect(readShownAfterStep(workings)).toBe(GuideStep.ForgeTool);
    const ore = findGuideTarget(world);
    expect(ore && findNodeRoom(findNodeSpot(world, ore) ?? "")).toBe(
        MineRoom.Workings,
    );
    const offer = forgeOffers[ForgeTool.Pickaxe];
    give(workings, { [FarmItem.CopperOre]: offer.copperOre }, offer.coins);
    stepSeconds(workings.farm, 0.2);
    expect(findGuideTarget(world)).toBe(
        findDoorRoad(world, MineDoor.Main, FarmMap.Mine),
    );

    //  The drift's step, from the workings, leads out of them.
    setTrait(requireAuthority(world), world, ForgedTrait, {
        tools: [ForgeTool.Pickaxe],
    });
    expect(readShownAfterStep(workings)).toBe(GuideStep.CrossDrift);
    expect(findGuideTarget(world)).toBe(
        findDoorRoad(world, MineDoor.Main, FarmMap.Mine),
    );

    //  In the drift, the bridge's near end first, so the arrow never
    //  points over the stream, then from there its far end, where the
    //  crossing fills the pip.
    await standAt(
        workings,
        standing(mineInsidePlaces.rooms[MineRoom.Workings].door),
    );
    const back = await followSwitch(scene, workings);
    const across = await enterRoom(scene, back, MineRoom.Drift);
    const drifted = across.farm.world;
    stepSeconds(across.farm, 0.2);
    expect(findGuideTarget(drifted)?.get(DriftBridgeEndTrait)).toEqual({
        isFar: false,
    });
    await standAt(across, atDrift(driftStream.rows[1] + 1));
    stepSeconds(across.farm, 0.2);
    expect(findGuideTarget(drifted)?.get(DriftBridgeEndTrait)).toEqual({
        isFar: true,
    });
    await standAt(across, atDrift(driftBridge.farRow));
    //  Isla's hire, from the drift, leads out of it toward the workings.
    expect(readShownAfterStep(across)).toBe(GuideStep.HireMiner);
    expect(findGuideTarget(drifted)).toBe(
        findDoorRoad(drifted, MineDoor.West, FarmMap.Mine),
    );

    //  The forge's step in the drift, which has no copper, short of a
    //  tool's ore: out of the drift, never a seam behind the rock.
    setTrait(requireAuthority(drifted), drifted, ForgedTrait, { tools: [] });
    removeItem(requireAuthority(drifted), across.character, {
        item: FarmItem.CopperOre,
        count: offer.copperOre,
    });
    expect(readShownAfterStep(across)).toBe(GuideStep.ForgeTool);
    expect(findGuideTarget(drifted)).toBe(
        findDoorRoad(drifted, MineDoor.West, FarmMap.Mine),
    );
}, 240_000);

it("keeps each milestone through a save, a guide saved at a new step or at the best-paying order showing the first unmet step", async ({
    scene,
}) => {
    //  A guide the chain stood past the workings, at a new step or at the
    //  order before the rooms had steps, with a tool forged ahead of the
    //  workings: the milestones the save keeps beside the maps. The
    //  inside's own, the drift's, the vein's and Isla's hire, keep through
    //  a load in their rooms' and her job's tests.
    for (const saved of [GuideStep.CrossDrift, GuideStep.BestOrder]) {
        const yard = await openMine(scene);
        const { world } = yard.farm;
        openMap(yard, FarmMap.Mine);
        setTrait(requireAuthority(world), world, GuideTrait, { step: saved });
        markMilestones(world, { isMouthSeamMined: true });
        setTrait(requireAuthority(world), world, ForgedTrait, {
            tools: [ForgeTool.Pickaxe],
        });
        stepSeconds(yard.farm, 0.2);
        const record = readRecord(yard.session);
        await yard.farm.unmount();

        const loaded = await openResumedFarm(scene, record);
        const after = loaded.farm.world;
        stepSeconds(loaded.farm, 0.2);
        expect(readGuideStep(after), saved).toBe(saved);
        expect(readShownGuideStep(after), saved).toBe(GuideStep.MineWorkings);
        expect(readWorldChapter(after)?.pips, saved).toEqual([
            true,
            false,
            true,
            false,
            false,
            false,
        ]);
        await loaded.farm.unmount();
    }
}, 180_000);
