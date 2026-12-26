// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    InteractChoiceTrait,
    requireAuthority,
    stepSeconds,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { CropChoice, FarmCrop } from "../../src/farm/crops";
import { readStakeCrop } from "../../src/farm/fieldsJob";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { CropPicker } from "../../src/farm/CropSign";
import {
    CropSignTrait,
    PlotCropChoiceTrait,
    PlotTrait,
} from "../../src/farm/plot";
import { openVillageAsking } from "./fieldsYard";
import { takeUpPad } from "./pad";
import {
    chooseCrop,
    growRipe,
    it,
    openFarm,
    openVillage,
    press,
    pressFromPath,
    readPlot,
    readPosition,
    sow,
    standAt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { commitWrites, untilCommitted } from "../runInAct";

//  A plot's crop at the stake on its soil: a sign on each village plot
//  whose press moves the crop on, and a picker that grows out of it while
//  the player stands there, which a tap or a key chooses from. The
//  picker stands in the world; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The village mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** The sign of the yard's first plot. */
function requireSign({ farm, plot }: Farmyard) {
    const sign = [...farm.world.query(CropSignTrait)].find(
        (entity) => entity.get(CropSignTrait)?.plot === plot,
    );
    if (!sign) throw new Error("the first plot has no sign");
    return sign;
}

/** Stands on the path by the plot's corner at `sign`'s stake, where its
 *  press is the one the room chooses. */
async function standAtSign(yard: Farmyard, sign: Entity) {
    const at = readPosition(sign);
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x: at.x + 1.1, y: at.y + 1.5, z: at.z + 0.45 },
        keepVelocity: false,
    });
    stepSeconds(yard.farm, 0.3);
    //  The picker opens as the step commits.
    await commitWrites(yard.farm, () => undefined);
}

/** The picker of `sign` drawn, its keys heard. */
function renderPicker(yard: Farmyard, sign: Entity) {
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <CropPicker sign={sign} plot={yard.plot} />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
}

/** One press of `code`, then a step for the command it sent. */
async function pressKey(yard: Farmyard, code: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
    });
    stepSeconds(yard.farm, 0.05);
    await untilCommitted(yard.farm);
    await act(async () => undefined);
}

/** One tap of the button named `name`, then a step for its command. */
async function tap(yard: Farmyard, name: string | RegExp) {
    await untilCommitted(yard.farm);
    fireEvent.click(screen.getByRole("button", { name }));
    stepSeconds(yard.farm, 0.05);
    await untilCommitted(yard.farm);
    await act(async () => undefined);
}

const readChoice = (plot: Entity) => plot.get(PlotCropChoiceTrait)?.choice;

/** Stands on the grass half a metre out from the yard's first plot's
 *  corner by its stake, east and south. */
async function standAtCorner(yard: Farmyard) {
    const { x, y, z } = readPosition(yard.plot);
    const { columns, rows } = yard.plot.get(PlotTrait) ?? {
        columns: 0,
        rows: 0,
    };
    await standAt(yard, [x + columns / 2 + 0.5, y + 1.5, z + rows / 2 + 0.5]);
}

/** The press the room chose for the yard's player: the one a key fires. */
function requireChosen({ player }: Farmyard) {
    const chosen = player.get(InteractChoiceTrait)?.interactable;
    if (!chosen) throw new Error("no press is in reach");
    return chosen;
}

it(
    "stands no sign on the farm, whose plots grow wheat alone",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);

        expect(yard.farm.world.query(CropSignTrait)).toHaveLength(0);
    },
);

it(
    "stands a sign at each village plot's stake from the start, whose press moves its crop on, Auto last",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const sign = requireSign(yard);
        expect(yard.farm.world.query(CropSignTrait).length).toBeGreaterThan(2);
        await standAtSign(yard, sign);

        const choices: (CropChoice | undefined)[] = [];
        for (let count = 0; count < 4; count += 1) {
            press(yard, sign);
            //  A held press fires once, so the next waits out this one.
            stepSeconds(yard.farm, 0.3);
            choices.push(readChoice(yard.plot));
        }

        expect(choices).toEqual([
            CropChoice.Wheat,
            CropChoice.Carrot,
            CropChoice.Corn,
            CropChoice.Auto,
        ]);
    },
);

it(
    "sows the crop its sign sets when the player sows the plot",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const sign = requireSign(yard);
        await standAtSign(yard, sign);
        press(yard, sign);
        stepSeconds(yard.farm, 0.3);
        press(yard, sign);

        await sow(yard);

        expect(readPlot(yard)).toMatchObject({
            state: "seeded",
            crop: "carrot",
        });
    },
);

