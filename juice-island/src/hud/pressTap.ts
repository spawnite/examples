import { findCharacter, type Entity, type World } from "@spawnite/engine";
import { findTapOrder, TapKind } from "../controls/tap";
import { OrderKind } from "../workers/helpers";
import { isThingFull } from "../workers/orderState";
import { findHandsRefusal } from "../workers/workers";
import { findSeated } from "./crew";
import { findQueued } from "./QueueLine";

export interface PressTapOptions {
    press: number;
    player: Entity | undefined;
}

/** The guide and bubble can offer the same job. A tap on an order
 * already in the queue would cancel it. Both jobs share one press. */
export function readPressTap(world: World, { press, player }: PressTapOptions) {
    const target = { kind: TapKind.Press, index: press };
    if (
        isThingFull(world, { kind: OrderKind.Carry, index: press }) ||
        findQueued(world, player, target)
    )
        return;
    const self = findSeated(world, player);
    return findTapOrder(world, target, self && findCharacter(world, self))
        ?.kind;
}

/** A boat reserves the bottles even while this player cannot send a loader. */
export function canSuggestLoad(world: World, player: Entity | undefined) {
    const self = findSeated(world, player);
    return (
        !!self &&
        !findQueued(world, self, { kind: TapKind.Boat, index: 0 }) &&
        !findHandsRefusal(world, self, OrderKind.Load)
    );
}
