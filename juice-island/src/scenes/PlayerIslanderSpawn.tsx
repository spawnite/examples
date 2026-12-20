import {
    CharacterSpawn,
    Views,
    type LocalPlayerRingOptions,
} from "@spawnite/engine";
import { IslanderRing } from "../views/WorkerRing";
import { readCrewColour, useSelfId } from "../hud/crew";
import { plateau } from "../land/layout";
import { carryPlacements } from "../juice/cargo";
import { readIslandLevel } from "../juice/upgrades";
import { readArrival } from "../land/shores";
import { useJuicery } from "../views/ChainViews";

//  Where each crew player's islander stands as it joins, the player's
//  character, which the room spawns for whoever may spend the treasury.
//  It alone wears the cream sun hat, over azure or a shop outfit; the ring
//  at its feet, in the player's own colour, tells it from a crewmate's.

/** From the tycoon camera's opening view a character stands about 25 pixels tall,
 *  so the ring is wider than the engine's. */
const islanderRing: LocalPlayerRingOptions = {
    radius: 0.75,
    width: 0.5,
    opacity: 0.95,
};

export function PlayerIslanderSpawn() {
    const selfId = useSelfId();
    //  On the island's land at its level: the dock's beach is sea until
    //  level 3.
    const [x, z] = readArrival(readIslandLevel(useJuicery()));
    return (
        //  Facing north, up the main path toward the presses.
        <CharacterSpawn
            position={[x, plateau, z]}
            facing={0}
            model="player"
            carryPlacements={carryPlacements}
            localPlayerRing={
                selfId
                    ? { ...islanderRing, color: readCrewColour(selfId) }
                    : islanderRing
            }
        >
            {({ entity }) => (
                <Views>
                    <IslanderRing islander={entity} />
                </Views>
            )}
        </CharacterSpawn>
    );
}
