// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ModeColumn } from "../../../src/hud/home/ModeColumn";
import { readHomeColumn } from "../../../src/lobby/homeModes";
import { Onboarding } from "../../../src/practice/progress";

afterEach(cleanup);

it("groups the five modes and leaves only Up open to the strip or rail", () => {
    const column = readHomeColumn({
        partySize: 1,
        isLeader: true,
        leaderName: "",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: Onboarding.Done,
    });
    render(<ModeColumn column={column} onPress={vi.fn()} />);
    const modes = screen.getByRole("navigation", { name: "Modes" });
    const buttons = within(modes).getAllByRole("button");
    expect(buttons).toHaveLength(5);
    const group = modes.querySelector('[data-focus-edge-right="stop"]');
    expect(group).toHaveAttribute("data-focus-edge-left", "stop");
    expect(group).toHaveAttribute("data-focus-edge-down", "stop");
    expect(group).not.toHaveAttribute("data-focus-edge-up");
    for (const button of buttons) expect(group).toContainElement(button);
});
