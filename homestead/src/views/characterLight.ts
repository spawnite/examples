import type { SpriteLightingOptions } from "@spawnite/engine/2d";
import { createContext } from "react";

//  Away from a lamp the farm's night lights a sprite with its dim moon and
//  fill alone, and the engine's night glow, 0.03 of the texel, leaves the
//  farmer and the enemies as dark as the grass. Pixel games lit at night
//  keep their cast above the ground: Eastward and Octopath Traveler light
//  their characters a step brighter than the scene, and Stardew Valley
//  darkens the world under an overlay its characters share. Unity's
//  Sprite-Lit and Godot's shaded Sprite3D leave a floor to the game.
/** How the farm's characters, its enemies and what they hold take the
 *  light: the engine's lit sprite with a night glow of their own colours,
 *  so they read on the dark grass and a lamp still lights them. The day
 *  keeps the engine's glow. */
export const characterLighting: SpriteLightingOptions = {
    emissiveIntensity: { night: 0.35 },
};

/** The light every character sprite under it takes: the farm's own by
 *  default, which the character view swaps for the engine's lit sprite
 *  where no sky lights the map, so the cave's own light holds at every
 *  hour of the outside clock. */
export const CharacterLightContext = createContext<
    true | SpriteLightingOptions
>(characterLighting);
