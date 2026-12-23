// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import type { Entity } from "@spawnite/engine";
import type { SpriteSheet } from "@spawnite/engine/2d";
import { afterEach, expect, it, vi } from "vitest";
import type { HurtStage } from "../../../src/combat/hurtLooks";
import { HurtLook } from "../../../src/combat/views/HurtLook";

holdTestTempo();

//  The engine's CharacterSprite is pinned by its own tests; the mock draws
//  a group named for the sheet it was handed, so the trace reads which
//  sheet each frame shows.

const health = { current: 60, maximum: 60 };
const spawned: string[] = [];
const sounds: string[] = [];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    readTrait: () => health,
    useInspect: () => undefined,
    useParticles: () => ({
        spawn: (_effect: unknown, options: { color: string }) =>
            spawned.push(options.color),
    }),
    playSound: (url: string) => sounds.push(url),
}));
vi.mock("@spawnite/engine/2d", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
    CharacterSprite: ({ sheet }: { sheet: SpriteSheet }) => (
        <group name={sheet.name} />
    ),
}));

const monster = {
    get: () => ({ position: { x: 1, y: 0, z: 2 } }),
} as unknown as Entity;
const body = { name: "body" } as SpriteSheet;
const stages: HurtStage[] = [
    { sheet: { name: "cracked" } as SpriteSheet, below: 0.5, chips: "#d8d0bf" },
];

afterEach(() => {
    health.current = 60;
    spawned.length = 0;
    sounds.length = 0;
});

/** Steps one frame at `current` health and names the sheet it shows. */
async function trace(
    renderer: Awaited<ReturnType<typeof create>>,
    current: number,
) {
    health.current = current;
    await act(async () => renderer.advanceFrames(1, 1 / 60));
    const shown = renderer.scene.children.filter(
        (group) => group.instance.visible,
    );
    return shown.map((group) => group.children[0].instance.name).join();
}

it("draws the body whole above half health and cracked from half down", async () => {
    const renderer = await create(
        <HurtLook entity={monster} sheet={body} stages={stages} />,
    );
    const drawn = [];
    for (const current of [60, 31, 30, 20, 0, 40, 60])
        drawn.push(await trace(renderer, current));
    expect(drawn).toEqual([
        "body",
        "body",
        "cracked",
        "cracked",
        "cracked",
        "body",
        "body",
    ]);
    //  One break, at the blow that crossed: a burst and the chips.
    expect(spawned).toEqual([expect.any(String), "#d8d0bf"]);
    expect(sounds).toHaveLength(1);
    await act(async () => renderer.unmount());
});

it("throws no break for a monster first drawn already hurt", async () => {
    const renderer = await create(
        <HurtLook entity={monster} sheet={body} stages={stages} />,
    );
    expect(await trace(renderer, 20)).toBe("cracked");
    expect(await trace(renderer, 10)).toBe("cracked");
    expect(spawned).toHaveLength(0);
    expect(sounds).toHaveLength(0);
    await act(async () => renderer.unmount());
});
