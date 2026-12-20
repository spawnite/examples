import { readUnixSeconds, type World } from "@spawnite/engine/core";
import { formatClock } from "../hud/clock";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { findGroupHome, readLanternLight } from "../lantern/lantern";
import { readGroupRestLeft } from "../night/rest";
import { readPickedCall } from "../night/ringing";
import { isNightSettling, readBellWait } from "../night/homeNight";
import {
    formatPlace,
    placeReaderInRing,
    readStartState,
    readWindowFacts,
} from "../lantern/windowState";

//  What the map's valley card says of the reader's home night, in the
//  lantern's words: one clock, named by its event.

/** The home night's line on the valley card. */
export interface BellLine {
    words: string;
    isReady: boolean;
}

/** The home night of the group of the player of id `readerId`,
 *  `isRinging` while its night is being fought; null for a player in no
 *  group, or one whose group has no home and so no night. */
export function readBellLine(
    world: World,
    readerId: string,
    isRinging: boolean,
): BellLine | null {
    const groupEntity = findPlayerGroup(world, readerId);
    const group = groupEntity?.get(GroupTrait);
    if (!groupEntity || !group) return null;
    const home = findGroupHome(world, groupEntity);
    if (!home) return null;
    if (isRinging) return { words: "Under way", isReady: false };
    //  A dry lantern, a night still settling, a ring the room's bound holds
    //  and a day's nights already rung each keep the bell from ringing, as
    //  the bell's own card reads.
    const nowSeconds = readUnixSeconds(world);
    if (!readLanternLight(world, home)?.isLit)
        return { words: "Lantern out", isReady: false };
    if (isNightSettling(world, home))
        return { words: "Settling", isReady: false };
    const facts = readWindowFacts(world, home);
    const wait = facts ? facts.wait : readBellWait(world, home);
    if (wait)
        return wait.offeredSeconds > 0
            ? {
                  words: `Your turn ${formatClock(wait.offeredSeconds)}`,
                  isReady: true,
              }
            : {
                  words: wait.isPineHeld
                      ? `${formatPlace(wait.ahead + 1)} after the Pine`
                      : `${formatPlace(wait.ahead + 1)} in line`,
                  isReady: false,
              };
    const rest = readGroupRestLeft(group, nowSeconds);
    if (rest > 0)
        return { words: `Rests ${formatClock(rest)}`, isReady: false };
    //  The pick and what the lantern holds come with the bill alone.
    if (!facts) return { words: "Checking", isReady: false };
    const call = readPickedCall(group, facts.bill, nowSeconds);
    //  The day's track counts down to nightfall, so the card names it.
    if ("refusal" in call && call.refusal === "already-rung")
        return { words: "Free at nightfall", isReady: false };
    //  What the lantern still needs, as Start names it with the reader in
    //  the ring: the map reads the home from anywhere.
    const start = readStartState({
        ...facts,
        bill: placeReaderInRing(facts.bill, facts.account),
    });
    if (start.kind === "locked") return { words: "Not ready", isReady: false };
    return { words: "Ready", isReady: true };
}
