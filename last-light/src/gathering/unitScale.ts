import { readMaterialUnit, type Materials } from "./kinds";

//  A stored count kept before its material took its unit, multiplied once
//  as it loads, so a player's stock buys what it bought before. Each save
//  that keeps a count raises its version with a step that calls these,
//  and the player's bag, the engine's own save, is scaled once by
//  `bagUnits.ts`.

/** `count` of `item`, kept before the units, in its unit now. */
export function scaleStoredCount(item: string, count: number): number {
    return count * readMaterialUnit(item);
}

/** `stacks` kept before the units, each material's count in its unit
 *  now; an empty slot stays empty. */
export function scaleStoredStacks<
    Stack extends { item: string; count: number },
>(stacks: readonly (Stack | null)[]): (Stack | null)[] {
    return stacks.map((stack) =>
        stack
            ? { ...stack, count: scaleStoredCount(stack.item, stack.count) }
            : null,
    );
}

/** `amounts`, kept by material name before the units, in units now. */
export function scaleStoredAmounts(
    amounts: Readonly<Record<string, number>>,
): Materials {
    const scaled: Record<string, number> = {};
    for (const [item, count] of Object.entries(amounts))
        scaled[item] = scaleStoredCount(item, count);
    return scaled;
}

/** A bag's record as the inventory's save keeps it, its slots and its
 *  named groups' slots. */
interface StoredBag {
    slots: readonly ({ item: string; count: number } | null)[];
    slotGroups?: Readonly<
        Record<string, readonly ({ item: string; count: number } | null)[]>
    >;
}

/** A bag's record kept before the units, each material's count in its
 *  unit now, its other fields as they were. */
export function scaleStoredBag<Bag extends StoredBag>(bag: Bag): Bag {
    return {
        ...bag,
        slots: scaleStoredStacks(bag.slots),
        ...(bag.slotGroups && {
            slotGroups: Object.fromEntries(
                Object.entries(bag.slotGroups).map(([group, slots]) => [
                    group,
                    scaleStoredStacks(slots),
                ]),
            ),
        }),
    };
}
