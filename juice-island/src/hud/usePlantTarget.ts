import { useTutorialTarget } from "@spawnite/engine/tutorials";
import { PlotCrop } from "../land/layout";
import { plantTutorial } from "../controls/tutorials";
import { ShopItemKind, type ShopItem } from "./shopCatalog";

/** A ref for a Buy button that plants a lime tree, which the planting
 *  tutorial points at, as it points at a lime plot, at `priority` among
 *  its taps: the bubble's and the shop card's at 1, the confirm's at 2,
 *  over the plot at 0. Undefined for any other item, an orange tree
 *  included. */
export function usePlantTarget(item: ShopItem | undefined, priority: number) {
    const ref = useTutorialTarget(plantTutorial, { priority });
    return item?.kind === ShopItemKind.Tree && item.fruit === PlotCrop.Lime
        ? ref
        : undefined;
}
