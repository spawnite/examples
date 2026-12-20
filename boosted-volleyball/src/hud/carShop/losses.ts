import { ProductOwnership, type ProductLoss } from "@spawnite/engine";
import { notInDeck } from "./words";

//  A worn product the platform took back, told on the shop or the garage,
//  never over play, as the platform's `losses` asks. Each line says only
//  what the loss proves.

/** What a notice reads of a loss. */
type LossRecord = Pick<ProductLoss, "slot" | "key" | "heldBy" | "revision">;

/** A loss's line, naming the item `name`. A Plus loss names no cause: no
 *  read says whether the player still subscribes, so the item may have
 *  left Plus, the game may have left it, or the membership ended. */
export function readLossText(loss: LossRecord, name: string): string {
    return loss.heldBy === ProductOwnership.Bought
        ? notInDeck.refunded(name)
        : notInDeck.plusLoss(name);
}

/** A loss's id: its slot, key and revision, so a loss of the same item
 *  again later is told again. */
export function readLossId(loss: LossRecord): string {
    return `${loss.slot}/${loss.key}/${loss.revision}`;
}
