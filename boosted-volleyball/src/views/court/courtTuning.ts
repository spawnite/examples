import { Vector3 } from "three";
import { uniform } from "three/tsl";

//  The court look's live inputs, as uniforms every court material shares:
//  the look sliders of the tuning panel, and the ball's and the player's
//  car's places, which the lattice brightens round. The court's view writes them each frame.
//  This file imports no game module, since the materials load with the
//  game's plugins.

/** The lattice's strength, 1 the default and 0 none. */
export const latticeStrength = uniform(1);
/** The end faces' lowest row of panels: how strong its tint is, 0 to
 *  0.1, and whether it takes the half's colour (1) or a slate (0). */
export const endTint = uniform(0.05);
export const endTintTeam = uniform(0);
/** The cage's lit frame line, a trial: 0 none, 1 full. The glass draws
 *  it only when built with it. */
export const cageFrame = uniform(0);
/** 1 draws a ring on the floor straight under the ball, 0 none. */
export const ballRing = uniform(1);
/** The share of the end stands' seats taken, 0 for an empty stand. */
export const crowdDensity = uniform(0.6);
/** One on a playing court, zero on Home, setup and the flight course. */
export const matchView = uniform(1);
/** The sand's tone, 0 a deeper sand and 1 a paler one. */
export const sandTone = uniform(0.5);
/** The ball's centre, metres; far under the floor while there is none. */
export const ballAt = uniform(new Vector3(0, -1000, 0));
/** Height of the point directly under the ball on the rounded foot. */
export const ringRise = uniform(0);
/** The ball's radius, metres. */
export const ballRadius = uniform(0.9);
/** The player's own car, metres; far under the floor while there is none. */
export const carAt = uniform(new Vector3(0, -1000, 0));
