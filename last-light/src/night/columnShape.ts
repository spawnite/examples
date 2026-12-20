//  The first bell's column's shape, apart from its renderer code, so the
//  plain column that stands while that code loads reads it from the first
//  load.

/** The column's shape, in metres. */
export const columnShape = {
    /** The lid, where the wall turns into its cap, over the forest's
     *  crowns, so a player sees it from across the valley. */
    lidHeight: 80,
    /** The cap's height over the lid: the column's head, a round cloud
     *  that rolls over at its edge, as a storm cloud's top. */
    capHeight: 30,
    /** The wall stands at its reach to this height over the highest
     *  ground under its rim, and swells over it, by `midSwell` up its
     *  height and by `headSwell` more under the lid, so its head is the
     *  widest of it. */
    swellFrom: 8,
    midSwell: 1,
    headSwell: 0,
    /** The wall's reach under its lantern's foot, so where the ground
     *  falls away down a slope no gap opens under it: the forest edge's
     *  steepest claims drop about 15 m over the column's width. */
    footDepth: 40,
    /** The most a billow pushes the wall out under the lid, rising from
     *  none at `swellFrom` over the ground, and the cap past its shape:
     *  where a character stands the wall stands at its reach, still. */
    headBillow: 5,
    capBillow: 7,
    /** The skirt's reach past the wall, and its top over the ground:
     *  under the 0.8 m a crouching character hides behind. */
    skirtReach: 16,
    skirtTop: 0.7,
} as const;
