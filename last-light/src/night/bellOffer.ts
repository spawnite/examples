import {
    findCharacter,
    measureLength,
    readLocalPlayer,
    readPlayerId,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait, isGroupMember } from "../group/group";
import { findGroupHome, readLanternLight } from "../lantern/lantern";
import { readBellWait } from "./homeNight";
import { readCircleMetres } from "./list";
import { NightBillTrait } from "./setup";

/** The local member's Start offer and whether they are in their home's
 *  night circle. The owner bill carries the clock beyond its lantern. */
export function readBellOffer(world: World, group: Entity | null) {
    const player = readLocalPlayer(world);
    if (!player || !group) return null;
    const bill = player.get(NightBillTrait);
    if (
        !bill?.wait ||
        bill.home !== group.get(GroupTrait)?.id ||
        !isGroupMember(group, readPlayerId(player))
    )
        return null;
    const home = findGroupHome(world, group);
    if (!home) return null;
    const seconds = readBellWait(world, home, bill.wait)?.offeredSeconds ?? 0;
    if (seconds === 0) return null;
    const feet = findCharacter(world, player)?.get(TransformTrait)?.position;
    const light = readLanternLight(world, home);
    return {
        seconds,
        isInCircle:
            !!feet &&
            !!light &&
            measureLength(
                feet.x - light.position.x,
                feet.z - light.position.z,
            ) <= readCircleMetres(light.radius),
    };
}
