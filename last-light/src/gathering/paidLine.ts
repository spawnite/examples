import type { EmbersPaid } from "./materials";

//  The line a payment says, from the room's own answer, so a player who
//  pays reads whether carried embers went or banked ones, and how many
//  the room took rather than how many the press asked.

/** The line a payment of embers says, such as "Fed 5 embers: 3 carried,
 *  2 banked.", or null where it took none. */
export function readPaidLine(
    verb: string,
    { carried, banked }: EmbersPaid,
): string | null {
    const count = carried + banked;
    if (count === 0) return null;
    const parts = [
        ...(carried > 0 ? [`${carried} carried`] : []),
        ...(banked > 0 ? [`${banked} banked`] : []),
    ];
    return `${verb} ${count} ${count === 1 ? "ember" : "embers"}: ${parts.join(", ")}.`;
}
