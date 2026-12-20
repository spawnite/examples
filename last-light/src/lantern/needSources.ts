import { Material } from "../gathering/kinds";
import { Band, nameBand } from "../gathering/bands";
import type { MaterialName } from "../gathering/resources";
import type { GuardianBand } from "../landmarks/guardianRule";
import { designMapValley, gameValley } from "./valley";

//  Where each need of a rise comes from, as the levels screen and the
//  lantern's window name it beside the need: each material's main source,
//  and a spark's site by its depth.
//  The pay table (`../landmarks/pay.ts`) and the Deep's nodes
//  (`../gathering/bands.ts`) are what these words describe.

/** Each material's main source, as the levels screen says it. */
export const materialSources: Readonly<Record<MaterialName, string>> = {
    [Material.Wood]: "trees",
    ore: "outcrops",
    ember: "kills, camps and forts",
    blackwood: `${nameBand(Band.Second)} trees and camp chests`,
    heartwood:
        gameValley === designMapValley
            ? `${nameBand(Band.Third)} and ${nameBand(Band.Fourth)} trees and camp chests`
            : `${nameBand(Band.Third)} trees and deeper camp chests`,
    sulfur: "sulfur workings",
    charcoal: "the kiln, from wood",
    "heart-charcoal": "the kiln, from heartwood",
    iron: "the kiln, from ore and wood",
};

/** Each material's main source as the lantern's window shows it, in a line
 *  of a card a third of its plate wide. */
export const needCardSources: Readonly<Record<MaterialName, string>> = {
    [Material.Wood]: "Trees",
    ore: "Outcrops",
    ember: "Kills, camps, forts",
    blackwood: `${nameBand(Band.Second)} trees, chests`,
    heartwood: `${nameBand(Band.Third)} trees, chests`,
    sulfur: "Sulfur workings",
    charcoal: "Kiln: wood",
    "heart-charcoal": "Kiln: heartwood",
    iron: "Kiln: ore, wood",
};

/** The spark a rise asking `band` takes, as the rise card and its
 *  shortage line name it: a watch fort's of that depth or deeper, or the
 *  Heart's. Band 4 is the Heart's alone. */
export function readSparkNeed(band: GuardianBand): string {
    return band === 4
        ? `a ${nameBand(band)} spark, from the Heart`
        : `a ${nameBand(band)} or deeper guardian's spark, from a watch fort or the Heart`;
}

/** The spark of `band`'s short name, as the ladder's row leads with it. */
export const readSparkName = (band: GuardianBand) =>
    band === 4 ? "The Heart's spark" : `${nameBand(band)} spark`;

/** Where a spark of `band` comes from, as the ladder's row says it under
 *  the name: band 4 is the Heart's alone, and a deeper one serves, the
 *  Heart's too. */
export const readSparkSource = (band: GuardianBand) =>
    band === 4
        ? "Beat the Heart"
        : `Watch fort guardians in ${nameBand(band)} or deeper, or the Heart`;
