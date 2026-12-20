// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { stepSeconds } from "@spawnite/engine/core";
import { readWritableWorld, setUnixSeconds } from "@spawnite/engine/testing";
import { expect, onTestFinished, vi } from "vitest";
import { SeasonDecor } from "../../src/christmas/SeasonDecor";
import { townMap } from "../../src/scenes/Town";
import { it } from "../farm/farmyard";

//  The room's own test holds the town's solid pieces to the room's clock
//  on every page. A page draws the pieces in its views, which a headless
//  page never mounts, so this mounts them as a page that draws does, its
//  own date a day across the season's edge from the world's clock.

/** The season opens on the first of December by the UTC calendar. */
const seasonOpens = Date.UTC(2026, 11, 1) / 1000;
const day = 86_400;

/** A scene with nothing of its own, mounted so the world holds its
 *  authority as a page's does before the decor mounts on it. */
const Bare = () => null;

it.for([
    {
        name: "draws the pines the room's open season stands",
        clock: seasonOpens + 30,
        own: seasonOpens - day,
        isOn: true,
    },
    {
        name: "draws none while the room's season is shut",
        clock: seasonOpens - 30,
        own: seasonOpens + day,
        isOn: false,
    },
])(
    "$name, whatever the page's own date",
    async ({ clock, own, isOn }, { scene }) => {
        vi.useFakeTimers({ toFake: ["Date"], now: own * 1000 });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        await readyRendererForTest();
        const { world } = await scene(Bare);
        setUnixSeconds(readWritableWorld(world), clock);
        const view = await create(
            <WorldProvider world={world}>
                <SeasonDecor map={townMap} isShared />
            </WorldProvider>,
        );
        await act(async () => view.advanceFrames(1, 1 / 60));
        const meshes = view.scene.findAll((node) => node.type === "Mesh");
        expect(meshes.length > 0).toBe(isOn);
        await act(async () => view.unmount());
    },
);

it("draws the pines once the room's season opens on a page already in the town", async ({
    scene,
}) => {
    vi.useFakeTimers({ toFake: ["Date"], now: (seasonOpens - day) * 1000 });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    await readyRendererForTest();
    const page = await scene(Bare);
    const { world } = page;
    setUnixSeconds(readWritableWorld(world), seasonOpens - 30);
    const view = await create(
        <WorldProvider world={world}>
            <SeasonDecor map={townMap} isShared />
        </WorldProvider>,
    );
    const countMeshes = async () => {
        await act(async () => {
            stepSeconds(page, 1 / 60);
            await view.advanceFrames(1, 1 / 60);
        });
        return view.scene.findAll((node) => node.type === "Mesh").length;
    };
    expect(await countMeshes()).toBe(0);
    setUnixSeconds(readWritableWorld(world), seasonOpens + 30);
    expect(await countMeshes()).toBeGreaterThan(0);
    await act(async () => view.unmount());
});
