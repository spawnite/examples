// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { countItem, InventoryStore } from "@spawnite/engine/inventory";
import { stepSeconds, type Entity } from "@spawnite/engine/core";
import { hearStreamedEvent, readHeldEvents } from "@spawnite/engine/testing";
import {
    BuildStageRefusedEvent,
    BuildStageTrait,
    readNextStageCost,
    readStageCost,
} from "../../src/kits/diorama-village";
import { mill } from "../../src/farm/workshops";
import { millSidePosition } from "../../src/scenes/Farm";
import { BuiltFace, PromptFace, StageFace } from "../../src/farm/PricedPrompt";
import { readCount } from "../../src/farm/countLooks";
import {
    HouseRepairTrait,
    houseRules,
    VillageHouse,
} from "../../src/farm/houses";
import { FarmItem, isFarmItem } from "../../src/farm/items";
import { coinName } from "../../src/farm/Pickups";
import {
    findWorkshop,
    give,
    it,
    openFarm,
    openSavedHarbour,
    openVillage,
    press,
    readCoins,
    standAt,
    standWorkshopBuilt,
    swingSeconds,
    watchAnimations,
    type Farmyard,
} from "./farmyard";
import type { Scene } from "@spawnite/engine/testing";

//  A staged build's prompt is the one place its next press's cost shows:
//  the coins and every item the stage takes, at the press, so no card of
//  the build's whole cost stands apart from it.

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** `site`'s prompt face drawn, with its word. */
function renderFace(yard: Yard, site: Entity) {
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <InventoryStore>
                <StageFace word="Build" site={site} />
            </InventoryStore>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** The count drawn beside the picture named `label`. */
const readCountBeside = (label: string) =>
    screen.getByAltText(label).nextElementSibling?.textContent;

/** The lines of the face whose word is `word`, top to bottom: none where
 *  they stand side by side rather than in a column. */
function readLines(word: string) {
    const face = screen.getByText(word).parentElement;
    return face?.classList.contains("flex-col") ? [...face.children] : [];
}

/** What the face reads for a held count over its need: the need alone
 *  once covered, the held over it while short. */
const readExpected = (held: number, need: number) =>
    held < need ? `${held}/${need}` : `${need}`;

/** Each unbuilt staged build on the scene, with its next stage's share. */
const findSites = ({ farm }: Yard) =>
    [...farm.world.query(BuildStageTrait)].flatMap((site) => {
        const cost = readNextStageCost(site);
        return cost ? [{ site, cost }] : [];
    });

/** A map's yard, with the player and the character the faces read. */
type Yard = Pick<Farmyard, "farm" | "character" | "player">;

it.for([
    ["farm", openFarm],
    ["village", openVillage],
    ["harbour", (scene: Scene) => openSavedHarbour(scene, null)],
] as const)(
    "draws every coin and item of the next stage at the %s's priced presses",
    { timeout },
    async ([, open], { scene }) => {
        const yard: Yard = await open(scene);
        give(yard, { [FarmItem.Wood]: 1 });
        const sites = findSites(yard);
        expect(sites.length).toBeGreaterThan(0);
        for (const { site, cost } of sites) {
            const view = renderFace(yard, site);
            if (cost.coins > 0)
                expect(readCountBeside(readCount(coinName).label)).toBe(
                    readExpected(readCoins(yard), cost.coins),
                );
            for (const [item, need] of Object.entries(cost.items)) {
                if (!isFarmItem(item)) throw new Error(`no look for ${item}`);
                expect(readCountBeside(readCount(item).label)).toBe(
                    readExpected(countItem(yard.character, item), need),
                );
            }
            //  The key and the word on the first line, every count on the
            //  line under it.
            const lines = readLines("Build");
            expect(lines).toHaveLength(2);
            expect(lines[0]?.querySelector("img")).toBeNull();
            expect(lines[1]?.querySelectorAll("img")).toHaveLength(
                (cost.coins > 0 ? 1 : 0) + Object.keys(cost.items).length,
            );
            //  A build of several stages names the one this cost pays on
            //  the cost's line, so the book's whole price and the plate's
            //  share read as one.
            const build = site.get(BuildStageTrait);
            const line = lines[1];
            if (build && build.buildStages > 1 && line instanceof HTMLElement)
                expect(
                    within(line).getByText(
                        `${build.stage + 1} of ${build.buildStages}`,
                    ),
                ).toBeTruthy();
            view.unmount();
        }
    },
);

it(
    "moves the plate to the next stage and its share as a payment lands",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, mill.cost.items, mill.cost.coins);
        await standAt(yard, millSidePosition);
        const site = findWorkshop(yard, mill.name);
        renderFace(yard, site);
        const stages = mill.buildStages ?? 1;
        expect(screen.getByText(`1 of ${stages}`)).toBeTruthy();

        stepSeconds(yard.farm, swingSeconds);
        act(() => press(yard, site));

        expect(screen.getByText(`2 of ${stages}`)).toBeTruthy();
        //  The share's goods, which differ stage to stage where its coins
        //  do not.
        const [first, next] = [0, 1].map((stage) =>
            Object.keys(readStageCost(mill, stage).items).filter(isFarmItem),
        );
        expect(first).not.toEqual(next);
        for (const item of next ?? [])
            expect(screen.queryByAltText(readCount(item).label)).not.toBeNull();
        for (const item of first ?? [])
            if (!next?.includes(item))
                expect(screen.queryByAltText(readCount(item).label)).toBeNull();
    },
);

