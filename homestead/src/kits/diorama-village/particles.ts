//  The kit's particle presets, the asset library's own effects: the kit's
//  objects play them, and a scene's Particles must hold them.
import dustMotes from "@spawnite/assets/particles/dust-motes.json";
import dustPuff from "@spawnite/assets/particles/dust-puff.json";
import embers from "@spawnite/assets/particles/embers.json";
import fallingLeaves from "@spawnite/assets/particles/falling-leaves.json";
import fallingPetals from "@spawnite/assets/particles/falling-petals.json";
import fireflies from "@spawnite/assets/particles/fireflies.json";
import gustGrit from "@spawnite/assets/particles/gust-grit.json";
import gustPetals from "@spawnite/assets/particles/gust-petals.json";
import gustStreaks from "@spawnite/assets/particles/gust-streaks.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import libraryRisingSmoke from "@spawnite/assets/particles/rising-smoke.json";
import { LinearFilter } from "three";

//  The library's rising smoke draws a square puff with a dithered rim,
//  which reads as a grey square wherever a plume passes near the camera.
//  The kit's draws a round puff, opaque to 3 texels from its middle and
//  fading smoothly to its 7.5, sampled smoothly. It holds as much alpha as
//  the square, so a plume at the play camera's distance keeps its weight.
const softPuff =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABEUlEQVR4AaXBMWvqUBgA0GO4FCtRyFgEae32hkL7B97/X57g1KUigeDQIaASJct9ga9gixQKPWeUc/YbybURbjHFWDjjgBOyT5KvbnCHe8wxE/ZosMUOvQ/JxQ0e8YwnLFEJLTZYY4U39AZJGOEOz/iLFyxQCkc8oBI61MhJuMU9nvCCP5i4mKAUWjR4R1cIU8yxxAIT1yZYYIk5pgaFMMYMFUrfK1FhhrFB4ZcK4Yw9Whx974gWe5wNCuGABhvU6FzrUGODBgeDJJywxRqVsEApHFHjH9bY4mSQhIwdVkKLJSqhxQZrrLBDNkgueryhQ4M5ZsIeDbbYofch+apHjXe8YiycccAJ2SfJtYwOnR/4D2U9Ud77mJ5VAAAAAElFTkSuQmCC";
const risingSmoke = {
    ...libraryRisingSmoke,
    textures: libraryRisingSmoke.textures.map((texture) => ({
        ...texture,
        name: "soft-smoke",
        minFilter: LinearFilter,
        magFilter: LinearFilter,
    })),
    images: libraryRisingSmoke.images.map((image) => ({
        ...image,
        url: softPuff,
    })),
};

export {
    dustMotes,
    dustPuff,
    embers,
    fallingLeaves,
    fallingPetals,
    fireflies,
    gustGrit,
    gustPetals,
    gustStreaks,
    meleePuff,
    risingSmoke,
};

/** Every effect the kit's objects play: a scene that places them mounts
 *  `<Particles effects={particleEffects} />`, adding its own. */
export const particleEffects: readonly object[] = [
    dustMotes,
    dustPuff,
    embers,
    fallingLeaves,
    fallingPetals,
    fireflies,
    gustGrit,
    gustPetals,
    gustStreaks,
    meleePuff,
    risingSmoke,
];

//  The area presets are tuned for an area 10 m square: an area's rate
//  grows with its own.
const presetArea = 100;

/** The rate multiplier that keeps a preset's density over an area `width`
 *  by `depth` metres. */
export const measureAreaRate = (width: number, depth: number) =>
    (width * depth) / presetArea;
