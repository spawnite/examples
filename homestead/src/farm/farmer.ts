import type { BindableKeyCode } from "@spawnite/engine/core";

//  The farmer runs by default and walks on a
//  toggle. Unreal's third-person template and Roblox move at their one top
//  speed with no key held, and Stardew Valley's farmer runs by default
//  (from memory). Unity's Starter Assets walk and sprint on a held Shift.
//  The farmer's drawn walk sets his feet's pace, so each speed plays it at
//  its own rate. Both are the maintainer's feel values.
/** The farmer's run, his pace with no key held, and his walk while the
 *  walk is toggled on, in metres a second. A phone's or a pad's stick
 *  sets the pace up to the run by its tilt. */
export const farmerSpeeds = { walk: 2.2, run: 4 } as const;

//  The sprite draws the pressed way on the step the key goes down, so the
//  body faces it on that step too, and a swing or a tool pressed as a tap
//  lifts goes the way the player sees. Past a half turn in one 240 Hz step,
//  754 radians a second, and finite: the room streams the movement settings
//  as JSON, which has no Infinity.
/** Radians a second that face the farmer the pressed way at once. */
export const atOnceTurnRate = 10_000;

//  Chosen by the agents, the maintainer to confirm at a play check: C, the
//  key the dash left for Shift, under the left hand beside the movement
//  keys. Not Caps Lock, which the system latches itself, and not Alt or
//  Ctrl, which a browser takes for its own shortcuts.
/** The key whose press walks the farmer, and whose next press runs him
 *  again. */
export const walkKey = "KeyC" satisfies BindableKeyCode;

//  Stardew Valley's horse runs about a third faster than its farmer
//  (from memory); the maintainer asked for faster travel within a map,
//  so the horse outruns the farmer's run by most of its pace again. A feel
//  value the maintainer sets in a play check.
/** The horse's canter with the farmer in the saddle, in metres a second. */
export const mountSpeed = 7;

/** The farmer's capsule, in metres: its radius and its whole height. */
export const farmerCapsule = { radius: 0.3, height: 1.8 } as const;
