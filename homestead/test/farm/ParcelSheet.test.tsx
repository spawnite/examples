// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { onTestFinished, expect, vi } from "vitest";
import { WorldProvider, type PanelProps } from "@spawnite/engine";
import { requireAuthority } from "@spawnite/engine/core";
import { farmBagSlots } from "../../src/farm/FarmScene";
import { FarmItem, itemMaxStack } from "../../src/farm/items";
import {
    cratePlace,
    openParcelSheet,
    ParcelSheet,
} from "../../src/farm/ParcelCrate";
import { TownParcelTrait } from "../../src/farm/townDoor";
import {
    give,
    it,
    meadowPosition,
    openFarm,
    standAt,
    type Farmyard,
} from "./farmyard";
import { addOrSetTrait } from "../writes";
import { commitWrites, untilCommitted } from "../runInAct";

//  A Panel draws in the Game's screen layer; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

async function openSheet(yard: Farmyard, eggs: number) {
    await commitWrites(yard.farm, () =>
        addOrSetTrait(
            requireAuthority(yard.farm.world),
            yard.player,
            TownParcelTrait,
            { goods: [{ item: FarmItem.Egg, count: eggs }] },
        ),
    );
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <ParcelSheet />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    act(openParcelSheet);
}

it(
    "says the bag is full, with no press, while nothing fits",
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Stone]: farmBagSlots * itemMaxStack });
        await untilCommitted(yard.farm);
        await openSheet(yard, 12);
        expect(
            screen.getByRole("button", { name: "Take what fits" }),
        ).toBeDisabled();
        expect(screen.getByText("Make room in your bag")).toBeTruthy();
    },
    timeout,
);

it(
    "takes into a stack of the same good with room in a full bag",
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {
            [FarmItem.Stone]: (farmBagSlots - 1) * itemMaxStack,
            [FarmItem.Egg]: 1,
        });
        await untilCommitted(yard.farm);
        await openSheet(yard, 12);
        expect(
            screen.getByRole("button", { name: "Take what fits" }),
        ).toBeEnabled();
        expect(screen.queryByText("Make room in your bag")).toBeNull();
    },
    timeout,
);

it(
    "closes once the player walks out of the crate's reach",
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const [x, y, z] = cratePlace;
        await standAt(yard, [x + 0.8, y, z]);
        await untilCommitted(yard.farm);
        await openSheet(yard, 3);
        expect(screen.getByRole("region", { name: "Came home" })).toBeTruthy();

        await standAt(yard, meadowPosition);
        expect(screen.queryByRole("region", { name: "Came home" })).toBeNull();
    },
    timeout,
);
