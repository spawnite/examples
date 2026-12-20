/** Metres from a page's character within which the room sends it every
 *  entity, as `defineRoom`'s `interest` sets it: the low end of the design
 *  page's 60 to 80 m. A concealing plant draws whole at least this far, so
 *  it hides a character from every page that holds the character. */
export const interestRadius = 60;

/** Metres from a page's camera within which it plays a runner's burst:
 *  the creatures' own reach, as the page holds and draws none past it,
 *  while every page hears every siege's bursts. */
export const burstSeenReach = interestRadius;

/** Players online in one world at once, the design page's hundred: the
 *  room's player cap. */
export const worldPlayerCap = 100;
