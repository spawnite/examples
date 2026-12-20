import { RoundKind, roundTiers } from "./arms";

//  What a gun's ammo slot shows, and the damage line a crafted round's
//  slot and the task list say, from the round tiers' multipliers.

/** What the slot reads of one gun: its rounds loaded and their kind, the
 *  kind its family chose, and the rounds of a kind in the bag, endless for
 *  plain. */
export interface AmmoSlotFacts {
    loaded: number;
    loadedKind: RoundKind;
    chosen: RoundKind;
    inBag: (kind: RoundKind) => number;
}

/** What the slot shows: the kind the gun fires now, its count in the bag,
 *  the kind the next reload loads where it differs, and the chosen kind
 *  where none of it is left. */
export interface AmmoSlotView {
    kind: RoundKind;
    count: number;
    next: RoundKind | null;
    outOf: RoundKind | null;
}

/** The slot of a gun with `facts`: the kind loaded while the gun holds
 *  rounds, else the kind its next reload loads, which is the chosen kind
 *  while the bag holds it and plain, which never runs out, once it is
 *  gone. */
export function readAmmoSlot({
    loaded,
    loadedKind,
    chosen,
    inBag,
}: AmmoSlotFacts): AmmoSlotView {
    const isChosenLoaded = loaded > 0 && loadedKind === chosen;
    const isChosenHeld = isChosenLoaded || inBag(chosen) > 0;
    const nextLoad = isChosenHeld ? chosen : RoundKind.Plain;
    const kind = loaded > 0 ? loadedKind : nextLoad;
    return {
        kind,
        count: inBag(kind),
        next: loaded > 0 && nextLoad !== loadedKind ? nextLoad : null,
        outOf: isChosenHeld ? null : chosen,
    };
}

/** How much more damage `kind` deals to the Ashen than a plain round, in
 *  words, such as "50% more damage to the Ashen than plain rounds", from
 *  its tier's multiplier; null for plain. */
export function readRoundGainLine(kind: RoundKind): string | null {
    const percent = Math.round((roundTiers[kind].creatureMultiplier - 1) * 100);
    return percent > 0
        ? `${percent}% more damage to the Ashen than plain rounds`
        : null;
}
