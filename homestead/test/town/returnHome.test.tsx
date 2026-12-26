// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Game, loadRapier, Scene, useWorld } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { resetPageSave, resetPersistedStores } from "@spawnite/engine/testing";
import { FarmMap } from "../../src/farm/maps";
import { game } from "../../src/game";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { findSavedLand } from "../farm/farmyard";
import { weatherRules } from "../../src/farm/weather";

//  The town keeps nothing of the player's, so a farm saved before the
//  town existed opens on the page as it was, played alone, both on a
//  plain load and on the load a return from the town opens with
//  `?arrival=return`. A visit is time away from the farm, so the return
//  runs the farm on by it, as a load after the game stood closed does.

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);

beforeAll(loadRapier);
afterEach(async () => {
    cleanup();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
});

const recordKey = `${game.name}-record`;

//  Each map's scene as it mounted, with the world it mounted on.
const mounted: { map: FarmMap; world: World }[] = [];

/** A stand-in for `map`'s scene that notes its mount. */
function mapScene(map: FarmMap) {
    return function MapScene() {
        const world = useWorld();
        useEffect(() => void mounted.push({ map, world }), [world]);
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

/** The page's record as a new farm's first mount stores it, with the
 *  land's own part of it. */
async function storeNewFarm() {
    const first = renderHomestead();
    await settleMount();
    first.unmount();
    await resetPageSave();
    const record: unknown = JSON.parse(
        localStorage.getItem(recordKey) ?? "null",
    );
    return record;
}

it(
    "runs the farm on by the minutes spent in the town, as a load after the game stood closed does",
    {
        timeout: 60_000,
    },
    async () => {
        const minutesInTown = 5;
        const record = await storeNewFarm();
        const land = findSavedLand(record);
        if (!land) throw new Error("the page's record keeps no land");
        //  A morning past the first rain, whose wake would stop the move.
        land.hour = 9;
        land.day = weatherRules.firstRainDay + 3;
        //  The page loads at its device's clock.
        land.savedAtSeconds = Date.now() / 1000 - minutesInTown * 60;
        localStorage.setItem(recordKey, JSON.stringify(record));
        mounted.length = 0;
        window.history.replaceState(null, "", "/?arrival=return");

        renderHomestead();
        await settleMount();

        const [{ world }] = mounted;
        expect(
            world.get(WelcomeBackTrait)?.closedSeconds,
        ).toBeGreaterThanOrEqual(minutesInTown * 60);
        expect(
            world.get(WelcomeBackTrait)?.movedSeconds,
        ).toBeGreaterThanOrEqual(minutesInTown * 60);
    },
);
