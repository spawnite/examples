import type { ColorRepresentation } from "three";

//  The home's look that a game sets for the homes its kit builds.

/** The stains a gable roof's shakes take, multiplied onto their weathered
 *  grey, one per home by its owner: the bare silvered wood, a cedar
 *  red-brown and a dark moss grey, earthy as the forest's palette is. A
 *  game sets its own list; white keeps the bare wood. */
export const roofColors: readonly ColorRepresentation[] = [
    "#ffffff",
    "#c2a08c",
    "#97a08c",
];

/** The stain a home's roof takes from its owner's player id: the same
 *  owner's roofs always alike, the owners spread evenly over the stains,
 *  and a roof with no owner, such as a scene's fixture, the first. A game
 *  that lets a player pick a colour returns the pick here. */
export function readRoofColor(owner: string): ColorRepresentation {
    if (owner === "") return roofColors[0];
    //  FNV-1a over the owner's id, so every page agrees.
    let hash = 2166136261;
    for (let index = 0; index < owner.length; index++) {
        hash ^= owner.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return roofColors[(hash >>> 0) % roofColors.length];
}