it(
    "shows the picker at the sign alone, where a tap or a key chooses for its plot",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const sign = requireSign(yard);
        await untilCommitted(yard.farm);
        renderPicker(yard, sign);
        expect(screen.queryByRole("button", { name: /^Carrots/ })).toBeNull();

        await standAtSign(yard, sign);
        await tap(yard, /^Carrots, 3 coins · 16 s/);
        expect(readChoice(yard.plot)).toBe(CropChoice.Carrot);
        await pressKey(yard, "Digit3");
        expect(readChoice(yard.plot)).toBe(CropChoice.Corn);
        await pressKey(yard, "Digit4");
        expect(readChoice(yard.plot)).toBe(CropChoice.Auto);
    },
);

it(
    "sets every open village plot to the lit crop at All plots, a plot bought since among them, and lets a click's focus go",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await writePatchOpen(yard, villagePlaces.stony);
        const sign = requireSign(yard);
        await untilCommitted(yard.farm);
        renderPicker(yard, sign);
        await standAtSign(yard, sign);

        await tap(yard, /^Wheat/);
        const button = screen.getByRole("button", { name: "All plots" });
        button.focus();
        fireEvent.pointerDown(button, { pointerType: "mouse" });
        await tap(yard, "All plots");

        expect(document.activeElement).not.toBe(button);
        const plots = [...yard.farm.world.query(PlotTrait)];
        const isOpen = (plot: Entity) => plot.get(PlotTrait)?.state !== "wild";
        const open = plots.filter(isOpen);
        const locked = plots.filter((plot) => !isOpen(plot));
        expect(open).toHaveLength(4);
        expect(locked.length).toBeGreaterThan(0);
        expect(open.map(readChoice)).toEqual(open.map(() => CropChoice.Wheat));
        expect(locked.map(readChoice)).toEqual(
            locked.map(() => CropChoice.Auto),
        );
    },
);

it(
    "sows the farm's plot from its corner by the stake, where on the village the sign takes the press",
    { timeout },
    async ({ scene }) => {
        const farm = await openFarm(scene);
        await standAtCorner(farm);
        press(farm, requireChosen(farm));
        expect(readPlot(farm).state).toBe("seeded");

        const village = await openVillage(scene);
        await standAtCorner(village);
        expect(requireChosen(village).has(CropSignTrait)).toBe(true);
    },
);

it(
    "shows on the stake the crop in the ground, then after its harvest the one its sign sets",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        chooseCrop(yard, yard.plot, FarmCrop.Wheat);
        await sow(yard);
        chooseCrop(yard, yard.plot, FarmCrop.Carrot);
        const { world } = yard.farm;
        expect(readStakeCrop(world, yard.plot)).toBe(FarmCrop.Wheat);

        growRipe(yard, yard.plot);
        await pressFromPath(yard, yard.plot);

        expect(readPlot(yard).state).toBe("stubble");
        expect(readStakeCrop(world, yard.plot)).toBe(FarmCrop.Carrot);
    },
);

it(
    "names Auto by what it sows next, the crop the requests ask for most",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillageAsking(scene, "inn-cakes");
        const sign = requireSign(yard);
        await untilCommitted(yard.farm);
        renderPicker(yard, sign);
        await standAtSign(yard, sign);

        expect(
            screen.getByRole("button", { name: "Most needed, Carrots" }),
        ).toBeTruthy();
        expect(screen.queryByText("Auto")).toBeNull();
    },
);

//  The crop cards and All plots answer the number keys, which neither a
//  pad nor a touch screen has, so their caps show for a mouse alone.
it(
    "shows the number caps for a mouse, and none for a pad or a finger",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await writePatchOpen(yard, villagePlaces.stony);
        const sign = requireSign(yard);
        await untilCommitted(yard.farm);
        renderPicker(yard, sign);
        await standAtSign(yard, sign);
        const caps = () =>
            [...document.querySelectorAll("kbd")].map((cap) => cap.textContent);

        const onMouse = caps();
        const hiddenOnTouch = [...document.querySelectorAll("kbd")].map((cap) =>
            cap.classList.contains("pointer-coarse:hidden"),
        );
        await takeUpPad();
        const onPad = caps();

        expect(hiddenOnTouch).toEqual(onMouse.map(() => true));
        expect({ onMouse, onPad }).toEqual({
            onMouse: ["1", "2", "3", "4", "5"],
            onPad: [],
        });
    },
);
