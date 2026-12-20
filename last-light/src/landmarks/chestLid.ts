//  The landmark chest's lid on its hinge: shut while the chest is offered,
//  thrown back once it is emptied, swung over a short time rather than
//  snapped, so the chest never swaps its model.

/** Radians the open lid stands thrown back past upright: 105°. */
export const chestLidOpen = (105 * Math.PI) / 180;

/** Seconds the lid takes to swing from shut to open. */
export const chestLidSeconds = 0.45;

/** The lid's share of its swing a frame `delta` seconds after one at
 *  `share`, toward open while `isOpen`, toward shut otherwise. */
export function stepChestLid(
    share: number,
    isOpen: boolean,
    delta: number,
): number {
    const step = Math.max(delta, 0) / chestLidSeconds;
    return isOpen ? Math.min(1, share + step) : Math.max(0, share - step);
}

/** The lid's turn in radians at `share` of its swing: quick off the rim
 *  and settling as it comes to rest, as a thrown-back lid does. */
export const readChestLidTurn = (share: number) =>
    chestLidOpen * (1 - (1 - share) ** 3);
