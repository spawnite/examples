//  Where each player's spot stands in the lantern window's grid while the
//  window is open: a spot keeps its slot as others join, leave or step out,
//  a leave leaves a gap, and a join takes the first gap.

/** The grid's slots after `accounts`, in the order the window ranks them,
 *  given the slots the window last drew: each account where it stood, a
 *  new one in the first free slot, and null for a gap. Gaps at the end
 *  stay too, so a scrolled grid keeps its height while the window is open. */
export function placeSpots(
    previous: readonly (string | null)[],
    accounts: readonly string[],
): (string | null)[] {
    const present = new Set(accounts);
    const slots = previous.map((account) =>
        account !== null && present.has(account) ? account : null,
    );
    const placed = new Set(slots);
    for (const account of accounts) {
        if (placed.has(account)) continue;
        const gap = slots.indexOf(null);
        if (gap === -1) slots.push(account);
        else slots[gap] = account;
        placed.add(account);
    }
    return slots;
}
