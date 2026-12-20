// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { KilnRecipes } from "../../src/home/KilnRows";
import { markEveryPictureReady } from "../items/pictureStubs";

//  jsdom loads no picture, so each is marked loaded at its own address,
//  as a page that has loaded them draws them.
markEveryPictureReady();

//  What the kiln burns: a line each, with what it takes and what it makes
//  and nothing to press.

it("draws each recipe's take and give, and the level it waits for", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: game.plugins });
    render(
        <WorldProvider world={world}>
            <KilnRecipes />
        </WorldProvider>,
    );
    const pictures = (name: string) =>
        [...screen.getByRole("group", { name }).querySelectorAll("img")].map(
            (image) => image.getAttribute("src")?.split("/").pop(),
        );
    expect(pictures("4 wood make 1 charcoal in 0:15")).toEqual([
        "wood.webp",
        "charcoal.webp",
    ]);
    expect(pictures("8 heartwood make 1 heart-charcoal in 1:00")).toEqual([
        "heartwood.webp",
        "heart-charcoal.webp",
    ]);
    expect(pictures("16 ore and 4 wood make 1 iron in 1:00")).toEqual([
        "ore.webp",
        "wood.webp",
        "iron.webp",
    ]);
    expect(screen.queryByRole("button")).toBeNull();
    //  With no group yet, each shows its level in place of its time.
    expect(
        screen.getByRole("group", { name: "4 wood make 1 charcoal in 0:15" }),
    ).toHaveTextContent("Level 2");
});
