// @vitest-environment jsdom
import { act, fireEvent, render, within } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import {
    isInputTaken,
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { RequestBoardTrait } from "../../src/kits/diorama-village";
import { useBook } from "../../src/farm/bookStore";
import { FarmItem, isFarmItem, itemNames } from "../../src/farm/items";
import { RequestPanel } from "../../src/farm/RequestPanel";
import { harbourRequests } from "../../src/farm/requests";
import { boardSidePosition } from "../../src/scenes/Farm";
import {
    findBoard,
    give,
    it,
    openFarm,
    passFirstSale,
    readBoard,
    readCoins,
    readRequest,
    standAt,
    type Farmyard,
} from "./farmyard";
import {
    connectPad,
    drawEveryControl,
    padButton,
    pressPad,
    takeUpPad,
    waitFrames,
} from "./pad";

//  The board's panel at the board: 4, 5 and 6 fill the first, second and
//  third card. The HUD layer lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** The panel drawn at the board, its keys heard. */
async function openPanel(yard: Farmyard) {
    await passFirstSale(yard);
    await standAt(yard, boardSidePosition);
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <RequestPanel />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** One press of `code`, then a step for the command it sent. */
function pressKey(yard: Farmyard, code: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
    });
    stepSeconds(yard.farm, 0.05);
}

it(
    "fills the second card on 2, and no other",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const [first, second, third] = [0, 1, 2].map((slot) =>
            readRequest(yard, slot),
        );
        give(yard, first?.items ?? {});
        give(yard, second?.items ?? {});
        give(yard, third?.items ?? {});
        const view = await openPanel(yard);

        expect(
            view
                .getAllByRole("button", { name: /^Fill/ })
                .map((button) => button.getAttribute("aria-keyshortcuts")),
        ).toEqual(["1", "2", "3"]);
        pressKey(yard, "Digit2");

        expect(readCoins(yard)).toBe(second?.coins);
        expect(readBoard(yard).slots.map(({ request }) => request)).toEqual([
            first?.name,
            null,
            third?.name,
        ]);
    },
);

it(
    "fills nothing on a card's key while the bag is short",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const pinned = readBoard(yard).slots.map(({ request }) => request);
        await openPanel(yard);

        pressKey(yard, "Digit1");

        expect(readCoins(yard)).toBe(0);
        expect(readBoard(yard).slots.map(({ request }) => request)).toEqual(
            pinned,
        );
    },
);

it(
    "shows each card's villager as a face, not a line naming them",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const givers = [0, 1, 2].map((slot) => readRequest(yard, slot)?.giver);
        const view = await openPanel(yard);

        expect(
            view
                .getAllByRole("img")
                .map((image) => image.getAttribute("alt"))
                .filter((label) => givers.includes(label ?? "")),
        ).toEqual(givers);
        expect(view.queryByText(/asks for/)).toBeNull();
    },
);

it(
    "sizes each card to a finger's 44 px, and its ✕'s reach without its drawing",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = await openPanel(yard);

        for (const button of view.getAllByRole("button", { name: /^Fill/ })) {
            expect(button.className).toContain("pointer-coarse:min-h-[44px]");
            expect(button.className).toContain("pointer-coarse:min-w-[44px]");
        }
        //  24 px drawn, a 2 px border, and a ring 12 px past the padding box,
        //  44 px whole, under every panel and control, so it takes only a
        //  press on empty ground: never one on this card, the card above or
        //  a tile.
        for (const close of view.getAllByRole("button", {
            name: /^Take down/,
        })) {
            expect(close.className).toMatch(/\bsize-6\b/);
            expect(close.className).not.toContain(
                "pointer-coarse:min-h-[44px]",
            );
            expect(close.className).toMatch(
                /\bpointer-coarse:before:-inset-3\b/,
            );
            expect(close.className).toMatch(/\bpointer-coarse:before:-z-10\b/);
        }
    },
);

it(
    "shows a card's reputation only where its request pays some, so a harbour card shows none",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const [special] = harbourRequests;
        if (!special) throw new Error("the harbour asks for nothing");
        const farmRequest = readRequest(yard, 0);
        setTrait(
            requireAuthority(yard.farm.world),
            findBoard(yard),
            RequestBoardTrait,
            {
                slots: readBoard(yard).slots.map((slot, index) =>
                    index === 1 ? { ...slot, request: special.name } : slot,
                ),
            },
        );
        const view = await openPanel(yard);
        const [farmCard, harbourCard] = view.getAllByRole("group", {
            name: /'s request$/,
        });

        expect(farmCard?.textContent).toContain(`+${farmRequest.reputation}`);
        expect(harbourCard?.textContent).toContain(`+${special.coins}`);
        expect(harbourCard?.textContent).not.toContain("+0");
    },
);

