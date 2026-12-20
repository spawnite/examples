import type { CharacterController, MovementSettings } from "@spawnite/engine";
import { CharacterPreset } from "./kits/diorama-village/characters";

/** The look of the player's character: the kit's adventurer. Its weapon
 *  layers take the same seed, so they idle in step with it. */
export const playerAppearance = {
    kind: CharacterPreset.Adventurer,
    seed: 7,
} as const;

//  Hades' Zagreus reaches full speed and stops within a frame or two
//  (from memory), so a dodge or a swing lands where the player aimed.
//  The engine's Responsive default takes a tenth of a second each way,
//  Fortnite's feel; this is about four times sharper. Feel values the
//  maintainer sets in a play check.
/** How the adventurer runs, stops and turns: full speed in 0.04 s, a stop
 *  in 0.03 s, and a turn right round in under a tenth of a second. */
export const adventurerMovement = {
    speed: 5,
    acceleration: 125,
    deceleration: 170,
    turnRate: 40,
} as const satisfies Partial<MovementSettings>;

//  Link's Awakening DX's Roc's Feather (its disassembly, read 2026-12-04):
//  17 px up and down in 33 updates, about 0.55 s on level ground. Here
//  0.6 m, and gravity at 1.62 times the scene's 9.8 m/s² brings it down in
//  0.55 s, where the engine's 1.2 m jump at 1 g hangs a second.
/** How the adventurer jumps: a 0.6 m hop of 0.55 s. */
export const adventurerJump = {
    jumpHeight: 0.6,
    gravityScale: 1.62,
} as const satisfies Partial<CharacterController>;
