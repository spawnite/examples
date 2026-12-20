import { preloadSound } from "@spawnite/engine";

export const treeFallMovement = "/assets/sounds/tree-fall-movement.mp3";
export const treeFallImpact = "/assets/sounds/tree-fall-impact.mp3";

export const treeFallReach = { minDistance: 4, maxDistance: 70 };

preloadSound([treeFallMovement, treeFallImpact], { placed: true });
