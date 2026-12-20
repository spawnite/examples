import { hash32, hashNumbers } from "@spawnite/engine/core";

//  The draws that vary a node's yield and its strokes' pay. Each is a hash
//  of the node's site, so the room and the player's page read one answer
//  with nothing sent, and a room that restarts mid-harvest goes on as it
//  would have.

/** Keep the two draws apart from each other and from every other hash of a
 *  site. */
const yieldSalt = 0x5949_4c44;
const strokeSalt = 0x5354_524b;

/** The draw, from 0 to 1, of how much the node at `siteId` holds. */
export const readYieldRoll = (siteId: string) =>
    hashNumbers(hash32(siteId), yieldSalt);

/** The draw, from 0 to 1, of what the stroke that takes the node at
 *  `siteId` to `after` health pays. */
export const readStrokeRoll = (siteId: string, after: number) =>
    hashNumbers(hash32(siteId), after, strokeSalt);
