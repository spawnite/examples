// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { shopItems, ShopItemKind, ShopTab } from "../../src/hud/shopCatalog";
import { usePlantTarget } from "../../src/hud/usePlantTarget";
import { PlotCrop } from "../../src/land/layout";

//  The planting tutorial points at a lime tree's Buy alone, as it points at
//  a lime plot: an orange card beside it in the Orchard is no target.

const findTree = (fruit: PlotCrop) =>
    shopItems[ShopTab.Orchard].find(
        (item) => item.kind === ShopItemKind.Tree && item.fruit === fruit,
    );

it("targets the lime tree's Buy and not the orange tree's", () => {
    const lime = renderHook(() => usePlantTarget(findTree(PlotCrop.Lime), 1));
    const orange = renderHook(() =>
        usePlantTarget(findTree(PlotCrop.Orange), 1),
    );

    expect(lime.result.current).toBeTypeOf("function");
    expect(orange.result.current).toBeUndefined();
});
