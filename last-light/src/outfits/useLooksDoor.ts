import { openShop, useProducts } from "@spawnite/engine";
import { closeInventoryWindow } from "@spawnite/engine/inventory";
import { products } from "../products";

/** The inventory's way into the engine's standard shop: it closes the bag
 *  and opens the shop on what the player owns, or on what it sells to a
 *  player who owns nothing yet. */
export function useLooksDoor(): () => void {
    const { ownership } = useProducts();
    const ownsAny = Object.keys(products).some(
        (key) => ownership(key as keyof typeof products) !== null,
    );
    return () => {
        closeInventoryWindow();
        openShop({ view: ownsAny ? "owned" : "browse" });
    };
}
