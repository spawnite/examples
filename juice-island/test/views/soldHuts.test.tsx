// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { Box3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findJuicery } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { presses } from "../../src/land/layout";
import { SoldHut } from "../../src/views/IslandBuildings";
import { openBareIsland, renderIsland, step, type World } from "../island";

//  A sold press's hut: none on a fresh island, where its site is for sale,
//  and standing over its site once the Juicery bought it. A page that
//  opens on the bought island meets the hut whole, with no rise, which
//  reads the page's real clock.

//  Each page's renderer, with the island it reads, under whose settle it
//  renders and unmounts.
const renderers: {
    renderer: Awaited<ReturnType<typeof create>>;
    world: World;
}[] = [];

//  The hut's lantern is a registered model, which a node test does not
//  load; the hut's own woodwork still draws.
beforeEach(() => vi.stubEnv("GAME_ENGINE_VIEWS", "off"));

afterEach(async () => {
    vi.unstubAllEnvs();
    for (const { renderer, world } of renderers.splice(0))
        await renderIsland(world, () => renderer.unmount());
});

/** What the east press's hut covers in the world as a page opens. */
async function readEastHut(world: World) {
    let renderer!: Awaited<ReturnType<typeof create>>;
    await renderIsland(world, async () => {
        renderer = await create(
            <WorldProvider world={world}>
                <SoldHut press={1} />
            </WorldProvider>,
        );
    });
    renderers.push({ renderer, world });
    return new Box3().setFromObject(renderer.scene.instance, true);
}

it("draws the east press's hut over its site only once the Juicery bought it", async () => {
    const { world } = await openBareIsland();
    step(world);
    expect((await readEastHut(world)).isEmpty()).toBe(true);

    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        secondPress: true,
    });
    step(world);
    const hut = await readEastHut(world);
    const [x, z] = presses[1].centre;
    expect(hut.max.y - hut.min.y).toBeGreaterThan(3);
    expect(hut.min.x).toBeLessThan(x);
    expect(hut.max.x).toBeGreaterThan(x);
    expect(hut.min.z).toBeLessThan(z);
    expect(hut.max.z).toBeGreaterThan(z);
});

it("stands taller as the island buys each speed upgrade for its presses", async () => {
    const { world } = await openBareIsland();
    const juicery = findJuicery(world)!;
    const readHeight = async () => {
        step(world);
        const hut = await readEastHut(world);
        return hut.max.y - hut.min.y;
    };
    setTrait(requireAuthority(world), juicery, JuiceryTrait, {
        secondPress: true,
    });
    const bare = await readHeight();
    setTrait(requireAuthority(world), juicery, JuiceryTrait, {
        fasterHandle: true,
    });
    const handle = await readHeight();
    setTrait(requireAuthority(world), juicery, JuiceryTrait, {
        betterGearing: true,
    });
    const gearing = await readHeight();
    expect(handle).toBeGreaterThan(bare + 0.3);
    expect(gearing).toBeGreaterThan(handle + 0.2);
});
