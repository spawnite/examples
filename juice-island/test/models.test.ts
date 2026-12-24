import { expect, it, vi } from "vitest";
import * as engine from "@spawnite/engine";
import models from "../src/models.json";

it("registers the measured stride for all three outfits with the same animation tracks", async () => {
    const register = vi.spyOn(engine, "registerModel");
    try {
        await import("../src/models");
        for (const id of [
            "player",
            "player-hibiscus",
            "player-orchid",
        ] as const) {
            expect(models[id].clipTracks.hash).toBe(
                models.player.clipTracks.hash,
            );
            const registration = register.mock.calls.find(
                ([name]) => name === id,
            )?.[1];
            expect(registration, id).toMatchObject({
                startPhases: {
                    forward: expect.any(Number),
                    backward: expect.any(Number),
                },
                stopFadeSeconds: expect.any(Number),
            });
        }
    } finally {
        register.mockRestore();
    }
});
