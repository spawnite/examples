import { act } from "react";
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
    WorkshopMachine,
} from "../../src/kits/diorama-village";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { BarnTrait, barnRules } from "../../src/farm/barn";
import { farmGatherables } from "../../src/farm/gathering";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { orchardRules, OrchardTrait } from "../../src/farm/orchard";
import { PlotTrait } from "../../src/farm/plot";
import { restoreLandPart, type SavedLand } from "../../src/farm/save";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { mill } from "../../src/farm/workshops";
import { millSidePosition } from "../../src/scenes/Farm";
import { Village, villagePlotPosition } from "../../src/scenes/Village";
import {
    build,
    farmRoadPosition,
    findAt,
    findDoor,
    findLandOwner,
    findWorkshop,
    give,
    it,
    leaveEarlier,
    openResumedFarm,
    openSavedFarm,
    press,
    readPosition,
    readRecord,
    requireGatherable,
    ripeSeconds,
    sow,
    standAt,
    standAtDoorAt,
    swingSeconds,
    travel,
    villageRoadPosition,
} from "./farmyard";
import { standingSpot, sowVillagePlot } from "./mapsYard";
import { runInAct } from "../runInAct";
import { setTrait } from "../writes";

//  A map left behind runs on by the time away when the player comes back
//  to it, and its card shows what ran.

it("runs the farm on by the time away when the player comes back, and shows what ran", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const { world } = first.farm;
    const authority = requireAuthority(world);
    await sow(first);
    await build(first, mill, millSidePosition);
    give(first, { [FarmItem.Wheat]: mill.input.count });
    stepSeconds(first.farm, swingSeconds);
    press(first, findWorkshop(first, mill.name));
    expect(WorkshopMachine.read(findWorkshop(first, mill.name)).value).toBe(
        "working",
    );
    const oak = requireGatherable(first, GatherableKind.Tree);
    setTrait(authority, oak, GatherableTrait, {
        state: "depleted",
        waitStartAtSeconds: readGameSeconds(world),
    });
    //  Leave in the evening, so a day away passes a dawn.
    setTimeOfDay(authority, 19);

    const village = await travel(scene, first, farmRoadPosition);
    //  The night passes on the village, and the farm's day turns at its
    //  dawn.
    setTimeOfDay(requireAuthority(world), 7);
    stepSeconds(village.farm, 0.1);
    expect(world.get(FarmCalendarTrait)?.day).toBe(1);
    //  Past every wait the farm holds, with a minute to spare.
    const { depletedSeconds, regrowSeconds } =
        farmGatherables[GatherableKind.Tree];
    const away =
        ripeSeconds + mill.seconds + depletedSeconds + regrowSeconds + 60;
    leaveEarlier(village, FarmMap.Farm, away);
    const back = await travel(scene, village, villageRoadPosition);

    expect(back.plot.get(PlotTrait)?.state).toBe("ripe");
    expect(WorkshopMachine.read(findWorkshop(back, mill.name)).value).toBe(
        "ready",
    );
    expect(
        GatherableMachine.read(requireGatherable(back, GatherableKind.Tree))
            .value,
    ).toBe("whole");
    const report = back.farm.world.get(ArrivalReportTrait);
    expect(report?.map).toBe(FarmMap.Farm);
    expect(report?.run.ripened).toEqual({ [FarmItem.Wheat]: 1 });
    expect(report?.run.made[FarmItem.Flour]).toBeGreaterThan(0);
    expect(report?.run.regrown[GatherableKind.Tree]).toBeGreaterThan(0);
    //  A development build mounts the plot twice, and the card counts it
    //  once.
    runInAct(() => restoreLandPart(requireAuthority(world), world, back.plot));
    expect(back.farm.world.get(ArrivalReportTrait)?.run.ripened).toEqual({
        [FarmItem.Wheat]: 1,
    });
}, 120_000);

