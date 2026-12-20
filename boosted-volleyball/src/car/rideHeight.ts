/** Where the box's centre rides above the floor. */
export const carRideHeight = 0.35;
/** Where the sprung car's centre of mass is set down: Rocket League's
 *  spawn height, a hair over where its springs hold it. */
export const sprungSpawnHeight = 0.17;
/** How far the drawn body's centre stands over the sprung car's centre of
 *  mass, in the car's frame: the ride height the model was built for less
 *  the centre's height at rest. */
export const sprungBodyLift = carRideHeight - sprungSpawnHeight;
