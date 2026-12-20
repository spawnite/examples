//  How a reader of the car's record tells a new move from one a room
//  correction shows again. The step stamps each move with the game seconds
//  of the tick it ran the press on, and a reader keeps the newest date of
//  each kind it read. A move plays when the record's state turns it on and
//  its date is new: a correction that replays the press on its own tick
//  sets the same date, and one that restores an earlier move shows an older
//  date. Game seconds are the room's one timeline and never run back.
//  ponytail: the room dates a late press with the tick it applies it.
//  A correction can replay that move if it shows an earlier record or a
//  jump count that looks like a fresh jump. If the view never draws the
//  off frame, or first sees the move during a set-down of more than 3 m,
//  it records the date without playing the move. A later correction then
//  leaves that move unplayed. Keying playback to the original press tick
//  would let the view distinguish new moves from replays without relying
//  on a state transition.

/** The moves a car's record dates. */
export type DatedMove = "jump" | "secondJump" | "flip" | "boost";

/** Two dates closer than this are one move, seconds: a quarter of a tick,
 *  far over the record's rounding and under the tick between two
 *  presses. */
const sameMoveSeconds = 1 / 240;

/** Whether the move dated `at` in the record, negative for none, is new
 *  against `newest`, the newest of its kind read: later than it. */
export function isNewMove(at: number, newest: number) {
    return at >= 0 && at >= newest + sameMoveSeconds;
}

/** The newest date of a kind once `at` is read: an earlier or absent date
 *  leaves it, and a later one takes its place, whether it played or not. */
export function readNewestMove(at: number, newest: number) {
    return at > newest ? at : newest;
}
