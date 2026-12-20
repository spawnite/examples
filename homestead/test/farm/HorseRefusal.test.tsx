// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    readRefusalNotice,
} from "@spawnite/engine";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { refusedRideLine } from "../../src/farm/HorseRefusal";
import { RefusalNotices } from "../../src/farm/Refusals";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { it, openFarm } from "./farmyard";

//  H in the mine's inside, where the horse never goes, says why nothing
//  came, for a player who owns the horse.

/** The products the page's player owns, which the app's session holds on
 *  a page and no engine helper sets in a test. */
const owned = vi.hoisted(() => new Set<string>());
afterEach(() => owned.clear());

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useProducts: () => ({ owns: (key: string) => owned.has(key) }),
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** Presses H, then lets it go once the page has drawn it held, as a
 *  player's key stays down for a few frames. */
function tapH() {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH" }));
    });
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyH" }));
    });
}

it(
    "says the horse waits outside at H in the mine's inside, and nothing at H outdoors or with no horse",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openFarm(scene);
        const { world } = farm;
        const stopKeys = trackMovementKeys(window, world, () => undefined);
        onTestFinished(() => {
            stopKeys();
            window.dispatchEvent(new Event("blur"));
        });
        const view = render(
            <WorldProvider world={world}>
                <RefusalNotices />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const says = () => readRefusalNotice(world)?.text === refusedRideLine;
        const standOn = (map: FarmMap) =>
            act(() =>
                setTrait(requireAuthority(world), world, FarmMapTrait, { map }),
            );

        standOn(FarmMap.MineInside);
        tapH();
        const noHorse = says();
        owned.add("horse");
        view.rerender(
            <WorldProvider world={world}>
                <RefusalNotices />
            </WorldProvider>,
        );
        standOn(FarmMap.Farm);
        tapH();
        const outdoors = says();
        standOn(FarmMap.MineInside);
        tapH();
        const inside = says();

        expect(noHorse).toBe(false);
        expect(outdoors).toBe(false);
        expect(inside).toBe(true);
    },
);
