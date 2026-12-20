// @vitest-environment node
import { heavyHeave } from "@spawnite/assets/sounds";
import { playSound } from "@spawnite/engine";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { sayShadeVoices, ShadeVoice } from "../../src/creatures/shadeVoices";
import { ShadeKind } from "../../src/night/shades";
import { PineBossTrait } from "../../src/pine/eventTrait";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    preloadSound: vi.fn(),
    playSound: vi.fn(() => ({
        stop: () => undefined,
        isPlaying: () => false,
    })),
}));

it("hands successive Pine Warden wind-ups one four-take set for repeat-free playback", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const authority = requireAuthority(world);
    const boss = spawn(authority, {
        position: [0, 0, 0],
        traits: [PineBossTrait],
    });
    const heartWarden = spawn(authority, { position: [0, 0, 0] });
    const point = { x: 0, y: 0, z: 0 };

    for (const creature of [boss, boss, heartWarden]) {
        sayShadeVoices(
            world,
            [
                {
                    kind: ShadeKind.Warden,
                    voice: ShadeVoice.WindUp,
                    at: point,
                    creature,
                    mouth: [0, 1, 0],
                },
            ],
            point,
        );
        await Promise.resolve();
    }

    const takes = [
        "/assets/sounds/warden-wind-up-1.mp3",
        "/assets/sounds/warden-wind-up-2.mp3",
        "/assets/sounds/warden-wind-up-3.mp3",
        "/assets/sounds/warden-wind-up-4.mp3",
    ];
    expect(vi.mocked(playSound).mock.calls.map(([files]) => files)).toEqual([
        takes,
        takes,
        heavyHeave,
    ]);
});
