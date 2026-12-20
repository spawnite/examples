/** The scale the thrower is drawn at over the common's body: a head
 *  taller, 2.02 m to the common's 1.79, so its outline reads apart. */
export const throwerScale = 1.13;

/** The heavy's draw scale: its 2.6 m over the common's 1.79. */
export const heavyScale = 2.6 / 1.79;

/** A guardian's scale over the heavy's body, about 4.2 m to the heavy's
 *  2.6: a boss a player reads at a glance from 20 m, as Valheim's Eikthyr
 *  stands over its deer (from memory). An estimate for the play check.
 *  ponytail: a kind's row bakes this into its draw, capsule and zones;
 *  once the heavy moves to bone zones, which follow only the scale an
 *  entity's `TransformTrait` carries, the scale moves onto the entity and
 *  the herd reads it from there. */
export const guardianScale = 1.6;

/** The warden's scale over the heavy's body, the Pine's boss and the
 *  Heart's guardian: about 5.7 m to its head, so it stands over the Pine's
 *  fort as a boss. Its draw, its gait, its capsule and its zones all take
 *  it. */
export const wardenScale = 2.2;

/** Radius of the Warden's movement capsule at its authored scale. */
export const wardenBodyRadius = 1.12 * wardenScale;
