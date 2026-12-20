// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import { requireAuthority } from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { it, spawnBareCharacter } from "@spawnite/engine/testing";
import { describe, expect, onTestFinished } from "vitest";
import { HealItem } from "../../src/deep/heals";
import { game } from "../../src/game";
import { QuickCard } from "../../src/quickUse/QuickCard";

//  The quick item's card on the weapon bar, idle: drawn as the bar's other
//  cells are, and naming the item and its count with no heal amount, which
//  the player learns by using it.

describe("the quick item's card", () => {
    it("names a bandage and its count with no heal amount, on the bar's own cell", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const character = spawnBareCharacter(made.world, {
            position: { x: 0, y: 0, z: 0 },
            facing: 0,
            health: { current: 50, maximum: 100 },
        });
        addItem(requireAuthority(made.world), character, {
            item: HealItem.Bandage,
            count: 3,
        });
        made.step();
        const view = render(
            <WorldProvider world={made.world}>
                <QuickCard character={character} height={72} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const card = view.getByRole("button", { name: "Bandage, quick item" });
        expect(card.textContent).toContain("3");
        expect(card.textContent).not.toMatch(/Up to|\+\d/u);
        //  The weapon bar's idle cell, the same plate and edge as its
        //  neighbours, and no hand's amber while it is not in hand.
        expect(card.classList.contains("ll-cell")).toBe(true);
        expect(card.classList.contains("ll-in-hand")).toBe(false);
    });
});
