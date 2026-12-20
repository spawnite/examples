import { defineTrait, Reach, type TraitRecord } from "@spawnite/engine/core";
import { Side } from "../rules/sides";

/** Marks a car whose team colour the private setup wrote: the side it
 *  painted and the colour the car showed before, so the setup gives that
 *  back when it closes and leaves a colour it never wrote alone. */
export const SetupPaintTrait = defineTrait(
    "courtSetupPaint",
    () => ({ painted: Side.Orange, previous: null as Side | null }),
    { reach: Reach.Authority },
);

type SetupPaint = TraitRecord<typeof SetupPaintTrait>;

/** The mark the setup keeps on a car that shows `shown` and stands on a
 *  seat of `side`, which the setup writes with the colour; null where the
 *  car already shows `side` and the setup writes nothing. While the car
 *  still shows the setup's last paint, the mark keeps the colour from
 *  before it. Otherwise another write came since, and the colour it left,
 *  or none, is the one to give back. */
export function readSetupPaint(
    shown: Side | undefined,
    side: Side,
    mark: SetupPaint | undefined,
): SetupPaint | null {
    if (shown === side) return null;
    const isOwnPaint = mark !== undefined && shown === mark.painted;
    return {
        painted: side,
        previous: isOwnPaint ? mark.previous : (shown ?? null),
    };
}

/** The colour a car the setup marked shows once the setup closes: what it
 *  showed before, or none, while it still shows the setup's colour, and
 *  `shown` where a later write replaced the setup's. */
export function readColorAfterSetup(
    shown: Side | undefined,
    mark: SetupPaint,
): Side | null {
    return shown === mark.painted ? mark.previous : (shown ?? null);
}
