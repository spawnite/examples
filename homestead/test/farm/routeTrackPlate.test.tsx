// @vitest-environment jsdom
import { act, render, within } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { InventoryStore } from "@spawnite/engine/inventory";
import { BarnTrait } from "../../src/farm/barn";
import { farm } from "../../src/farm/farm.plugin";
import { FirstGuide } from "../../src/farm/FirstGuide";
import { findPipSpan, readGoalWords } from "../../src/farm/goalPlate";
import { GuideStep, GuideTrait, TrackedStepTrait } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import {
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { readRoute } from "../../src/farm/route";
import { VillageHouse } from "../../src/farm/houses";
import { woodlotPosition } from "../../src/farm/woodlot";
import {
    it,
    openFarm,
    openRoad,
    openVillage,
    repairHouse,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { OnPage } from "./onPage";

//  The HUD layer lives in the canvas; on this test's page each panel
//  draws in place, the goal's named by its place in the top left corner,
//  and the views draw nothing, while the scene keeps the engine's own.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use } = await import("react");
    const { OnPage } = await import("./onPage");
    const { topLeftOrder } = await import("../../src/farm/prompt");
    return {
        ...engine,
        Hud: (props: Pick<PanelProps, "children">) =>
            use(OnPage) ? <>{props.children}</> : <engine.Hud {...props} />,
        Views: (props: Pick<PanelProps, "children">) =>
            use(OnPage) ? null : <engine.Views {...props} />,
        Panel: (props: PanelProps) =>
            use(OnPage) ? (
                <section
                    aria-label={
                        props.order === topLeftOrder.goal ? "Goal" : undefined
                    }
                >
                    {props.children}
                </section>
            ) : (
                <engine.Panel {...props} />
            ),
    };
});

//  The village mounted in jsdom takes several seconds on a cold worker.
const timeout = 120_000;

/** The guide's plate on the page over `yard`'s world. */
function openPlate(yard: Farmyard) {
    const view = render(
        <OnPage value>
            <WorldProvider world={yard.farm.world}>
                <InventoryStore>
                    <FirstGuide />
                </InventoryStore>
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
    //  Read afresh: a lesson's plate and the chain's are two panels.
    return () => within(view.getByLabelText("Goal"));
}

/** Ends every lesson, so the chain's plate holds the corner. */
function endLessons({ farm }: Farmyard) {
    setTrait(requireAuthority(farm.world), farm.world, MomentsTrait, {
        due: [],
        done: [...guideMoments],
        crop: null,
    });
}

/** Steps the village and lets the page read it. */
async function settle({ farm }: Farmyard) {
    act(() => stepSeconds(farm, 0.1));
    await act(async () => undefined);
}

it(
    "names the step a pressed one waits on alone, and ticks the pressed one done before the chain's goal comes back",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const authority = requireAuthority(yard.farm.world);
        setTrait(authority, yard.farm.world, GuideTrait, {
            step: GuideStep.RepairFarmhand,
        });
        await settle(yard);
        const plate = openPlate(yard);

        writeCommand(authority, yard.player, {
            command: farm.commands.trackStep,
            payload: { step: GuideStep.HireWoodcutter },
        });
        await settle(yard);
        expect(
            plate().getByText("Repair the house by the woodlot"),
        ).toBeTruthy();
        expect(plate().queryByText("Then hire Alder")).toBeNull();

        //  Its steps met, the plate ticks it done.
        const span =
            findPipSpan(GuideStep.HireWoodcutter) ??
            expect.unreachable("Alder's hire spans no steps");
        setTrait(authority, yard.farm.world, TrackedStepTrait, {
            ...span,
            doneAtSeconds: readGameSeconds(yard.farm.world),
        });
        await settle(yard);
        expect(plate().getByText("Hire Alder")).toBeTruthy();
        expect(plate().getByText("✓")).toBeTruthy();
    },
);

