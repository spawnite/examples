//  Its own module, since the compass, the map and the world marks read it
//  and the starter chain's imports reach them.

/** A place a starter step names, which the tracker, the world marker,
 *  the compass and the map mark with one glyph. */
export enum StepPlace {
    /** The nearest open ground, where the first lantern may stand. */
    Plot = "plot",
    /** The group's home lantern. */
    Home = "home",
    /** The nearest stand of wood inside the line. */
    Wood = "wood",
    /** The nearest ore outcrop inside the line. */
    Ore = "ore",
    /** The first trip's burnt camp past the line, which the step names. */
    Camp = "camp",
    /** A watch fort whose guardian pays a spark, which the step names. */
    Fort = "fort",
    /** The stash chest on the Pine's plaza. */
    Pine = "pine",
}
