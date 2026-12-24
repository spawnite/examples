// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emitEvent, requireAuthority, WorldProvider } from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import { IslandAction, writeIslandLog } from "../../src/records/islandRecord";
import {
    OpeningStep,
    OpeningStepPaidEvent,
    openingStepReward,
} from "../../src/juice/stations";
import { OpeningRewardToast } from "../../src/hud/OpeningRewardToast";
import { toastSeconds } from "../../src/hud/useFreshLogLines";
import { mountIsland, unmountIslands } from "./islandWorld";

//  A line for each first step the room pays for, three seconds each.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});

afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await unmountIslands();
    document.body.replaceChildren();
});

function readToasts() {
    return screen.queryAllByRole("status").map((toast) => toast.textContent);
}

it("shows each of two rewards paid together, each for its own time", async () => {
    const { world } = await mountIsland();
    render(
        <WorldProvider world={world}>
            <OpeningRewardToast />
        </WorldProvider>,
    );

    act(() => {
        for (const opening of [
            OpeningStep.BottlePressed,
            OpeningStep.BottleSold,
        ])
            emitEvent(requireAuthority(world), OpeningStepPaidEvent, {
                opening,
                coins: openingStepReward,
            });
        drainEvents(world);
    });

    expect(readToasts()).toEqual([
        `+${openingStepReward} First bottle pressed!`,
        `+${openingStepReward} First bottle sold!`,
    ]);
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });
    expect(readToasts()).toEqual([]);
});

it("clears the old reward and skips the hidden tab's catch-up frame", async () => {
    const { world } = await mountIsland();
    const hidden = vi.spyOn(document, "hidden", "get");
    const visibility = (value: boolean) => {
        hidden.mockReturnValue(value);
        act(() => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
    };
    render(
        <WorldProvider world={world}>
            <OpeningRewardToast />
        </WorldProvider>,
    );
    const pay = (opening: OpeningStep) =>
        act(() => {
            emitEvent(requireAuthority(world), OpeningStepPaidEvent, {
                opening,
                coins: openingStepReward,
            });
            drainEvents(world);
        });
    pay(OpeningStep.TreePlanted);
    visibility(true);
    visibility(false);
    pay(OpeningStep.BottlePressed);
    expect(readToasts()).toEqual([]);
});

it("celebrates the new level and leaves the first worker to the job marker", async () => {
    const { world, ada } = await mountIsland();
    const record = (action: IslandAction, thing: string) =>
        writeIslandLog(requireAuthority(world), world, {
            player: ada,
            action,
            thing,
        });
    record(IslandAction.Hired, "worker");
    render(
        <WorldProvider world={world}>
            <OpeningRewardToast />
        </WorldProvider>,
    );
    expect(readToasts()).toEqual([]);
    await act(async () => record(IslandAction.Leveled, "2"));
    expect(readToasts()).toEqual(["Level 2 · Press and counter"]);
    await act(async () => record(IslandAction.Hired, "worker"));
    expect(readToasts()).toEqual(["Level 2 · Press and counter"]);
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });
    expect(readToasts()).toEqual([]);
});
