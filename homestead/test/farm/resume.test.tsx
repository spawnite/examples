// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Game, loadRapier, Scene } from "@spawnite/engine";
import { resetPageSave, resetPersistedStores } from "@spawnite/engine/testing";
import { FarmMap } from "../../src/farm/maps";
import { farmLand } from "../../src/farm/save";
import { game } from "../../src/game";
import { findLandOwner, findSavedLand } from "./farmyard";

//  The page opens a load on the map the land's save names, through the
//  game's own descriptor: the saved map's scene is the first and only one
//  to mount, with no pass through the farm.

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);

beforeAll(loadRapier);
afterEach(async () => {
    cleanup();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
});

const recordKey = `${game.name}-record`;

//  Each map's scene, as each mount's effect ran.
const mounted: FarmMap[] = [];

/** A stand-in for `map`'s scene that notes its mount. */
function mapScene(map: FarmMap) {
    return function MapScene() {
        useEffect(() => void mounted.push(map), []);
        return null;
    };
}
const mapScenes = Object.values(FarmMap).map((map) => ({
    map,
    component: mapScene(map),
}));

function renderHomestead() {
    return render(
        <Game game={game}>
            {mapScenes.map(({ map, component }) => (
                <Scene key={map} name={map} component={component} />
            ))}
        </Game>,
    );
}

/** Lets the first mount's mark land, a task after its effects. */
const settleMount = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve)));

/** The page's record as a new farm's first mount stores it, its land at
 *  the farm save's own version. */
async function storeNewFarm() {
    const first = renderHomestead();
    await settleMount();
    first.unmount();
    await resetPageSave();
    const record: unknown = JSON.parse(
        localStorage.getItem(recordKey) ?? "null",
    );
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the page's record keeps no land");
    return { record, owner };
}

/** Stores `record` as the page's, for the next mount to load. */
function storeRecord(record: unknown) {
    localStorage.setItem(recordKey, JSON.stringify(record));
    mounted.length = 0;
}

it.for(Object.values(FarmMap))(
    "opens a save read on the %s at the land's version on that map, the first and only scene to mount",
    { timeout: 60_000 },
    async (map) => {
        const { record, owner } = await storeNewFarm();
        expect(owner.version).toBe(farmLand.version);
        owner.state = { ...findSavedLand(owner.state), map };
        storeRecord(record);

        renderHomestead();
        await settleMount();

        expect(mounted).toEqual([map]);
    },
);
