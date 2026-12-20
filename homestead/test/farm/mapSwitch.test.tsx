// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import * as engine from "@spawnite/engine";
import { Game, loadRapier, Scene, useWorld } from "@spawnite/engine";
import {
    resetPageSave,
    resetPersistedStores,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { MapSwitch } from "../../src/farm/Road";
import { game } from "../../src/game";

//  A road's switch runs under the change's card, painted before the next
//  map mounts: the switch waits in the transition's update, which runs
//  once, on the map named as it runs.

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof engine>()),
    transitionScene: vi.fn(),
}));

beforeAll(loadRapier);
afterEach(async () => {
    cleanup();
    vi.mocked(engine.transitionScene).mockReset();
    vi.restoreAllMocks();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
});

/** The world a map's scene mounts on. */
type MapWorld = ReturnType<typeof useWorld>;

//  Each map's scene as it mounted, with the world it mounted on.
const mounted: { map: FarmMap; world: MapWorld }[] = [];

/** A stand-in for `map`'s scene that notes its mount and switches. */
function mapScene(map: FarmMap) {
    return function MapScene() {
        const world = useWorld();
        useEffect(() => void mounted.push({ map, world }), [world]);
        return <MapSwitch map={map} />;
    };
}
const mapScenes = Object.values(FarmMap).map((map) => ({
    map,
    component: mapScene(map),
}));

/** The updates the switch handed the transition, which the card's paint
 *  would run. */
function holdUpdates() {
    const updates: (() => void)[] = [];
    vi.mocked(engine.transitionScene).mockImplementation((update) => {
        updates.push(update);
        return Promise.resolve();
    });
    return updates;
}

async function renderFarm() {
    mounted.length = 0;
    render(
        <Game game={game}>
            {mapScenes.map(({ map, component }) => (
                <Scene key={map} name={map} component={component} />
            ))}
        </Game>,
    );
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    const [first] = mounted;
    if (first?.map !== FarmMap.Farm) throw new Error("the farm never mounted");
    return first.world;
}

function request(world: MapWorld, to: FarmMap) {
    act(() => setTraitForTest(world, FarmMapTrait, { requested: to }));
}

const mountedMaps = () => mounted.map(({ map }) => map);

it(
    "mounts the next map only once the transition runs its update, and once",
    { timeout: 60_000 },
    async () => {
        const updates = holdUpdates();
        const world = await renderFarm();

        request(world, FarmMap.Village);

        expect(updates).toHaveLength(1);
        expect(mountedMaps()).toEqual([FarmMap.Farm]);
        act(() => updates.forEach((update) => update()));
        expect(mountedMaps()).toEqual([FarmMap.Farm, FarmMap.Village]);
    },
);

it(
    "lands on the map named last when the request changes while the card paints",
    { timeout: 60_000 },
    async () => {
        const updates = holdUpdates();
        const world = await renderFarm();

        request(world, FarmMap.Village);
        request(world, FarmMap.Harbour);

        //  Each in its own act, so a first update that went to the village
        //  would mount it.
        expect(updates).toHaveLength(2);
        for (const update of updates) {
            act(update);
            expect(mountedMaps()).toEqual([FarmMap.Farm, FarmMap.Harbour]);
        }
    },
);

it(
    "reports a switch whose transition rejects",
    { timeout: 60_000 },
    async () => {
        const failure = new Error("no scene");
        vi.mocked(engine.transitionScene).mockRejectedValue(failure);
        const logged = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        const world = await renderFarm();

        request(world, FarmMap.Village);
        await act(() => Promise.resolve());

        expect(logged).toHaveBeenCalledWith(failure);
    },
);
