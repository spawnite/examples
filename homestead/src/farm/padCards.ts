/** What a pad's card row knows of one card: whether a press acts on it,
 *  and whether the panel lights it as the one to take. */
export interface PadCard {
    /** A press acts on it: not a disabled offer, nor a request the bag
     *  falls short of. */
    isPressable: boolean;
    /** The panel lights it, such as the crop a stake grows. */
    isLit: boolean;
}

/** The index of the card a pad's row starts on: the lit one a press acts
 *  on, else the first a press acts on. None where a press acts on no
 *  card, so the row is not stepped into and the stick keeps the player's
 *  character. */
export function findPadStart(cards: readonly PadCard[]): number | undefined {
    const lit = cards.findIndex((card) => card.isLit && card.isPressable);
    if (lit >= 0) return lit;
    const first = cards.findIndex((card) => card.isPressable);
    return first >= 0 ? first : undefined;
}
