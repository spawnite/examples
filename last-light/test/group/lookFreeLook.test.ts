// @vitest-environment node
import { describe, expect, vi } from "vitest";
import type { PlayerEntity } from "@spawnite/engine/core";
import { addPlayer, it, spawnBareCharacter } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readLookedPlayer } from "../../src/group/lookInvite";

//  Whom the local player's camera looks at, read from the engine's
//  framing on the page, and nobody while a free look holds, since the
//  framing then gives the look's anchor rather than the view. Mocked:
//  `readCameraFraming` and `findCameraFreeLook`, since the test mounts no
//  camera, as test/weapons/drawPress.test.tsx mocks the free look.

const camera = vi.hoisted(() => ({ isFreeLook: false }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  Behind the character, looking along +z.
        readCameraFraming: () => ({
            azimuthRadians: Math.PI,
            polarRadians: Math.PI / 3,
            distance: 4,
        }),
        findCameraFreeLook: () =>
            camera.isFreeLook
                ? {
                      azimuthRadians: Math.PI,
                      polarRadians: 1,
                      isReturning: false,
                  }
                : null,
    };
});

describe("the player the camera looks at", () => {
    it("is the one ahead, and nobody while a free look holds", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const seat = (name: string, z: number): PlayerEntity =>
            addPlayer(made.world, {
                name,
                account: name,
                controlled: spawnBareCharacter(made.world, {
                    position: { x: 0, y: 0, z },
                    facing: 0,
                    health: { current: 100, maximum: 100 },
                }),
            });
        seat("ada", 0);
        const ben = seat("ben", 3);
        made.step();
        camera.isFreeLook = false;
        expect(readLookedPlayer(made.world)).toBe(ben);
        camera.isFreeLook = true;
        expect(readLookedPlayer(made.world)).toBeNull();
        camera.isFreeLook = false;
    });
});
