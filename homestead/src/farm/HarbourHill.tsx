import { useWorld, useWorldRead } from "@spawnite/engine";
import { fenceFields } from "../kits/diorama-village";
import { harbourPlaces } from "../maps/harbourPlaces";
import {
    findHillSite,
    HillHouse,
    hillRules,
    HillSiteTrait,
    isHillOpen,
} from "./hill";
import { SiteGate, type GateFence } from "./SiteGate";
import { VillageHouse } from "./VillageHouse";

//  The harbour's hill houses: shut behind a fence across their bridge,
//  which the player takes down as a site paid for in stages, and three
//  boarded houses on their lots, each repaired in stages for its
//  villager to move in.

/** The bridge's fence, as the map drew it before the hill was a site:
 *  3.4 m of two rails, a post every 0.6 m, across the bridge's south end. */
const bridgeFence: GateFence = {
    length: 3.4,
    fields: fenceFields.parse({ height: 1.2, railCount: 2, spacing: 0.6 }),
    seed: 331,
};

/** The hill, whole: its site at the bridge and its three houses. */
export function HarbourHill() {
    const world = useWorld();
    const isOpen = useWorldRead(() => isHillOpen(findHillSite(world)));
    return (
        <>
            <SiteGate
                name="the hill's site"
                gateName="the hill's gate"
                word="Open the hill"
                position={harbourPlaces.hillGate}
                rules={hillRules}
                fence={bridgeFence}
                traits={[HillSiteTrait()]}
                isBuilt={isOpen}
            />
            {Object.values(HillHouse).map((house) => (
                <VillageHouse key={house} house={house} />
            ))}
        </>
    );
}