it(
    "opens a good's page in the book from a press on it, and fills nothing",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const request = readRequest(yard, 0);
        const item = Object.keys(request?.items ?? {}).find(isFarmItem);
        if (!request || !item) throw new Error("the first card asks nothing");
        give(yard, request.items);
        const view = await openPanel(yard);
        const [card] = view.getAllByRole("group", { name: /'s request$/ });
        if (!card) throw new Error("no card shows");
        onTestFinished(() => useBook.setState(useBook.getInitialState()));

        fireEvent.click(
            within(card).getByRole("button", {
                name: new RegExp(`^${itemNames[item].one}, `),
            }),
        );

        expect(useBook.getState()).toMatchObject({ isOpen: true, good: item });
        expect(readCoins(yard)).toBe(0);
    },
);

//  Two of Marigold's cards share a name, so the pad's stop is read by
//  what A fills: the one the bag covers, never the short one before it.
it(
    "steps a pad in at the first request the bag covers, fills it on A, and lets go once only short ones are left",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        setTrait(
            requireAuthority(yard.farm.world),
            findBoard(yard),
            RequestBoardTrait,
            {
                slots: readBoard(yard).slots.map((slot, index) => ({
                    ...slot,
                    request: ["wheat-bundle", "porridge-wheat", "seed-wheat"][
                        index
                    ],
                })),
            },
        );
        await openPanel(yard);
        drawEveryControl();
        const pad = await takeUpPad();

        //  An empty bag fills nothing, so the d-pad leaves the walk be.
        await pressPad(pad, padButton.DpadUp);
        expect(isInputTaken()).toBe(false);

        give(yard, { [FarmItem.Wheat]: 8 });
        await waitFrames();
        await pressPad(pad, padButton.DpadUp);
        expect(isInputTaken()).toBe(true);
        await pressPad(pad, padButton.A);
        stepSeconds(yard.farm, 0.05);
        await waitFrames();

        expect(readBoard(yard).slots.map(({ request }) => request)).toEqual([
            "wheat-bundle",
            null,
            "seed-wheat",
        ]);
        //  The two left are short, so the walk comes back.
        expect(isInputTaken()).toBe(false);
    },
);

//  The press that picks the pad up arrives while the board still draws
//  its keyboard controls, whose fills all take a press. The row steps in
//  only where a card of the pad's board takes the focus.
it.for([
    { bag: 0, focused: undefined, isTaken: false },
    { bag: 8, focused: "Fill Marigold's request", isTaken: true },
])(
    "steps a pad in on its first d-pad press only at a request the bag covers, with $bag wheat",
    { timeout },
    async ({ bag, focused, isTaken }, { scene }) => {
        const yard = await openFarm(scene);
        setTrait(
            requireAuthority(yard.farm.world),
            findBoard(yard),
            RequestBoardTrait,
            {
                slots: readBoard(yard).slots.map((slot, index) => ({
                    ...slot,
                    request: ["wheat-bundle", "porridge-wheat", "seed-wheat"][
                        index
                    ],
                })),
            },
        );
        if (bag) give(yard, { [FarmItem.Wheat]: bag });
        await openPanel(yard);
        drawEveryControl();
        const pad = await connectPad();

        await pressPad(pad, padButton.DpadUp);

        expect({
            focused:
                document.activeElement?.getAttribute("aria-label") ?? undefined,
            isTaken: isInputTaken(),
        }).toEqual({ focused, isTaken });
    },
);

//  A pad walks the fills alone, as the number keys fill them, and steps
//  in at the request the bag covers, the one Space fills.
it(
    "steps a pad in at the request the bag covers, past a short one, with no item or take-down stop",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, readRequest(yard, 1)?.items ?? {});
        const view = await openPanel(yard);
        drawEveryControl();
        const pad = await takeUpPad();

        await pressPad(pad, padButton.DpadUp);

        expect({
            focused: document.activeElement?.getAttribute("aria-label"),
            stops: view
                .getAllByRole("button")
                .map((button) => button.getAttribute("aria-label")),
        }).toEqual({
            focused: `Fill ${readRequest(yard, 1)?.giver}'s request`,
            stops: [0, 1, 2].map(
                (slot) => `Fill ${readRequest(yard, slot)?.giver}'s request`,
            ),
        });
    },
);
