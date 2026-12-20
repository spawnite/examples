// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type ModalProps } from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { readJobLayout } from "../../src/farm/jobLayouts";
import {
    countSold,
    countStacked,
    createEmptyNightRun,
} from "../../src/farm/tally";
import { WelcomeBack } from "../../src/farm/WelcomeBack";
import { closedRules, WelcomeBackTrait } from "../../src/farm/closedTime";
import { it, openFarm, type Farmyard } from "./farmyard";

//  A modal lives in the HUD layer, in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Modal: ({ open, title, children, cancelHint = true }: ModalProps) =>
        open ? (
            <section role="dialog" aria-label={title}>
                {children}
                {cancelHint && <footer data-modal-foot-hint />}
            </section>
        ) : null,
}));

const hourSeconds = 60 * 60;

/** Stands the card up for `closedSeconds` closed, its villagers' coins
 *  and Hazel's loaves. */
async function showCard({ farm }: Farmyard, closedSeconds: number) {
    const run = createEmptyNightRun();
    run.stacked[VillagerJob.Farm] = { [FarmItem.Bread]: 12 };
    setTrait(requireAuthority(farm.world), farm.world, WelcomeBackTrait, {
        closedSeconds,
        movedSeconds: Math.min(closedSeconds, closedRules.mostSeconds),
        isCapped: closedSeconds > closedRules.mostSeconds,
        coins: 140,
        run,
        isShown: true,
    });
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

it("names the time away and the coins first, holds until the player closes it, and says when the cap was reached", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeBack />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);

    await showCard(yard, 0.5 * hourSeconds);
    const card = screen.getByRole("dialog", { name: "Away 30 min" });
    //  The coins come first, before each villager's goods.
    const words = card.textContent ?? "";
    expect(words.indexOf("+140")).toBeGreaterThan(-1);
    expect(words.indexOf("+140")).toBeLessThan(words.indexOf("12"));
    expect(card.textContent).not.toMatch(/first/);
    stepSeconds(yard.farm, 30);
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Keep farming" }));
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();

    await showCard(yard, 30 * hourSeconds);
    expect(
        screen.getByRole("dialog", { name: "Away 1 day" }).textContent,
    ).toMatch(/first 1 h/);
}, 60_000);

it("names a villager of a map the player left, whose work the load paid", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeBack />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const run = createEmptyNightRun();
    countStacked(run, {
        job: VillagerJob.Fields,
        item: FarmItem.Carrot,
        count: 4,
    });
    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        WelcomeBackTrait,
        {
            closedSeconds: hourSeconds,
            movedSeconds: hourSeconds,
            run,
            isShown: true,
        },
    );
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);

    const name =
        readJobLayout(FarmMap.Village)?.villagers[VillagerJob.Fields]?.key ??
        expect.unreachable("no fields villager");
    const card = screen.getByRole("dialog", { name: "Away 1 h" });
    //  Their face, then each good's picture with its name and count, so
    //  goods whose pictures look alike read apart.
    expect(within(card).getByAltText(name)).toBeDefined();
    const label = `${name} stacked`;
    const counter =
        within(card).queryByAltText(label) ?? within(card).getByText(label);
    expect(counter.parentElement?.textContent?.replace(label, "")).toBe(
        "Carrots ×4",
    );
    expect(card.textContent).not.toMatch(/on arrival/);
}, 60_000);

it("says nothing of the cap where the time away reads as the cap's own", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeBack />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);

    await showCard(yard, closedRules.mostSeconds + 5);

    expect(
        screen.getByRole("dialog", { name: "Away 1 h" }).textContent,
    ).not.toMatch(/first/);
}, 60_000);

it("sets every villager's goods in the same columns, a row with coins included", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeBack />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const run = createEmptyNightRun();
    for (const item of [FarmItem.Stone, FarmItem.CopperOre, FarmItem.Coal])
        countStacked(run, { job: VillagerJob.Mine, item, count: 5 });
    countStacked(run, {
        job: VillagerJob.Woodlot,
        item: FarmItem.Wood,
        count: 25,
    });
    countSold(run, {
        job: VillagerJob.Stall,
        item: FarmItem.Bread,
        count: 3,
        coins: 1380,
    });
    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        WelcomeBackTrait,
        {
            closedSeconds: hourSeconds,
            movedSeconds: hourSeconds,
            run,
            isShown: true,
        },
    );
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);

    const card = screen.getByRole("dialog", { name: "Away 1 h" });
    //  Each good's picture, or its label where the picture is missing,
    //  names its villager's work, and its counter stands in the row's goods.
    const work = / (stacked|sold)$/;
    const goods = [
        ...within(card).queryAllByAltText(work),
        ...within(card).queryAllByText(work),
    ].map((picture) => picture.parentElement?.parentElement);
    const grids = [...new Set(goods)];
    expect(grids).toHaveLength(3);
    //  The column count reads the card's own width, by the container the
    //  pane names.
    expect(card.querySelector('[class~="@container/card"]')).not.toBeNull();
    for (const grid of grids) {
        //  Fixed equal columns, two on a card wide enough for two, so the
        //  first and the second good start at one place down the card.
        expect(grid?.className).toMatch(/(^| )grid( |$)/);
        expect(grid?.className).toMatch(/(^| )grid-cols-1( |$)/);
        expect(grid?.className).toContain("@min-[22rem]/card:grid-cols-2");
        //  A row is its face and its goods, with no column of its own for
        //  coins, so no row's payout takes width from another row's goods.
        expect(grid?.parentElement?.children).toHaveLength(2);
    }
    //  The paying row's payout is the first cell of its goods, earned
    //  before made as the card's own lines go, with its real amount.
    const paid = /^Coins .* earned$/;
    const coins = [
        ...within(card).queryAllByAltText(paid),
        ...within(card).queryAllByText(paid),
    ];
    expect(coins).toHaveLength(1);
    const payout = coins[0]?.parentElement;
    expect(payout?.textContent).toContain("1380");
    expect(grids).toContain(payout?.parentElement);
    expect(payout?.parentElement?.firstElementChild).toBe(payout);
}, 60_000);

it("shows the cancel key beside its close in the pane's corner, not under its button", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <WelcomeBack />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);

    await showCard(yard, 2 * hourSeconds);

    const card = screen.getByRole("dialog", { name: "Away 2 h" });
    expect(card.querySelector("[data-modal-foot-hint]")).toBeNull();
    const cap = card.querySelector("[data-cancel-cap]");
    expect(cap?.querySelector("kbd")).toHaveTextContent(/^Backspace$/);
    //  On the title's line, which the close stands level with.
    expect(cap?.parentElement).toContainElement(
        within(card).getByText("Away 2 h"),
    );
    //  The dialog's first focus is its first control: Keep farming, then
    //  the close.
    const [first, second] = within(card).getAllByRole("button");
    expect(first).toHaveAccessibleName("Keep farming");
    expect(second).toHaveAccessibleName("Close");
}, 60_000);
