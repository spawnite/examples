import { isInWedge, readDepthPastLine } from "../gathering/bands";

//  Where player damage is on, and the home line. Every player who stands
//  where player damage is on is hot, so the hit rule lets a hot player hit
//  them, as `rule.ts` says; a marked player is hot past the line too.
//  Player damage is on in the wedge, a third of the turn, from its setback
//  past the line, in every world.
//  The hit rule and the cargo bag's opener read it; a claim's light is the
//  hit rule's own refusal, not this zone's.

/** Whether `position` lies in the PvP zone: the wedge, a third of the
 *  turn, from its setback past the line, where player damage is on and
 *  every player is hot. */
export function isInPvpZone(position: { x: number; z: number }): boolean {
    return (
        readDepthPastLine(position.x, position.z) > 0 &&
        isInWedge(position.x, position.z)
    );
}

/** Whether `position` lies past the home line, in the dark. */
export function isPastHomeLine(position: { x: number; z: number }): boolean {
    return readDepthPastLine(position.x, position.z) > 0;
}
