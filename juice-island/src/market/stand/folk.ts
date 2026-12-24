/** Everyone in the market stands like a wooden toy: short legs, a stout
 * trunk and a big head that reads at a phone's size. Each share scales a
 * bone over its parent, so a hand grows by `hand` and a head by `crown`. */
export const folk = { body: 1.08, trunk: 1.3, head: 1.18 };
export const hand = folk.body * folk.trunk;
export const crown = hand * folk.head;

/** Limbs grow round but no longer, so every clip keeps its reach. Each
 * lower limb takes the girth of the one above it. */
const girths = { UpperArm: 1.42, UpperLeg: 1.32, Foot: 1.2 };
export const limbs = Object.entries(girths).flatMap(([part, girth]) =>
    ["L", "R"].map((side) => ({ part, side, girth })),
);
