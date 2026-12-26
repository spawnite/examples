// @vitest-environment node
import { readGameSeconds, requireAuthority } from "@spawnite/engine/core";
import { expect } from "vitest";
import { RequestBoardTrait } from "../../src/kits/diorama-village";
import { BestOrderTrait, OrderKind } from "../../src/farm/bestOrder";
import {
    readOrderParts,
    readShownOrder,
} from "../../src/farm/guide/hud/GoalCard";
import {
    dogLines,
    readDogLine,
    readStepLine,
    type DogLineName,
} from "../../src/farm/dogLines";
import { GuideStep, guideSteps } from "../../src/farm/guide";
import {
    readGoalWords,
    readRequestWords,
    readShipOrderWords,
} from "../../src/farm/goalPlate";
import { FarmItem } from "../../src/farm/items";
import { farmRequests } from "../../src/farm/requests";
import { bakery, mill } from "../../src/farm/workshops";
import { findBoard, it, openFarm, standWorkshopBuilt } from "./farmyard";
import { standGuideAt } from "./guideYard";
import { openBuiltQuay } from "./harbourYard";
import { setTrait } from "../writes";
import { commitWrites } from "../runInAct";

//  The dog and the plate speak for one goal: each line's words match the
//  plate's title it stands beside.
const titleWords: Record<DogLineName, RegExp | null> = {
    comeAlong: null,
    axe: /axe/,
    oaks: /Chop/,
    bench: /Craft/,
    post: /Strike/,
    watchMe: null,
    stepBack: null,
    nowYou: null,
    dodged: null,
    road: /farm/,
    clear: /Clear/,
    hoe: /hoe/,
    dig: /Dig/,
    sow: /Plant/,
    water: /Water/,
    grow: /grow/,
    harvest: /Harvest/,
    sell: /Sell/,
    market: /market/,
    gather: /Gather/,
    build: /Build/,
    grind: /Grind/,
    bake: /Bake/,
    hire: /Hire/,
    meet: /Meet/,
    repair: /Repair/,
    open: /Open|Buy/,
    cart: /cart/,
    order: /^Fill .*order/,
    request: /^Fill .*request/,
    onward: /road/,
    ship: /ship/,
    wait: /ship/,
    forge: /Forge/,
    bridge: /bridge/,
    mine: /[Mm]ine/,
};

const expectBelongs = (line: DogLineName | null, title: string) => {
    if (line === null) return;
    const words = titleWords[line];
    expect(words, `"${dogLines[line]}" stands beside no plate`).not.toBe(null);
    expect(title, `"${dogLines[line]}" beside "${title}"`).toMatch(
        words ?? /$^/,
    );
};

it("barks for the goal the plate shows, on every step of the chain", () => {
    for (const step of guideSteps) {
        if (step === GuideStep.Done || step === GuideStep.BestOrder) continue;
        const { title } = readGoalWords(step, FarmItem.Wheat);
        expectBelongs(readStepLine(step, null), title);
    }
});

it("barks for the order the plate shows past the last chapter, here or on another map", () => {
    const [request] = farmRequests;
    if (!request) expect.unreachable("no request");
    const shown = [
        [OrderKind.Ship, readShipOrderWords(40)],
        [OrderKind.Ship, readShipOrderWords(40, "harbour")],
        [OrderKind.Ship, readShipOrderWords()],
        [OrderKind.Request, readRequestWords(request)],
        [OrderKind.Request, readRequestWords(request, "village")],
        [null, readGoalWords(GuideStep.BestOrder, FarmItem.Wheat)],
    ] as const;
    for (const [kind, { title }] of shown) {
        const line = readStepLine(GuideStep.BestOrder, kind);
        expect(line, title).not.toBe(null);
        expectBelongs(line, title);
    }
});

it("barks on the farm for the request the plate shows past the last chapter, and for the market with none", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    standWorkshopBuilt(yard, mill.name);
    standWorkshopBuilt(yard, bakery.name);
    const pin = (request: string | null) =>
        setTrait(requireAuthority(world), findBoard(yard), RequestBoardTrait, {
            slots: [
                {
                    request,
                    waitStartAtSeconds: request ? null : readGameSeconds(world),
                },
            ],
        });
    pin("wheat-bundle");
    await standGuideAt(yard, GuideStep.BestOrder);
    const request = readOrderParts(readShownOrder(world))?.words.title;
    expect(request).toMatch(/request/);
    expectBelongs(readDogLine(world), request ?? "");

    await commitWrites(yard.farm, () => {
        pin(null);
        setTrait(requireAuthority(world), world, BestOrderTrait, {
            held: null,
        });
    });
    expect(readShownOrder(world)).toBeNull();
    expect(readDogLine(world)).toBe("market");
}, 60_000);

it("barks at the harbour for the ship the plate shows past the last chapter", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: 3 });
    const { world } = yard.farm;
    await standGuideAt(yard, GuideStep.BestOrder);
    await commitWrites(yard.farm, () =>
        setTrait(requireAuthority(world), world, BestOrderTrait, {
            held: { kind: OrderKind.Ship, name: "loaves" },
        }),
    );
    const title =
        readOrderParts(readShownOrder(world))?.words.title ??
        expect.unreachable("no ship's order on the plate");
    expect(title).toMatch(/ship/);
    expectBelongs(readDogLine(world), title);
}, 60_000);
