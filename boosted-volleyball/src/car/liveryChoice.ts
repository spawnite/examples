//  The livery switch, in a module of its own so a test can pin either
//  mode without the shipped value.

/** Whether a player can choose a livery: off until art exists for at
 *  least two, and the one place that turns on the Garage's control, the
 *  room's `setLivery` and the first look's livery. */
export const isLiveryChoiceOn = false;
