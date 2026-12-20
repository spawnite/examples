import { expect, it } from "vitest";
import { islandUpgrades } from "../../src/juice/upgrades";
import { findCheapestSite, saleSites } from "../../src/land/forSale";

//  Only the cheapest site on sale shows its price over the island, the
//  next purchase within reach; the others keep their signs, whose bubble
//  names the price on a tap.

it("finds the site whose purchase costs least, and none among no sites", () => {
    const cheapest = findCheapestSite(saleSites);
    const lowest = Math.min(
        ...saleSites.map((site) => islandUpgrades[site.purchase].price),
    );
    expect(cheapest && islandUpgrades[cheapest.purchase].price).toBe(lowest);
    expect(findCheapestSite([])).toBeNull();
});
