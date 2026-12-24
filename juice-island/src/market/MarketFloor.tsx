import {
    box,
    Entity,
    GroundHeights,
    GroundHeightsBlend,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { plateau } from "../land/layout";
import { counterSize, marketSpots } from "./layout";
import { compostAnchor } from "./grove/anchors";
import { isBuilt, MarketSite } from "./market";
import {
    homeWalls,
    openWalls,
    readMarketHeights,
    readShoreStage,
    ShoreStage,
} from "./shore";
import { standFoot } from "./stand/anchors";
import { useMarket } from "./useMarket";

// Stand on the southern face of a display to stock it from the aisle.
export const displays = [
    { site: MarketSite.Till, at: standFoot(marketSpots.till), ...counterSize },
    {
        site: MarketSite.Shelf,
        at: standFoot(marketSpots.shelf),
        width: 2.4,
        depth: 0.94,
    },
    {
        site: MarketSite.Rack,
        at: standFoot(marketSpots.rack),
        width: 2.4,
        depth: 0.94,
    },
    {
        site: MarketSite.OrangeBin,
        at: standFoot(marketSpots.orangeBin),
        width: 2.4,
        depth: 0.94,
    },
    {
        site: MarketSite.PopCase,
        at: standFoot(marketSpots.popCase),
        width: 2.4,
        depth: 0.94,
    },
];

export function MarketFloor() {
    const map = requireHeightfieldMap(readMap("island"), "island");
    return (
        <>
            <GroundHeights
                height={readMarketHeights(map)}
                blend={GroundHeightsBlend.Min}
                ignoreMapPaint
            />
            <Walls />
            <Displays />
        </>
    );
}

// The barrel stands on the way to the freezer once the west side opens.
const barrel = 0.72;

/** The room and each page read the same purchase, so both open the same
 * ground on the tick it arrives. */
function Walls() {
    const market = useMarket();
    const isOpen = readShoreStage(market) === ShoreStage.Open;
    return (
        <>
            {(isOpen ? openWalls : homeWalls).map(([x, z, width, depth]) => (
                <Entity
                    key={[x, z, width, depth].join()}
                    position={[x, plateau + 1, z]}
                    collider={{ shape: box({ size: [width, 2, depth] }) }}
                />
            ))}
            {isOpen && market?.compost && (
                <Entity
                    position={[compostAnchor[0], plateau + 1, compostAnchor[2]]}
                    collider={{ shape: box({ size: [barrel, 2, barrel] }) }}
                />
            )}
        </>
    );
}

function Displays() {
    const market = useMarket();
    return (
        market &&
        displays.map(
            ({ site, at: [x, y, z], width, depth }) =>
                isBuilt(market, site) && (
                    <Entity
                        key={site}
                        position={[x, y + 1, z]}
                        collider={{
                            shape: box({ size: [width, 2, depth] }),
                        }}
                    />
                ),
        )
    );
}
