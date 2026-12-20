// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

//  On a page the herds' code and the first kinds' models load with the
//  night's module, not when the night first renders, so their herds bake
//  and warm sooner.

const asked = vi.hoisted(() => ({ herds: 0, models: [] as unknown[] }));

vi.mock("../../src/creatures/herds", () => {
    asked.herds += 1;
    return { ShadeHerd: () => null };
});
// The night component is not rendered here. Its other views and systems
// have their own tests. Keep the real herd preload, kind table, and Night
// module, without loading unrelated HUD and scene graphs.
vi.mock("../../src/home/HomeFadeViews", () => ({}));
vi.mock("../../src/board/OwedPay", () => ({}));
vi.mock("../../src/hud/DayTrack", () => ({}));
vi.mock("../../src/hud/NightCard", () => ({}));
vi.mock("../../src/hud/ChatField", () => ({}));
vi.mock("../../src/night/NightRefusalLine", () => ({}));
vi.mock("../../src/night/HelperReadout", () => ({}));
vi.mock("../../src/night/EmberDrops", () => ({}));
vi.mock("../../src/creatures/RunnerBursts", () => ({}));
vi.mock("../../src/sound/WardNightSounds", () => ({}));
vi.mock("../../src/sound/arrivalSounds", () => ({}));
vi.mock("../../src/sound/BellOfferSound", () => ({}));
vi.mock("../../src/night/NightViews", () => ({}));
vi.mock("../../src/night/FirstDuskViews", () => ({}));
vi.mock("../../src/night/night.plugin", () => ({}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useModel: Object.assign(
            (...args: Parameters<typeof engine.useModel>) =>
                engine.useModel(...args),
            { preload: (input: unknown) => asked.models.push(input) },
        ),
    };
});

it("asks for the herds' code and the first kinds' models as the night's module loads on a page", async () => {
    const { coverKinds } = await import("../../src/night/Night");
    const { creatureFiles } = await import("../../src/creatures/kinds");
    await vi.waitFor(() => expect(asked.herds).toBe(1));
    expect(asked.models.flat()).toEqual(
        expect.arrayContaining(
            coverKinds.map((kind) => creatureFiles[kind].file),
        ),
    );
}, 60_000);
