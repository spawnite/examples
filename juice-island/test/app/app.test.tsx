// @vitest-environment jsdom
import type { Game } from "@spawnite/engine";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { app } from "../../src/app/app";
import { products } from "../../src/products";

it("sells the outfits and the skiff in the engine's shop, with its row in the menu", () => {
    const game: ComponentProps<typeof Game> = app.props;
    expect(game.products).toBe(products);
    expect(game.shop).toBeUndefined();
});
