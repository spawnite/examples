// @vitest-environment node
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { afterEach, expect, it, vi } from "vitest";
import valleyMap from "../../src/maps/valley.json";

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

//  The worker registers `onmessage` as its module evaluates, so each test
//  imports it into a fresh module graph.
afterEach(() => {
    vi.resetModules();
});

it("starts the forest worker without evaluating the engine's page entry", async () => {
    //  The page entry imports animation URLs that cannot resolve in a Blob.
    vi.resetModules();
    vi.doMock("@spawnite/engine", () => {
        throw new Error("The worker imported the engine's page entry.");
    });
    vi.stubGlobal("onmessage", null);
    try {
        await import("../../src/forest/forest.worker");
        expect(globalThis.onmessage).toBeTypeOf("function");
    } finally {
        vi.unstubAllGlobals();
        vi.doUnmock("@spawnite/engine");
    }
});

it("answers a sites job with the sites the page would list, so one script serves both jobs", async () => {
    vi.resetModules();
    const { listForestSitesForWork } =
        await import("../../src/gathering/forestSites");
    const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const work = { map: surface.map, terrain: surface.terrain };
    const scope = globalThis as unknown as {
        onmessage: ((event: { data: unknown }) => void) | null;
        postMessage?: unknown;
    };
    const posted: unknown[] = [];
    const kept = { onmessage: scope.onmessage, postMessage: scope.postMessage };
    scope.postMessage = (message: unknown) => posted.push(message);
    try {
        await import("../../src/forest/forest.worker");
        scope.onmessage?.({ data: structuredClone({ sites: work }) });
    } finally {
        scope.onmessage = kept.onmessage;
        scope.postMessage = kept.postMessage;
    }
    expect(posted).toEqual([{ sites: listForestSitesForWork(work) }]);
}, 60_000);
