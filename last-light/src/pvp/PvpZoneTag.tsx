import {
    Hud,
    TransformTrait,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import { StatusLine, StatusTone } from "../hud/StatusLine";
import { isInClaimLightAt } from "./light";
import { isInPvpZone } from "./zone";

//  The HUD's standing tag while the local player stands where player
//  damage is on: a status in the vitals column, as Rust stacks its states
//  over its vitals and shows its safe zone while the player stands in it.
//  The crossing's line, `PvpZoneLine`, speaks for a few seconds; this tag
//  stays, since the zone's setback arc carries no stones. In a claim's
//  light no hit lands, as the hit rule refuses there, so the tag says so.

/** Where the tag stands in the vitals column: over the healing line's 0.75,
 *  and over the health. */
const tagOrder = 0.6;

/** The tag, while the local character stands where player damage is on. */
export function PvpZoneTag() {
    const character = useCharacter();
    const state = useWorldRead((read) => {
        const at = character?.get(TransformTrait)?.position;
        if (!at || !isInPvpZone(at)) return null;
        return { isSafe: isInClaimLightAt(read, at.x, at.z) };
    });
    if (state === null) return null;
    const { isSafe } = state;
    return (
        <Hud>
            <StatusLine
                order={tagOrder}
                icon="swords"
                label="PvP zone"
                tone={isSafe ? StatusTone.Rest : StatusTone.Danger}
                detail={isSafe ? "Safe in this light" : "Players can fight you"}
                isRisk={!isSafe}
            />
        </Hud>
    );
}
