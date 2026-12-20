// @vitest-environment jsdom
import { act, fireEvent, render, within } from "@testing-library/react";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import {
    useWallet,
    WorldProvider,
    type PanelProps,
    type WindowProps,
} from "@spawnite/engine";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { InventoryStore } from "@spawnite/engine/inventory";
import { RequestBoardTrait, usePickups } from "../../src/kits/diorama-village";
import { BagPanel, bagButtonRef } from "../../src/farm/BagPanel";
import { FarmButtons, FarmCoins } from "../../src/farm/FarmHud";
import { FarmItem } from "../../src/farm/items";
import {
    findBoard,
    give,
    it,
    openFarm,
    watchAnimations,
    type Farmyard,
} from "./farmyard";

//  The HUD layer lives in the canvas; here a panel and a window draw in
//  place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <section>{children}</section>
    ),
    Window: ({ open, title, children }: WindowProps) =>
        open ? (
            <section role="dialog" aria-label={title}>
                {children}
            </section>
        ) : null,
}));

//  jsdom has no ResizeObserver.
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe = vi.fn();
        disconnect = vi.fn();
    },
);
afterAll(() => vi.unstubAllGlobals());

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** The coins' plate, the buttons and the bag they open. */
function openCorner(yard: Farmyard) {
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <InventoryStore>
                <FarmCoins />
                <FarmButtons />
                <BagPanel />
            </InventoryStore>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** One pickup named `name` landing in the page's own character. */
function land(name: string) {
    act(() =>
        usePickups.setState((state) => ({
            run: {
                name,
                landed: (state.run?.landed ?? 0) + 1,
                lastLandedAt: (state.run?.lastLandedAt ?? 0) + 0.1,
            },
        })),
    );
}

it(
    "shows the coins, the reputation and the bag, and no count of an item the bag holds",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 3, [FarmItem.Carrot]: 5 });
        //  The page copies the wallet each frame; here it is set.
        useWallet.setState({ coins: 40 });
        onTestFinished(() => useWallet.setState({ coins: 0 }));
        setTrait(
            requireAuthority(yard.farm.world),
            findBoard(yard),
            RequestBoardTrait,
            {
                reputation: 2,
            },
        );

        const corner = within(openCorner(yard).container);

        expect(corner.getByText("Coins").nextSibling?.textContent).toBe("40");
        expect(corner.getByText("Trust").nextSibling?.textContent).toBe("2");
        //  Beside the button's row, which the bag's cue rings, not in it.
        expect(bagButtonRef.current?.previousSibling?.textContent).toBe("8");
        expect(bagButtonRef.current?.textContent).not.toContain("8");
        expect(corner.queryByText(/Wheat|Carrots/)).toBeNull();
    },
);

it(
    "opens the bag on a tap on the bag button",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openCorner(yard);

        fireEvent.click(view.getByRole("button", { name: "Bag" }));

        expect(view.queryByRole("group", { name: "Bag" })).not.toBeNull();
    },
);

it(
    "pulses the bag button at each good that lands, and not at a coin",
    { timeout },
    async ({ scene }) => {
        const animate = watchAnimations();
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Carrot]: 1 });
        openCorner(yard);

        land(FarmItem.Carrot);
        expect(animate).toHaveBeenCalledOnce();

        land("coin");
        expect(animate).toHaveBeenCalledOnce();
    },
);
