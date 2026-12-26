// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    stepUntil,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import {
    findGuideWaypoint,
    findRestingRequest,
    GuideStep,
} from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { WateredTrait } from "../../src/farm/plot";
import { mill } from "../../src/farm/workshops";
import { millSidePosition } from "../../src/scenes/Farm";
import {
    findBoard,
    findWorkshop,
    give,
    it,
    openFarm,
    openMeadow,
    standWorkshopBuilt,
    press,
    standAt,
    swingSeconds,
} from "./farmyard";
import { settle, writePlot, pinBoard, standGuideAt } from "./guideYard";
import { setTrait } from "../writes";

it("rests the board's marker while it holds nothing to fill, calls while the bag covers a request, and leads a pinned request's lack to its source", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.FillRequests);
    const board = findBoard(yard);
    const waypoint = () => findGuideWaypoint(yard.farm.world);

    await pinBoard(yard, [null, null, null]);
    expect(waypoint()).toEqual({ entity: board, isResting: true });

    await pinBoard(yard, ["porridge-wheat", null, null]);
    expect(waypoint()).toEqual({ entity: yard.plot, need: FarmItem.Wheat });

    give(yard, { [FarmItem.Wheat]: 8 });
    await settle(yard);
    expect(waypoint()).toEqual({ entity: board });

    //  A lack nothing on the map gives: the farm's plots grow wheat alone.
    await pinBoard(yard, ["inn-cakes", null, null]);
    expect(waypoint()).toEqual({ entity: board, isResting: true });
}, 60_000);

it("rests the board's marker over the place of the closest request's first lack while nothing on the map gives it now", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.FillRequests);
    //  The only plot sown and watered for its stage: no wheat to be had.
    writePlot(yard, yard.plot, "seeded");
    addOrSetTrait(requireAuthority(yard.farm.world), yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    give(yard, { [FarmItem.Wheat]: 4 });
    //  Four of twelve, then four of eight: the second is closer.
    await pinBoard(yard, ["seed-wheat", "porridge-wheat", null]);

    expect(findGuideWaypoint(yard.farm.world)).toEqual({
        entity: yard.plot,
        isResting: true,
    });
    expect(findRestingRequest(yard.farm.world)?.name).toBe("porridge-wheat");

    //  Once wheat can be had, the board calls no more at rest.
    writePlot(yard, yard.plot, "ripe");
    expect(findRestingRequest(yard.farm.world)).toBeUndefined();
}, 60_000);

it("rests the board's marker over a working mill, and calls to it once its flour is ready", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, mill.name);
    await standGuideAt(yard, GuideStep.FillRequests);
    writePlot(yard, yard.plot, "seeded");
    addOrSetTrait(requireAuthority(yard.farm.world), yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    give(yard, { [FarmItem.Wheat]: mill.input.count });
    const site = findWorkshop(yard, mill.name);
    await standAt(yard, millSidePosition);
    stepSeconds(yard.farm, swingSeconds);
    press(yard, site);
    expect(site.get(WorkshopTrait)?.state).toBe("working");
    await pinBoard(yard, ["flour-sacks", null, null]);

    expect(findGuideWaypoint(yard.farm.world)).toEqual({
        entity: site,
        isResting: true,
    });
    expect(findRestingRequest(yard.farm.world)?.name).toBe("flour-sacks");

    setTrait(requireAuthority(yard.farm.world), site, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) - mill.seconds + 0.5,
    });
    stepUntil(yard.farm, () => site.get(WorkshopTrait)?.state === "ready", {
        maxSeconds: 2,
    });
    await settle(yard);
    expect(findGuideWaypoint(yard.farm.world)).toEqual({
        entity: site,
        need: FarmItem.Flour,
    });
}, 120_000);

it("leads a board's lack from any pinned request to the plot that gives it soonest", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.FillRequests);
    const meadow = await openMeadow(yard);
    writePlot(yard, yard.plot, "growing");
    writePlot(yard, meadow, "ripe");
    const waypoint = () => findGuideWaypoint(yard.farm.world);

    //  The first slot asks for flour, and no mill stands to grind it.
    await pinBoard(yard, ["flour-sacks", "porridge-wheat", null]);
    expect(waypoint()).toEqual({ entity: meadow, need: FarmItem.Wheat });
}, 60_000);

it("passes over a request whose crop is growing to the next one the mill can serve now", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, mill.name);
    await standGuideAt(yard, GuideStep.FillRequests);
    //  The only plot sown and watered for its stage: no wheat to be had.
    writePlot(yard, yard.plot, "seeded");
    addOrSetTrait(requireAuthority(yard.farm.world), yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    give(yard, { [FarmItem.Wheat]: 4 });
    await pinBoard(yard, ["porridge-wheat", "flour-sacks", null]);

    const site = findWorkshop(yard, mill.name);
    expect(findGuideWaypoint(yard.farm.world)).toEqual({
        entity: site,
        need: FarmItem.Flour,
    });

    //  A press there starts the flour.
    await standAt(yard, millSidePosition);
    stepSeconds(yard.farm, swingSeconds);
    press(yard, site);
    expect(site.get(WorkshopTrait)?.state).toBe("working");
}, 60_000);
