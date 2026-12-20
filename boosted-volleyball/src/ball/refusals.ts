//  Kept apart from the hit's handler, so the balls plugin reads it as it
//  is declared, before the handler's module, which imports the plugin.

/** Why the room refuses a hit. */
export enum HitRefusal {
    /** The car's body never touched the ball in the tick. */
    OutOfReach = "out-of-reach",
    /** Another car touched the ball first in the same tick. */
    BallTaken = "ball-taken",
    /** A late command from a car that made another hit meanwhile. */
    TouchGap = "touch-gap",
    /** The ball has landed, or the rally is over. */
    DeadBall = "dead-ball",
    /** The car plays no part in the ball's match, or in a lesson's set on
     *  its way to Kai. */
    NotInMatch = "not-in-match",
    /** The ball is held for the serve, which only the server releases:
     *  any other car passes through it. */
    NotServer = "not-server",
    /** A contact past the net wall's plane on a ball the car's own side
     *  launched: no block and no touch. */
    ReachOver = "reach-over",
}

/** Why the room refuses a creator's ball placement. */
export enum PlaceBallRefusal {
    InMatch = "in-match",
    /** The court has no ball yet. */
    NoBall = "no-ball",
    /** The drill in play puts a ball held there back on its own hold: free
     *  play holds only on the free-play hold, and the smash drill sets every
     *  held ball. */
    DrillHolds = "drill-holds",
    /** A hold or a launch at a point where the ball meets what its flight
     *  meets on a curved court: a wall, its curve or the net wall. */
    OutsideCourt = "outside-court",
}

/** Why the room refuses a set press. The whiff's cooldown follows a press
 *  with no ball in reach or on a ball too fast. */
export enum SetRefusal {
    /** The ball came faster than the set takes: a whiff. */
    BallTooFast = "ball-too-fast",
    /** No ball within the set's reach on the setter's side: a whiff. */
    OutOfReach = "out-of-reach",
    /** The set is still cooling down from the last set or whiff. */
    SetCooling = "set-cooling",
    /** The ball has landed, or the rally is over. */
    DeadBall = "dead-ball",
    /** The ball waits for the serve, which is another car's: only the
     *  server sets it or hits it until its serve leaves. */
    HeldServe = "held-serve",
    /** The setter's side has used its set in this possession. */
    SideSetSpent = "side-set-spent",
    /** The match did not seat the car, so its ball takes none of the car's
     *  presses, as it takes none of its hits. No cost. */
    NotInMatch = "not-in-match",
    /** Another car took the ball first in the same tick. */
    BallTaken = "ball-taken",
}

/** Why the room refuses a creator's slow feed to the car. */
export enum FeedBallRefusal {
    /** The court has no ball yet. */
    NoBall = "no-ball",
    /** The sender drives no car. */
    NoCar = "no-car",
    /** No slow feed fits between the car and the roof, or comes in under
     *  the fastest ball the set takes. */
    NoRoom = "no-room",
    /** A match plays the ball, in a match room or on the practice court:
     *  the feed is free play's. */
    InMatch = "in-match",
}
