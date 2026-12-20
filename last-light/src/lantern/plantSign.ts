import {
    measureLength,
    readPlayerId,
    readPlayerName,
    readPlayers,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "../group/group";
import { LanternRefusal, readSpacing } from "./claims";
import {
    readLanternTitle,
    reservationRadius,
    type LanternLight,
} from "./lantern";

//  The plant tool's sign: what the plate under the crosshair says, and
//  which home the ghost lights when its land would crowd one. It reads
//  the placement verdict and the crowded list `claims.ts` gives, and never
//  judges a planting itself.

/** The name of `group`'s leader while the leader is in the room, else
 *  null. */
function readLeaderName(world: World, group: Entity): string | null {
    const leader = group.get(GroupTrait)?.leader ?? "";
    const seated = leader
        ? readPlayers(world).find((player) => readPlayerId(player) === leader)
        : undefined;
    return seated ? readPlayerName(seated) : null;
}

/** What the sign names the crowded land nearest `x`, `z`, such as "Ada's
 *  home", or null where `crowded` is empty: read each frame, so a leader
 *  who leaves or hands the lead on changes it at once. */
export function readSignBlocker(
    world: World,
    crowded: readonly LanternLight[],
    x: number,
    z: number,
    readerGroup: Entity | null,
): string | null {
    const nearest = findNearestBlocker(crowded, x, z);
    return nearest
        ? readLanternTitle(
              {
                  isReaders: nearest.group === readerGroup,
                  ownerName: readLeaderName(world, nearest.group),
              },
              true,
          )
        : null;
}

/** The crowded lantern nearest `x`, `z`, the one the sign names. */
export function findNearestBlocker(
    crowded: readonly LanternLight[],
    x: number,
    z: number,
): LanternLight | null {
    let nearest: LanternLight | null = null;
    let best = Infinity;
    for (const light of crowded) {
        const away = measureLength(light.position.x - x, light.position.z - z);
        if (away < best) {
            best = away;
            nearest = light;
        }
    }
    return nearest;
}

/** Metres from `light`'s post to the line the ghost's land must stay
 *  outside, for a lantern planted by `playerId`: its land and, for a
 *  stranger's, the woods kept between. */
export function readBlockerBoundary(
    light: LanternLight,
    playerId: string,
): number {
    return readSpacing(light, playerId) - reservationRadius;
}

/** The plate's line for a refusal: the crowded home by name where the
 *  verdict is another's land and the page knows which, else the
 *  refusal's own line. */
export function readRefusalLine<Refusal extends string>(
    refusal: Refusal,
    blocker: string | null,
    lines: Readonly<Record<Refusal, string>>,
): string {
    return refusal === LanternRefusal.OthersLand && blocker
        ? `Too near ${blocker}`
        : lines[refusal];
}
