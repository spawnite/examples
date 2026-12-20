//  Homestead's kit's bridge has no rail that breaks a span at a time, so
//  this holds only the check the world damage asks of a rail.
//  ponytail: no Homestead bridge breaks; it goes when the kit's bridge
//  takes a breakable rail, or the refactor drops the marks' rail rule.

/** The slab along each rail's span that keeps a character on the deck,
 *  its metres high and deep. */
const railEdge = { height: 1, depth: 0.24 };

/** Whether `shape` is one of a bridge's rail edges, which a game may let
 *  break a span at a time while its deck stays. */
export function isBridgeRail(shape: unknown) {
    const size = (shape as { size?: readonly number[] } | undefined)?.size;
    return size?.[1] === railEdge.height && size[2] === railEdge.depth;
}
