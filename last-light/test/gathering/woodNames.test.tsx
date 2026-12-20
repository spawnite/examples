// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { ItemSlot, readItem } from "@spawnite/engine/inventory";
import { it } from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/resources";
import { writeTakenText } from "../../src/gathering/TakeResponses";

//  A wood's name is its item's own: the gain line and the bag's slot each
//  read it, so the two always say the same word. The name is pinned here
//  alone.

it.for([
    { item: Material.Wood, name: "Wood" },
    { item: Material.Blackwood, name: "Blackwood" },
    { item: Material.Heartwood, name: "Heartwood" },
])(
    "names the $item item's gain line and its bag slot $name",
    ({ item, name }, { createTestWorld }) => {
        expect(readItem(item).displayName).toBe(name);
        expect(writeTakenText(item, 3)).toBe(`+3 ${name}`);
        const { world } = createTestWorld();
        render(
            <WorldProvider world={world}>
                <ItemSlot stack={{ item, count: 3 }} size="window" />
            </WorldProvider>,
        );
        expect(screen.getByRole("button", { name })).toBeTruthy();
    },
);
