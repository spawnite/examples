//  The night's boost: one slider of three steps, a bigger flame, then more
//  damage too, then more of both. Priced a head from the pot each
//  player wins, bought before the start and spent win or lose. One home for
//  its numbers, which the window, the night and the bench read.

/** The boost's slider. */
export enum BoostStep {
    None = 0,
    /** A bigger flame. */
    Flame = 1,
    /** The bigger flame and more damage. */
    FlameAndGun = 2,
    /** More of both. */
    More = 3,
}

/** Each step's name on its card, its need and the bench's tables. */
export const boostNames: Readonly<Record<BoostStep, string>> = {
    [BoostStep.None]: "No boost",
    [BoostStep.Flame]: "Bigger flame",
    [BoostStep.FlameAndGun]: "Flame and damage",
    [BoostStep.More]: "More of both",
};

/** Each step's flame and gun damage, as shares added, and its price a head
 *  as a share of the pot each player wins. Estimates the night bench sets:
 *  the first step near 10% of a head's pot, as the design page asks. */
const steps: Readonly<
    Record<BoostStep, { flame: number; gun: number; price: number }>
> = {
    [BoostStep.None]: { flame: 0, gun: 0, price: 0 },
    [BoostStep.Flame]: { flame: 0.2, gun: 0, price: 0.1 },
    [BoostStep.FlameAndGun]: { flame: 0.2, gun: 0.15, price: 0.25 },
    [BoostStep.More]: { flame: 0.4, gun: 0.3, price: 0.45 },
};

/** Every step, from none. */
export const boostSteps: readonly BoostStep[] = [
    BoostStep.None,
    BoostStep.Flame,
    BoostStep.FlameAndGun,
    BoostStep.More,
];

/** The night the boost first opens on: the nights to levels 2 and 3 teach
 *  the start and the first stake with no boost. */
export const boostFromLevel = 4;

/** Whether the night to `level` offers the boost. */
export const isBoostOpen = (level: number) => level >= boostFromLevel;

/** What `step` multiplies the night's full flame and a defender's hit on
 *  its creatures by. */
export const readBoostScale = (step: BoostStep) => ({
    flame: 1 + steps[step].flame,
    gun: 1 + steps[step].gun,
});

/** The embers `step` costs a head, from the pot each player wins on the
 *  night, rounded up. */
export const readBoostHeadPrice = (step: BoostStep, potEach: number) =>
    Math.ceil(potEach * steps[step].price);

/** The embers `step` costs a night of `heads` players. */
export const readBoostBill = (
    step: BoostStep,
    potEach: number,
    heads: number,
) => readBoostHeadPrice(step, potEach) * heads;

/** What `step` adds, one line a share on its card, from its own shares:
 *  the night's full flame, then a player's hit on the night's creatures.
 *  None for no boost. */
export function readBoostEffects(step: BoostStep): string[] {
    const { flame, gun } = steps[step];
    const percent = (share: number) => `+${Math.round(share * 100)}%`;
    return [
        ...(flame > 0 ? [`${percent(flame)} flame`] : []),
        ...(gun > 0 ? [`${percent(gun)} damage`] : []),
    ];
}
