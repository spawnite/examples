// @vitest-environment node
import { testScenesInRoom } from "@spawnite/engine/testing";

//  The room's scene, the first of the game's files to load as the room
//  loads it, mounted and stepped as a development room runs it: an import
//  loop that crashes the room on start fails here, and so does a drawn
//  element outside a view, naming its component. The folder's other files
//  are pieces IslandScene mounts, not scenes a room starts on.
testScenesInRoom(
    import.meta.glob("../../src/scenes/IslandScene.tsx", { eager: true }),
);
