// @vitest-environment node
import { expect, it, vi } from "vitest";

//  A room, with no page, loads neither the herds' code nor their models
//  with the night's module.

const asked = vi.hoisted(() => ({ herds: 0, models: [] as unknown[] }));

vi.mock("../../src/creatures/herds", () => {
    asked.herds += 1;
    return { ShadeHerd: () => null };
});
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

it("asks for neither the herds' code nor their models as the night's module loads in a room", async () => {
    await import("../../src/night/Night");
    await vi.dynamicImportSettled();
    expect(asked.herds).toBe(0);
    expect(asked.models).toEqual([]);
}, 60_000);
