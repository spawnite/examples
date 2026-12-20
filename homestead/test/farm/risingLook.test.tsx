// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { ClipMarkEvent } from "@spawnite/engine";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    BuildStageAdvancedEvent,
    BuildStageTrait,
    siteStages,
} from "../../src/kits/diorama-village";
import {
    SwingAct,
    swingStrikeMark,
} from "../../src/kits/diorama-village/characters";
import { useRisingLook } from "../../src/farm/MillAndBakery";

//  The workshop's look mounted with what it reads stood in: the site's
//  state and stage, game time, and the events it listens for.
const site = vi.hoisted(() => ({
    state: "unbuilt" as string | undefined,
    stage: 0,
    //  The trait the stage is read from, set once the kit is imported, so
    //  a read of any other trait finds no stage.
    stageTrait: null as unknown,
    atSeconds: 0,
    handlers: new Map<unknown, (payload: unknown) => void>(),
    play: vi.fn(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useEntity: () => site,
    useTrait: (_entity: unknown, trait: unknown) =>
        trait === site.stageTrait ? { stage: site.stage } : undefined,
    readTrait: (_entity: unknown, trait: unknown) =>
        trait === site.stageTrait ? { stage: site.stage } : undefined,
    useEvent: (event: unknown, handler: (payload: unknown) => void) =>
        site.handlers.set(event, handler),
    useParticles: () => ({ spawn: () => undefined }),
    useWorld: () => site,
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readGameSeconds: () => site.atSeconds,
    readSecondsSince: (_world: unknown, startedAtSeconds: number) =>
        Math.max(0, site.atSeconds - startedAtSeconds),
}));
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    useWorkshopState: () => site.state,
    useOneShots: () => [site.play, null],
}));

site.stageTrait = BuildStageTrait;

const farmer = {};
const buildStages = 5;

function Look() {
    const look = useRisingLook({ buildStages });
    const name = look.isBuilt
        ? "building"
        : `site ${siteStages.indexOf(look.site)}`;
    return <group name={name} />;
}

async function mount(state: string, stage: number) {
    Object.assign(site, { state, stage });
    const renderer = await create(<Look />);
    const read = () => renderer.scene.children[0].instance.name;
    const rerender = () => act(() => renderer.update(<Look />));
    return { renderer, read, rerender };
}

async function fire(event: unknown, payload: unknown) {
    await act(async () => site.handlers.get(event)?.(payload));
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.assign(site, { atSeconds: 0 });
    site.handlers.clear();
    site.play.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

it("draws the building, not the site, once a mounted site is set standing with no strike", async () => {
    const { renderer, read, rerender } = await mount("unbuilt", 0);
    expect(read()).toBe("site 0");
    site.state = "idle";
    await rerender();
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(read()).toBe("building");
    expect(site.play).toHaveBeenCalledTimes(1);
});

it("draws a building a save brings back standing at once, with no knock", async () => {
    const { renderer, read } = await mount("idle", 0);
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(read()).toBe("building");
    expect(site.play).not.toHaveBeenCalled();
});

it("raises a stage on its strike, once, however many frames follow", async () => {
    const { renderer, read } = await mount("unbuilt", 0);
    site.stage = 1;
    await fire(BuildStageAdvancedEvent, {
        entity: site,
        record: { by: farmer, stage: 1 },
    });
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(read()).toBe("site 0");
    await fire(ClipMarkEvent, {
        entity: farmer,
        record: { mark: swingStrikeMark, clip: SwingAct.Build },
    });
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(read()).toBe("site 1");
    expect(site.play).toHaveBeenCalledTimes(1);
});

it("drops a waiting stage a set moves back, so its strike raises nothing", async () => {
    const { renderer, read } = await mount("unbuilt", 1);
    site.stage = 2;
    await fire(BuildStageAdvancedEvent, {
        entity: site,
        record: { by: farmer, stage: 2 },
    });
    site.stage = 0;
    await act(() => renderer.advanceFrames(1, 1 / 60));
    await fire(ClipMarkEvent, {
        entity: farmer,
        record: { mark: swingStrikeMark, clip: SwingAct.Build },
    });
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(read()).toBe("site 0");
    expect(site.play).toHaveBeenCalledTimes(1);
});

it("lands a missing strike after the swing's game seconds have passed", async () => {
    const { renderer, read } = await mount("unbuilt", 0);
    site.atSeconds = 1;
    site.stage = 1;
    await fire(BuildStageAdvancedEvent, {
        entity: site,
        record: { by: farmer, stage: 1 },
    });
    site.atSeconds = 1 + 27 / 60;
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(read()).toBe("site 0");

    site.atSeconds = 1 + 28 / 60;
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(read()).toBe("site 1");
    expect(site.play).toHaveBeenCalledTimes(1);
});
