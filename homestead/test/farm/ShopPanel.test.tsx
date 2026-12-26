// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { useWallet, WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { readCountClass } from "../../src/farm/countLooks";
import { ShopPanel } from "../../src/farm/ShopPanel";
import { Shop, Upgrade, upgradeRules } from "../../src/farm/upgrades";
import { craftLots, readLotPoint } from "../../src/maps/harbourPlaces";
import { it, openSavedHarbour, standAt } from "./farmyard";
import { runInAct } from "../runInAct";

//  A shop's offers at the foot of the screen, while the player stands at
//  its counter. The panel stands in the HUD; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The harbour mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

it(
    "keeps a card the player is short for whole, its coins held over the price in the short colour, and takes no press",
    { timeout },
    async ({ scene }) => {
        const yard = await openSavedHarbour(scene, null);
        const { world } = yard.farm;
        const street = findCraftStreet(world);
        if (!street) throw new Error("no craft street");
        setTrait(requireAuthority(world), street, BuildStageTrait, {
            stage: craftStreetRules.buildStages,
        });
        setTimeOfDay(requireAuthority(world), 10);
        const price = upgradeRules[Upgrade.Larder].steps[0].coins;
        //  The page copies the coins into the store each frame; jsdom draws none.
        runInAct(() => useWallet.setState({ coins: price - 1 }));
        onTestFinished(() => useWallet.setState({ coins: 0 }));
        const [x, , z] = readLotPoint(craftLots[Shop.Cooper], 1.8);
        await standAt(yard, [x, 1.5, z]);
        stepSeconds(yard.farm, 0.1);

        const view = render(
            <WorldProvider world={world}>
                <ShopPanel />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        await act(async () => undefined);

        const card = screen.getByRole("button", {
            name: /^Buy a bigger larder/,
        });
        expect(card).toBeDisabled();
        //  The ui kit's disabled look fades the whole tap; the card keeps
        //  its plate, so the street never shows through its words.
        expect(card.className).toContain("opacity-100!");
        const shortClass = readCountClass(price - 1, price);
        expect(
            within(card)
                .getByText(`${price - 1}/${price}`)
                .closest(`[class~="${shortClass}"]`),
        ).not.toBeNull();
    },
);
