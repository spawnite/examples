// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emitEvent, requireAuthority, WorldProvider } from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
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
    vi.useRealTimers();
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