it("runs the village's orchard and barn on by the time away when the player comes back", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    const { world } = village.farm;
    const authority = requireAuthority(world);
    const [tree] = world.query(OrchardTrait);
    if (!tree) throw new Error("no orchard tree on the village");
    setTrait(authority, tree, OrchardTrait, {
        fruit: 0,
        bareAtSeconds: readGameSeconds(world),
    });
    for (const barn of world.query(BarnTrait))
        setTrait(authority, barn, BarnTrait, { fed: true, eggs: 0, milk: 0 });
    //  Leave in the evening, so a day away passes a dawn.
    setTimeOfDay(authority, 19);

    const home = await travel(scene, village, villageRoadPosition);
    setTimeOfDay(requireAuthority(world), 7);
    stepSeconds(home.farm, 0.1);
    expect(world.get(FarmCalendarTrait)?.day).toBe(1);
    leaveEarlier(home, FarmMap.Village, orchardRules.regrowSeconds + 60);
    const back = await travel(scene, home, farmRoadPosition);

    const [backTree] = back.farm.world.query(OrchardTrait);
    expect(backTree?.get(OrchardTrait)?.fruit).toBe(orchardRules.fruit);
    const [barn] = back.farm.world.query(BarnTrait);
    expect(barn?.get(BarnTrait)).toMatchObject({
        eggs: barnRules.eggs,
        milk: barnRules.milk,
    });
    const report = back.farm.world.get(ArrivalReportTrait);
    expect(report?.map).toBe(FarmMap.Village);
    expect(report?.run.fruit).not.toEqual({});
    expect(report?.run.laid).toEqual({
        [FarmItem.Egg]: barnRules.eggs,
        [FarmItem.Milk]: barnRules.milk,
    });
}, 120_000);

it("shows no card for a map that ran nothing while the player was away", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);

    const back = await travel(scene, village, villageRoadPosition);

    expect(back.farm.world.get(ArrivalReportTrait)?.map).toBeNull();
}, 60_000);

it("counts a night slept on the farm toward the village's time away", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    await sowVillagePlot(village);
    const home = await travel(scene, village, villageRoadPosition);
    await standAtDoorAt(home, 21);
    press(home, findDoor(home));
    stepSeconds(home.farm, 6);
    await act(async () => undefined);

    const there = await travel(scene, home, farmRoadPosition);

    //  A night of the day clock outruns a crop's seconds.
    expect(there.plot.get(PlotTrait)?.state).toBe("ripe");
}, 120_000);

it("lays no egg on a load the same day the barn was fed", async ({ scene }) => {
    const first = await openSavedFarm(scene, null, Village);
    const { world } = first.farm;
    //  A day turned, so a record that kept the first leave day would read
    //  a dawn missed.
    setTrait(requireAuthority(world), world, FarmCalendarTrait, { day: 1 });
    for (const barn of world.query(BarnTrait))
        setTrait(requireAuthority(world), barn, BarnTrait, { fed: true });

    const loaded = await openSavedFarm(
        scene,
        readRecord(first.session),
        Village,
    );

    const [barn] = loaded.farm.world.query(BarnTrait);
    expect(barn?.get(BarnTrait)).toMatchObject({ fed: true, eggs: 0 });
}, 90_000);

it("loads a save read on the village on the village, the farm run on by the time away as the player walks home", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await sow(first);
    const village = await travel(scene, first, farmRoadPosition);
    await sowVillagePlot(village);
    await standAt(village, standingSpot);
    leaveEarlier(village, FarmMap.Farm, ripeSeconds + 1);
    const record = readRecord(first.session);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await village.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.map).toBe(FarmMap.Village);
    expect(land.maps[FarmMap.Village]?.awaySeconds).toBe(0);
    expect(land.maps[FarmMap.Farm]?.awaySeconds).toBeGreaterThan(ripeSeconds);

    const loaded = await openResumedFarm(scene, record);

    expect(loaded.map).toBe(FarmMap.Village);
    const { farm: there, character, player } = loaded;
    const { world } = there;
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Village,
        requested: null,
    });
    const plot = findAt(there, PlotTrait, villagePlotPosition);
    if (!plot) throw new Error("no village plot");
    expect(readPosition(character).x).toBeCloseTo(standingSpot[0], 1);
    expect(readPosition(character).z).toBeCloseTo(standingSpot[2], 1);
    expect(plot.get(PlotTrait)?.state).not.toBe("tilled");
    expect(world.get(ArrivalReportTrait)?.map).toBeNull();
    const home = await travel(
        scene,
        { farm: there, character, player, plot },
        villageRoadPosition,
    );
    expect(home.plot.get(PlotTrait)?.state).toBe("ripe");
    expect(home.farm.world.get(ArrivalReportTrait)?.run.ripened).toEqual({
        [FarmItem.Wheat]: 1,
    });
}, 120_000);
