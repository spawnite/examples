import { useTutorialTarget } from "@spawnite/engine/tutorials";
import { PlotCrop } from "../land/layout";
import { plantTutorial } from "../controls/tutorials";
import { ShopItemKind, type ShopItem } from "./shopCatalog";

/** The planting step points to a lime tree's price ahead of the plot. */
export function usePlantTarget(item: ShopItem | undefined) {
    const ref = useTutorialTarget(plantTutorial, { priority: 1 });
    return item?.kind === ShopItemKind.Tree && item.fruit === PlotCrop.Lime
        ? ref
        : undefined;
}
