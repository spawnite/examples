import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { useJuicery } from "../views/ChainViews";
import { box, Entity, useQuery, useTrait } from "@spawnite/engine";
import { BoatState, BoatTrait } from "../dock/boat";
import {
    boatAlong,
    boatDeck,
    calculateDockPoint,
    deckEnd,
    deckHalfWidth,
    deckStart,
    deckTop,
    dockTurn,
    gangplankAcross,
} from "../land/layout";

//  Floors under what the island draws with no collider: the dock's planks,
//  and the moored boat's open deck where its crates stand, which goes
//  with the boat, and the gangplank between them the deckhand walks ashore
//  on. The islanders work on them; no player's character walks the
//  island, so nothing keeps one off the boat.

/** Half the gangplank's floor along the dock: wider than the board it
 *  floors, since the navmesh's bake erodes a walker's radius off each
 *  side, and a board-wide floor leaves the deck an island of its own. */
const gangplankFloorHalf = 0.8;

/** A slab's depth under the deck it floors. */
const floorDepth = 0.3;

interface FloorProps {
    /** Metres along the dock from its foot to the slab's ends. */
    along: [from: number, to: number];
    /** Metres across it, toward its east side, to the slab's centre. */
    across: number;
    /** Metres wide. */
    width: number;
    /** The height of its top. */
    top: number;
}

function Floor({ along: [from, to], across, width, top }: FloorProps) {
    const [x, , z] = calculateDockPoint({
        along: (from + to) / 2,
        across,
        height: top,
    });
    return (
        <Entity
            position={[x, top - floorDepth / 2, z]}
            rotation={[0, dockTurn, 0]}
            collider={{ shape: box({ size: [width, floorDepth, to - from] }) }}
        />
    );
}

export function DockFloors() {
    const [entity] = useQuery(BoatTrait);
    const isMoored = useTrait(entity, BoatTrait)?.state === BoatState.Moored;
    //  The dock stands from the level that opens it.
    if (!isFeatureOpen(useJuicery(), IslandFeature.Dock)) return null;
    return (
        <>
            <Floor
                along={[deckStart, deckEnd]}
                across={0}
                width={deckHalfWidth * 2}
                top={deckTop}
            />
            {isMoored && (
                <>
                    <Floor
                        along={[11, 14]}
                        across={4}
                        width={2.6}
                        top={boatDeck}
                    />
                    <Floor
                        along={[
                            boatAlong - gangplankFloorHalf,
                            boatAlong + gangplankFloorHalf,
                        ]}
                        across={(gangplankAcross[0] + gangplankAcross[1]) / 2}
                        width={gangplankAcross[1] - gangplankAcross[0]}
                        top={(deckTop + boatDeck) / 2}
                    />
                </>
            )}
        </>
    );
}
