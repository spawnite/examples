// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { stepSeconds } from "@spawnite/engine/core";
import type { Object3D } from "three";
import { afterEach, expect, vi } from "vitest";
import { GuideTrait, isCelebrating } from "../../src/farm/guide";
import { VillageCheer } from "../../src/farm/VillageCheer";
import { it, openFarm } from "./farmyard";
import { handOver } from "./guideYard";
import { untilCommitted } from "../runInAct";

//  The stall's cheer drops petals over the crowd it calls, so they fall
//  until the last villager has gathered and cheered, then stop once. The
//  mock counts each fall's stops, so a fall that never ended shows.

const stops = new Map<Object3D, number>();
const playing = () => [...stops.values()].filter((count) => count === 0);

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => ({
        spawn: () => undefined,
        follow: (_effect: unknown, parent: Object3D) => {
            stops.set(parent, 0);
            return {
                stop: () => stops.set(parent, (stops.get(parent) ?? 0) + 1),
            };
        },
    }),
}));

//  The farm's sign's lamp needs a Game's light pool, which this draw has
//  none of; the sign is no part of the petals.
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    VillageSign: () => null,
}));

afterEach(() => {
    vi.useRealTimers();
    stops.clear();
});

/** Game seconds each beat of the walk steps, the page's clock beside it. */
const beatSeconds = 0.1;

it("keeps the petals falling until the last villager has gathered, then stops them once", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await untilCommitted(yard.farm);
    const view = await create(
        <WorldProvider world={world}>
            <VillageCheer />
        </WorldProvider>,
    );
    await handOver(yard);
    let wasOn = false;
    let isEnded = false;
    for (let beat = 0; beat < 60 / beatSeconds && !isEnded; beat += 1) {
        await act(async () => stepSeconds(yard.farm, beatSeconds));
        vi.advanceTimersByTime(beatSeconds * 1000);
        if (isCelebrating(world)) {
            wasOn = true;
            expect(playing()).toHaveLength(1);
        } else if (wasOn) isEnded = true;
    }
    expect(isEnded).toBe(true);
    expect(world.get(GuideTrait)?.gatheredAtSeconds).not.toBeNull();
    expect([...stops.values()]).toEqual([1]);
    await act(async () => view.unmount());
    expect([...stops.values()]).toEqual([1]);
}, 120_000);
