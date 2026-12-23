// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    WorldProvider,
} from "@spawnite/engine";
import { FairBanner } from "../../src/hud/FairBanner";
import { formatFairLeft, MoreSheet } from "../../src/hud/MoreSheet";
import { Sheet, useHud } from "../../src/hud/hudStore";
import {
    calculateFairWindow,
    FairMark,
    FestivalTrait,
    findFairTheme,
    findFestival,
} from "../../src/dock/festival";
import { IslandAction, writeIslandLog } from "../../src/records/islandRecord";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The fair's short banner at the top centre as it opens and as each mark
//  lands, and its row on the More sheet with the time left while it is
//  on: a few words each, and a press opens the fair's sheet.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});

afterEach(async () => {
    vi.useRealTimers();
    await unmountIslands();
    useHud.getState().close();
    document.body.replaceChildren();
});

/** Ada's island with the fair on the clock counted, and the HUD drawn. */
async function drawFair() {
    const { world, ada } = await mountIsland();
    const window = calculateFairWindow(readUnixSeconds(world));
    const theme = findFairTheme(window.number);
    const fair = {
        number: window.number,
        theme: theme.id,
        targets: [32, 80, 160],
        bottles: 0,
        landed: [],
        crew: [],
        otherBottles: 0,
    };
    render(
        <WorldProvider world={world}>
            <FairBanner />
            <MoreSheet />
        </WorldProvider>,
    );
    const write = (
        player: typeof ada | null,
        action: IslandAction,
        thing: string,
    ) =>
        act(async () => {
            writeIslandLog(requireAuthority(world), world, {
                player,
                action,
                thing,
            });
            await Promise.resolve();
        });
    const openFair = () =>
        act(async () => {
            setTrait(
                requireAuthority(world),
                findFestival(world)!,
                FestivalTrait,
                {
                    fair,
                },
            );
            await Promise.resolve();
        });
    return { world, ada, theme, window, write, openFair };
}

const readBanner = () =>
    screen.queryByRole("button", { name: /is on|earned/ })?.textContent ?? null;

it("shows the fair's opening in a few words, and a press opens its sheet", async () => {
    const { theme, write } = await drawFair();

    await write(null, IslandAction.FairOpened, theme.id);

    expect(readBanner()).toBe(`${theme.name} is on!`);
    fireEvent.click(screen.getByRole("button", { name: /is on/ }));
    expect(useHud.getState().sheet).toBe(Sheet.Fair);
});

it("shows each mark in a few words, Ada's own too", async () => {
    const { ada, theme, write, openFair } = await drawFair();
    await openFair();

    await write(ada, IslandAction.FairMark, FairMark.Pennant);

    const fruit = theme.name.replace(/ Fair$/, "");
    expect(readBanner()).toBe(`${fruit} pennant earned!`);
});

it("takes the banner away three seconds after it came", async () => {
    const { theme, write } = await drawFair();

    await write(null, IslandAction.FairOpened, theme.id);
    await act(async () => {
        vi.advanceTimersByTime(3000);
    });

    expect(readBanner()).toBeNull();
});

it("shows two marks that land together one after the other, three seconds each", async () => {
    const { world, ada, theme, openFair } = await drawFair();
    await openFair();

    await act(async () => {
        for (const mark of [FairMark.Label, FairMark.Pennant])
            writeIslandLog(requireAuthority(world), world, {
                player: ada,
                action: IslandAction.FairMark,
                thing: mark,
            });
        await Promise.resolve();
    });

    const fruit = theme.name.replace(/ Fair$/, "");
    expect(readBanner()).toBe(`${fruit} label earned!`);
    await act(async () => {
        vi.advanceTimersByTime(3000);
    });
    expect(readBanner()).toBe(`${fruit} pennant earned!`);
    await act(async () => {
        vi.advanceTimersByTime(3000);
    });
    expect(readBanner()).toBeNull();
});

it("stands a fair row with the time left on the More sheet while a fair is on", async () => {
    const { openFair } = await drawFair();
    act(() => useHud.getState().openMore());
    expect(screen.queryByRole("button", { name: /left/ })).toBeNull();

    await openFair();

    const button = screen.getByRole("button", { name: /left/ });
    fireEvent.click(button);
    expect(useHud.getState().sheet).toBe(Sheet.Fair);
});

it("says the time left in two units at most", () => {
    expect(formatFairLeft(2 * 86_400 + 4 * 3600 + 59)).toBe("2d 4h");
    expect(formatFairLeft(4 * 3600 + 12 * 60)).toBe("4h 12m");
    expect(formatFairLeft(12 * 60 + 30)).toBe("12m");
    expect(formatFairLeft(20)).toBe("1m");
});
