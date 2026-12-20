/** The practice modes the room can start. */
export enum DrillKind {
    /** The ball held at the free-play hold, back there a second after it
     *  lands. */
    FreePlay = "free-play",
    /** The ball machine sets the ball at the net for the player to
     *  smash. */
    Smash = "smash",
    /** The machine drives the ball into the player's half to dig. */
    Dig = "dig",
    /** The machine banks the ball off the side wall to read. */
    WallRead = "wall-read",
    /** Practice from the server's spot with the match's held ball. */
    Serve = "serve",
    /** The ball hangs still near the net on the spawn's half until a car
     *  touches it, for the jump and flip into a smash, and the drill
     *  resets a moment after it lands. */
    Hang = "hang",
}
