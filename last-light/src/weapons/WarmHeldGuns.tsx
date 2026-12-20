import { WarmCopies } from "@spawnite/engine";
import { weaponIds } from "./arms";
import type { GunParts } from "./heldParts";
import { HeldGunModel } from "./HeldGunModel";
import { GunFinish } from "./gunFinish";
import { readSceneSetting } from "../scenes/sceneTime";

/** Moving parts nobody moves: the warm copies' groups land here. */
const stillParts: GunParts = {
    hinge: null,
    hammer: null,
    bolt: null,
    clip: null,
    round: null,
};

/** A hidden copy of every gun as a hand holds it, so the loading screen
 *  builds the instanced draw each gun's parts draw through in other
 *  players' hands, and a crowd that joins mid-room draws its guns batched
 *  from its first frame rather than plain while their programs build, in
 *  every finish, so a finish that first comes into view, or a keeper who
 *  joins wearing one, draws batched too. A second copy of each warms the
 *  plain draw the local player's own hand keeps, so the player's first
 *  draw of a gun in a finish just equipped finds its program built. The
 *  page's `?warmHeld=off` leaves them out, for a row of a game that warms
 *  nothing, and `?warmHeld=plain` warms the plain guns alone, for the row
 *  that prices the finishes. */
export function WarmHeldGuns() {
    const warm = readSceneSetting("warmHeld", "WARM_HELD")?.value;
    if (warm === "off") return null;
    const finishes =
        warm === "plain" ? [GunFinish.Plain] : Object.values(GunFinish);
    const copies = finishes.flatMap((finish) =>
        weaponIds.map((gun) => (
            <HeldGunModel
                key={`${finish}-${gun}`}
                gun={gun}
                parts={stillParts}
                finish={finish}
            />
        )),
    );
    return (
        <>
            <WarmCopies held>{copies}</WarmCopies>
            <WarmCopies>{copies}</WarmCopies>
        </>
    );
}