//  A batch at work takes no press until it is done, so its plate names
//  the batch with no key over it, as a plate stands only where a press
//  works.
it(
    "shows no key on a workshop's plate while its batch works",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        standWorkshopBuilt(yard, mill.name);
        give(yard, { [FarmItem.Wheat]: 2 });
        await standAt(yard, millSidePosition);
        const site = findWorkshop(yard, mill.name);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <BuiltFace word="Grind" site={site} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const idle = view.container.textContent;

        stepSeconds(yard.farm, swingSeconds);
        act(() => press(yard, site));

        expect({ idle, working: view.container.textContent }).toEqual({
            idle: "EGrind",
            working: "Grind",
        });
    },
);

it(
    "draws a priced face's coins under its word, and a face with no price on one line",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <PromptFace word="Buy" price={5} />
                <PromptFace word="Load" />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const [first, second] = readLines("Buy");
        expect(first?.querySelector("img")).toBeNull();
        expect(
            second?.contains(screen.getByAltText(readCount(coinName).label)),
        ).toBe(true);
        expect(readLines("Load")).toHaveLength(1);
    },
);

it(
    "names and pulses each item a refused repair lacks, at its prompt, and not one it holds",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const animate = watchAnimations();
        const house = yard.farm.world
            .query(HouseRepairTrait)
            .find(
                (site) =>
                    site.get(HouseRepairTrait)?.house === VillageHouse.Farmhand,
            );
        if (!house) throw new Error("no farmhand house on the village");
        const share = readNextStageCost(house);
        if (!share) throw new Error("the farmhand house stands built");
        //  Every coin and all the stone, and no wood.
        give(
            yard,
            { [FarmItem.Stone]: share.items[FarmItem.Stone] ?? 0 },
            share.coins,
        );
        renderFace(yard, house);
        const [x, y, z] = houseRules[VillageHouse.Farmhand].position;
        await standAt(yard, [
            x,
            y + 0.5,
            z + houseRules[VillageHouse.Farmhand].depth / 2 + 1,
        ]);
        animate.mockClear();

        stepSeconds(yard.farm, swingSeconds);
        press(yard, house);
        //  The room's refusal, as its stream brings it to the page.
        const [refused] = readHeldEvents(
            yard.farm.world,
            BuildStageRefusedEvent,
        );
        if (!refused) throw new Error("the short press was not refused");
        act(() =>
            hearStreamedEvent(
                yard.farm.world,
                BuildStageRefusedEvent,
                refused,
                {
                    entity: house,
                },
            ),
        );

        //  `animate` is only ever called on an element, which the mock's
        //  untyped contexts cannot say.
        const pulsed = (animate.mock.contexts as Element[]).filter(
            (element) =>
                !element.contains(
                    screen.getByAltText(readCount(coinName).label),
                ),
        );
        const wood = screen.getByAltText(readCount(FarmItem.Wood).label);
        const stone = screen.getByAltText(readCount(FarmItem.Stone).label);
        expect(pulsed.some((element) => element.contains(wood))).toBe(true);
        expect(pulsed.some((element) => element.contains(stone))).toBe(false);
        //  What it lacks, for the moment after the refusal, motion or not.
        expect(readCountBeside(readCount(FarmItem.Wood).label)).toBe(
            `${refused.items[FarmItem.Wood]} more`,
        );
        expect(readCountBeside(readCount(FarmItem.Stone).label)).toBe(
            `${share.items[FarmItem.Stone]}`,
        );
        //  A count held is ticked, so its need is not read as a lack, and a
        //  count lacked is not.
        const isTicked = (picture: HTMLElement) =>
            picture.parentElement?.querySelector('[aria-label="Enough"]') !==
            null;
        expect(isTicked(stone)).toBe(true);
        expect(isTicked(wood)).toBe(false);
    },
);