it(
    "names what a tracked good waits on while no source gives it now",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        //  Milk waits on the village's road, open as a played farm's is.
        openRoad(yard);
        const authority = requireAuthority(yard.farm.world);
        const [barn] = yard.farm.world.query(BarnTrait);
        if (!barn) throw new Error("no barn on the village");
        setTrait(authority, barn, BarnTrait, { fed: true, eggs: 0, milk: 0 });
        writeCommand(authority, yard.player, {
            command: farm.commands.trackGood,
            payload: { item: FarmItem.Milk, until: 0 },
        });
        await settle(yard);
        const plate = openPlate(yard);

        expect(plate().getByText("Milk at dawn")).toBeTruthy();
    },
);

it(
    "shows the guide's goal as one mission, its title with no line under it and no steps, while the farm's road is shut",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        endLessons(yard);
        const authority = requireAuthority(yard.farm.world);
        setTrait(authority, yard.farm.world, GuideTrait, {
            step: GuideStep.BuildMill,
        });
        await settle(yard);
        const plate = openPlate(yard);
        await settle(yard);
        const words = readGoalWords(GuideStep.BuildMill, FarmItem.Wheat);

        expect(plate().getByText(words.title)).toBeTruthy();
        expect(plate().queryByText(words.gain)).toBeNull();
        expect(plate().queryByText("Build the bakery")).toBeNull();
    },
);

it(
    "after the guide, shows the farm road's first step not yet met as the mission, and nothing once the road opens",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        endLessons(yard);
        const authority = requireAuthority(yard.farm.world);
        setTrait(authority, yard.farm.world, GuideTrait, {
            step: GuideStep.Done,
        });
        await settle(yard);
        const plate = openPlate(yard);
        await settle(yard);

        expect(plate().getByText("Build the mill")).toBeTruthy();
        expect(plate().queryByText("Build the bakery")).toBeNull();
        //  The Route tab reads the same facts, so Hazel's hire waits too.
        const farmStop = readRoute(yard.farm.world).find(
            (stop) => stop.map === FarmMap.Farm,
        );
        expect(
            farmStop?.steps.find((step) => step.name === "Hire Hazel")?.isDone,
        ).toBe(false);

        openRoad(yard);
        await settle(yard);
        expect(plate).toThrow();
    },
);

it(
    "pictures a house to repair as a house, and names the woodlot with its picture while Alder's hire waits on it",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        endLessons(yard);
        setTrait(
            requireAuthority(yard.farm.world),
            yard.farm.world,
            GuideTrait,
            {
                step: GuideStep.HireWoodcutter,
            },
        );
        await settle(yard);
        const plate = openPlate(yard);
        await settle(yard);
        //  His house not yet whole, the guide stands at its repair.
        expect(
            plate().getByText("Repair the house by the woodlot"),
        ).toBeTruthy();
        expect(plate().getByRole("img", { name: "House" })).toBeTruthy();

        await repairHouse(yard, VillageHouse.Woodcutter);
        await settle(yard);
        expect(plate().getByText("Buy the woodlot")).toBeTruthy();
        expect(plate().getByRole("img", { name: "Woodlot" })).toBeTruthy();

        await writePatchOpen(yard, woodlotPosition);
        await settle(yard);
        expect(plate().getByText("Hire Alder")).toBeTruthy();
        expect(plate().getByRole("img", { name: "Alder" })).toBeTruthy();
    },
);

it(
    "follows a write between steps on the plate before the next step",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        setTrait(authority, world, GuideTrait, {
            step: GuideStep.RepairFarmhand,
        });
        setTrait(authority, world, MomentsTrait, {
            due: [],
            done: guideMoments.filter((moment) => moment !== GuideMoment.Inn),
            crop: null,
        });
        setTimeOfDay(authority, 21);
        await settle(yard);
        openPlate(yard);
        await settle(yard);
        const readWords = () =>
            document.querySelector('[aria-label="Goal"]')?.textContent;
        const lesson = readWords();

        endLessons(yard);
        await act(async () => undefined);
        const written = readWords();
        await settle(yard);

        expect(lesson).toMatch(/inn/i);
        expect(written).not.toBe(lesson);
        expect(written).toBe(readWords());
    },
);
