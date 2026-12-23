// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ChainAct, ChainBoltTrait } from "../../../src/combat/chainBolt";
import { staffDefaults, StaffTrait } from "../../../src/combat/staff";
import { GemClip, GemEffects } from "../../../src/combat/views/StaffEffects";

holdTestTempo();

//  The engine's Sprite and light are pinned by their own tests; the mock
//  reads which clip the gem shows for the local character's traits.

const traits = new Map<unknown, unknown>();
const clips: string[] = [];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => ({}),
    readLocalCharacter: () => ({ get: () => undefined }),
    readTrait: (_entity: unknown, trait: unknown) => traits.get(trait),
    Entity: ({ children }: { children: ReactNode }) => children,
    PointLight: () => null,
}));
vi.mock("@spawnite/engine/2d", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
    Sprite: ({ clip }: { clip: string }) => {
        clips.push(clip);
        return null;
    },
}));
vi.mock("../../../src/combat/weapons", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../src/combat/weapons")>()),
    isWeaponHeld: () => true,
}));

afterEach(() => {
    traits.clear();
    clips.length = 0;
});

it("shows the chain bolt's gather at the gem before its first strike", async () => {
    traits.set(StaffTrait, staffDefaults);
    traits.set(ChainBoltTrait, {
        act: ChainAct.Gather,
        seconds: 0.1,
        aimX: 1,
        aimZ: 0,
    });
    const renderer = await create(<GemEffects />);
    await act(async () => renderer.advanceFrames(1, 1 / 60));
    expect(clips.at(-1)).toBe(GemClip.ArcaneGather);
    await act(async () => renderer.unmount());
});
