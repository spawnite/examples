// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type World } from "@spawnite/engine";
import {
    addTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    stepWorld,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { landmarkSites, type LandmarkSite } from "../../src/landmarks/sites";
import { LandmarkSitesTrait } from "../../src/landmarks/sitesTrait";
import { useLandmarkSites } from "../../src/landmarks/useLandmarkSites";

//  Each world read a view runs, counted: the engine's runs its read on
//  every step.
const worldReads = vi.hoisted(() => ({ count: 0 }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useWorldRead: <Value,>(read: (world: World) => Value) =>
            engine.useWorldRead((world) => {
                worldReads.count++;
                return read(world);
            }),
    };
});

//  Each draw of the view, counted.
const draws = { count: 0 };

function SiteIds() {
    draws.count++;
    return (
        <p>
            {useLandmarkSites()
                .map((site) => site.id)
                .join(",")}
        </p>
    );
}

it("reads the world's sites as they are set and on no other step", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: [] });
    const writer = requireAuthority(world);
    const two: LandmarkSite[] = landmarkSites.slice(0, 2);
    addTrait(writer, world, LandmarkSitesTrait, { sites: two });
    worldReads.count = 0;
    draws.count = 0;
    const view = render(
        <WorldProvider world={world}>
            <SiteIds />
        </WorldProvider>,
    );
    onTestFinished(() => view.unmount());
    expect(view.container.textContent).toBe(
        two.map((site) => site.id).join(","),
    );
    expect(draws.count).toBe(1);
    for (let step = 0; step < 10; step++) act(() => stepWorld(world));
    expect(draws.count).toBe(1);
    expect(worldReads.count).toBe(0);
    const three = landmarkSites.slice(2, 5);
    act(() => setTrait(writer, world, LandmarkSitesTrait, { sites: three }));
    act(() => stepWorld(world));
    expect(draws.count).toBe(2);
    for (let step = 0; step < 10; step++) act(() => stepWorld(world));
    expect(draws.count).toBe(2);
    expect(worldReads.count).toBe(0);
});

it("follows the world's sites as they are set up, replaced and taken away while a view stands", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: [] });
    const writer = requireAuthority(world);
    const ids = (sites: readonly LandmarkSite[]) =>
        sites.map((site) => site.id).join(",");
    const view = render(
        <WorldProvider world={world}>
            <SiteIds />
        </WorldProvider>,
    );
    onTestFinished(() => view.unmount());
    //  None set up: the game's own.
    expect(view.container.textContent).toBe(ids(landmarkSites));
    const two = landmarkSites.slice(0, 2);
    act(() => addTrait(writer, world, LandmarkSitesTrait, { sites: two }));
    act(() => stepWorld(world));
    expect(view.container.textContent).toBe(ids(two));
    const three = landmarkSites.slice(2, 5);
    act(() => setTrait(writer, world, LandmarkSitesTrait, { sites: three }));
    act(() => stepWorld(world));
    expect(view.container.textContent).toBe(ids(three));
    act(() => removeTrait(writer, world, LandmarkSitesTrait));
    act(() => stepWorld(world));
    expect(view.container.textContent).toBe(ids(landmarkSites));
});
