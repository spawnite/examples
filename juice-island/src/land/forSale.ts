import { plotPurchases } from "../juice/chain";
import { IslandUpgrade } from "../juice/recipes";
import {
    isUpgradeForSale,
    isUpgradeOwned,
    pressPurchases,
    islandUpgrades,
    type Juicery,
} from "../juice/upgrades";
import { presses, type Zone } from "./layout";

//  What the island sells before it stands, as Hay Day sells its locked
//  land: the west orange plot, each east plot, the mango terrace, and the
//  east and third presses' sites east of the main path.
//  Until bought, each is scrub behind a wooden For sale sign, which a
//  press opens the purchase at. The terrace's sign goes up only once its
//  level opens it and the recipe board's flag is set.

/** A locked site's ground, where its sign stands and the turn it faces,
 *  and whether it is a plot, which grows palms and grass over its tilled
 *  soil, rather than a hut's site of sand. */
export interface Site {
    zone: Zone;
    sign: [x: number, z: number];
    signTurnRadians: number;
    isPlot: boolean;
}

/** A site for sale, and the purchase that opens it. */
export interface SaleSite extends Site {
    purchase: IslandUpgrade;
}

/** The turn a sign faces: south-west, toward the main path and the core
 *  camera, which looks north from the beach. */
const signTurnRadians = -0.6;

/** Metres inside a plot's south-west corner its sign stands. */
const signInset: [x: number, z: number] = [0.6, 1.2];

export const saleSites: readonly SaleSite[] = [
    ...[...plotPurchases].map(([zone, purchase]): SaleSite => ({
        ...readPlotSite(zone),
        purchase,
    })),
    //  A press's site: its hut's ground, and its sign at the front toward
    //  the main path.
    ...pressPurchases.map((purchase, index): SaleSite => ({
        ...readPressSite(index + 1),
        purchase,
    })),
];

/** A plot's site: its ground, and its sign inside its south-west
 *  corner. */
function readPlotSite(zone: Zone): Site {
    return {
        zone,
        sign: [
            zone.centre[0] - zone.size[0] / 2 + signInset[0],
            zone.centre[1] + zone.size[1] / 2 - signInset[1],
        ],
        signTurnRadians,
        isPlot: true,
    };
}

/** A press's site: its hut's ground, and its sign at the front toward
 *  the main path. */
function readPressSite(press: number): Site {
    const [x, z] = presses[press].centre;
    return {
        zone: { centre: [x, z], size: [4.4, 4] },
        sign: [x - 1.4, z + 1.7],
        signTurnRadians,
        isPlot: false,
    };
}

/** Whether the island has bought `site`. */
export function isSiteBought(juicery: Juicery, site: SaleSite) {
    return isUpgradeOwned(juicery, site.purchase);
}

/** Whether `site` is on sale: its level sells it, not bought, and its
 *  purchase waits for no recipe board, or the board is open. */
export function isSiteOnSale(juicery: Juicery, site: SaleSite) {
    return (
        isUpgradeForSale(juicery, site.purchase) &&
        !isSiteBought(juicery, site) &&
        (!islandUpgrades[site.purchase].needsBoard || juicery.recipeBoard)
    );
}

/** The site among `sites` whose purchase costs least, the one whose price
 *  stands over the island, or null among none. */
export function findCheapestSite(sites: readonly SaleSite[]): SaleSite | null {
    let cheapest: SaleSite | null = null;
    for (const site of sites)
        if (
            !cheapest ||
            islandUpgrades[site.purchase].price <
                islandUpgrades[cheapest.purchase].price
        )
            cheapest = site;
    return cheapest;
}
