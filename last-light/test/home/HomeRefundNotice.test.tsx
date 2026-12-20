// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { emitEvent, requireAuthority } from "@spawnite/engine/core";
import { addPlayer, it } from "@spawnite/engine/testing";
import { HomeRefundNotice } from "../../src/home/HomeRefundNotice";
import { refundDroppedLine } from "../../src/home/refusals";
import { RefundDroppedEvent } from "../../src/home/takedown";
import { refusalLineSeconds } from "../../src/night/NightRefusalLine";

//  When a take-down refund overflows the bag, the local player sees a short
//  notice at the bottom of the screen for refusalLineSeconds.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

it("shows the overflow line on RefundDroppedEvent and clears it after the notice window", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [] });
    const player = addPlayer(made.world, { name: "Ada" });
    const view = render(
        <WorldProvider world={made.world}>
            <HomeRefundNotice />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => {
        emitEvent(requireAuthority(made.world), RefundDroppedEvent, {
            entity: player,
            to: player,
        });
        made.step();
    });
    expect(screen.getByRole("status").textContent).toBe(refundDroppedLine);

    act(() => {
        for (
            let tick = 0;
            tick < Math.ceil((refusalLineSeconds + 0.5) * 60);
            tick++
        )
            made.step();
    });
    expect(screen.queryByRole("status")).toBeNull();
});
