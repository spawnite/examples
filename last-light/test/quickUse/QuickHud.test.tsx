// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { requireAuthority, spawn, type Entity } from "@spawnite/engine/core";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { addTraitForTest, it } from "@spawnite/engine/testing";
import {
    HealItem,
    healRows,
    HealUseTrait,
    readNoHealUse,
} from "../../src/deep/heals";
import { QuickHud } from "../../src/quickUse/QuickHud";
import {
    flareThrowSeconds,
    QuickHandTrait,
    QuickItem,
    readEmptyQuickHand,
} from "../../src/quickUse/quickHand";

//  Under the crosshair while a quick item is in hand: the hold prompt while
//  idle, and a circular ring around the countdown while applying a bandage,
//  drinking a tonic or throwing a flare.

const held: { character: Entity | undefined } = { character: undefined };
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => held.character,
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

describe("the quick-use ring under the crosshair", () => {
    it("shows the hold prompt while idle and a circular progress ring while bandaging", ({
        createTestWorld,
    }) => {
        const { world, step } = createTestWorld({ plugins: [] });
        const authority = requireAuthority(world);
        const character = spawn(authority, {
            position: [0, 0, 0],
            traits: [InventoryTrait({ stacks: [null] })],
        });
        held.character = character;
        addTraitForTest(character, QuickHandTrait, {
            ...readEmptyQuickHand(QuickItem.Bandage),
            inHand: QuickItem.Bandage,
        });
        step();
        const view = render(
            <WorldProvider world={world}>
                <QuickHud />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);

        //  Idle: the hold prompt stays on its plate.
        const idle = screen.getByRole("status");
        expect(idle).toHaveTextContent("Hold to apply");
        expect(idle.classList.contains("hud-plate")).toBe(true);
        expect(screen.queryByRole("progressbar")).toBeNull();

        //  Active: applying a bandage draws a circular SVG ring with no plate box.
        const total = healRows[HealItem.Bandage].useSeconds;
        act(() => {
            addTraitForTest(character, HealUseTrait, {
                ...readNoHealUse(),
                item: HealItem.Bandage,
                secondsLeft: total / 2,
            });
            step();
        });

        const ring = screen.getByRole("progressbar", { name: "Bandaging" });
        expect(ring).toHaveAttribute("aria-valuenow", "50");
        expect(ring).toHaveAttribute("aria-valuetext", "1.3 s");
        expect(screen.getByRole("status").classList.contains("hud-plate")).toBe(
            false,
        );
        const svg = ring.querySelector("svg");
        expect(svg).not.toBeNull();
        const arc = svg?.querySelector("circle[stroke-dasharray]");
        expect(arc).not.toBeNull();
        const dashArray = Number(arc?.getAttribute("stroke-dasharray"));
        const dashOffset = Number(arc?.getAttribute("stroke-dashoffset"));
        expect(dashArray).toBeGreaterThan(0);
        expect(dashOffset).toBeCloseTo(dashArray * 0.5, 1);
        expect(screen.getByRole("status")).toHaveTextContent("Bandaging");
    });

    it("draws the circular ring for a flare throw too", ({
        createTestWorld,
    }) => {
        const { world, step } = createTestWorld({ plugins: [] });
        const authority = requireAuthority(world);
        const character = spawn(authority, {
            position: [0, 0, 0],
            traits: [InventoryTrait({ stacks: [null] })],
        });
        held.character = character;
        addTraitForTest(character, QuickHandTrait, {
            ...readEmptyQuickHand(QuickItem.Flare),
            inHand: QuickItem.Flare,
            throwSecondsLeft: flareThrowSeconds * 0.25,
        });
        step();
        const view = render(
            <WorldProvider world={world}>
                <QuickHud />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);

        const ring = screen.getByRole("progressbar", { name: "Throwing" });
        expect(ring).toHaveAttribute("aria-valuenow", "75");
        expect(ring).toHaveAttribute("aria-valuetext", "0.2 s");
        expect(
            ring.querySelector("svg circle[stroke-dasharray]"),
        ).not.toBeNull();
    });
});
