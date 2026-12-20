import { Entity } from "@spawnite/engine";
import { readIslandLevel } from "../juice/upgrades";
import { isSiteOnSale, saleSites } from "../land/forSale";
import { isOnLevelLand } from "../land/shores";
import { TapBubbleAt } from "../hud/TapBubble";
import { plateau } from "../land/layout";
import { TapKind } from "../controls/tap";
import { useJuicery } from "../views/ChainViews";

//  Each For sale sign's place, where a tap's bubble offers its purchase,
//  as a tap on an empty socket offers a tree. `LandForSale` draws the
//  signs.

export function ForSaleSigns() {
    const juicery = useJuicery();
    if (!juicery) return null;
    return (
        <>
            {saleSites.map((site, index) =>
                isSiteOnSale(juicery, site) &&
                isOnLevelLand(readIslandLevel(juicery), ...site.zone.centre) ? (
                    <Entity
                        key={site.purchase}
                        position={[site.sign[0], plateau, site.sign[1]]}
                    >
                        <TapBubbleAt kind={TapKind.Sale} index={index} />
                    </Entity>
                ) : null,
            )}
        </>
    );
}
