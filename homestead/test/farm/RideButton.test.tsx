// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    holdInput,
    ProductOwnership,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    readHeldInput,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import {
    horseArrivalSeconds,
    horses,
    isMounted,
} from "../../src/farm/horse.plugin";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { RideButton } from "../../src/farm/RideButton";
import { it, openFarm } from "./farmyard";
import { takeUpPad } from "./pad";

//  The ride button stands once the player owns the horse, on a map the
//  horse goes to: its tap presses the ride input, and once mounted it
//  says it gets the farmer off.

/** The products the page's player owns, which the app's session holds on
 *  a page and no engine helper sets in a test. */
const owned = vi.hoisted(() => new Set<string>());
/** Whether the loading screen has lifted, and what waits for it. */
const loadingScreen = vi.hoisted(() => ({
    isLifted: false,
    waiting: [] as (() => unknown)[],
}));
/** How many times the page asked for the riderless horse's sheet, whose
 *  first ask starts its file. */
const riderlessAsks = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../src/farm/horseSheets", async (importOriginal) => {
    const sheets =
        await importOriginal<typeof import("../../src/farm/horseSheets")>();
    return {
        ...sheets,
        requireRiderlessSheet: () => {
            riderlessAsks.count += 1;
            return sheets.requireRiderlessSheet();
        },
    };
});
afterEach(() => {
    riderlessAsks.count = 0;
    owned.clear();
    loadingScreen.isLifted = false;
    loadingScreen.waiting.length = 0;
});

/** Lifts the loading screen, which no page lifts in jsdom. */
function liftLoadingScreen() {
    act(() => {
        loadingScreen.isLifted = true;
        for (const run of loadingScreen.waiting.splice(0)) run();
    });
}

//  The HUD layer lives in the canvas; here a panel draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Panel: ({ children }: Pick<PanelProps, "children">) => (
            <section>{children}</section>
        ),
        useProducts: () => ({
            owns: (key: string) => owned.has(key),
            equipped: () => null,
        }),
        runAfterLoadingScreen: ((run) => {
            if (loadingScreen.isLifted) run();
            else loadingScreen.waiting.push(run);
            return () => undefined;
        }) as typeof engine.runAfterLoadingScreen,
    };
});

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

it(
    "stands only once the horse is owned and outdoors, and its tap presses the ride button, its label the getting off once mounted",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        const { world } = farm;
        const stopKeys = trackMovementKeys(window, world, () => undefined);
        onTestFinished(() => {
            stopKeys();
            //  Lets go of every press the page holds, for the next test.
            window.dispatchEvent(new Event("blur"));
        });
        const draw = () => (
            <WorldProvider world={world}>
                <RideButton />
            </WorldProvider>
        );
        const view = render(draw());
        onTestFinished(view.unmount);
        liftLoadingScreen();
        const button = () => view.queryByRole("button");
        const label = () => button()?.getAttribute("aria-label");
        //  The page's press, as the frame loop reads it before a step.
        const tap = () => {
            act(() => {
                fireEvent.click(button()!);
            });
            return readHeldInput(world, horses.inputs.ride);
        };
        //  The press the tap made, stepped, since no frame loop runs here.
        const ride = () =>
            act(() => {
                holdInput(farm, horses.inputs.ride, true);
                stepSeconds(farm, 0.05);
                holdInput(farm, horses.inputs.ride, false);
                stepSeconds(farm, horseArrivalSeconds);
            });

        const unowned = button();
        const unownedAsks = riderlessAsks.count;
        owned.add("horse");
        setOwnedProductsForTest(world, player, {
            horse: ProductOwnership.Bought,
        });
        view.rerender(draw());
        //  A purchase in play: the button's mount asks for the sheet.
        const boughtAsks = riderlessAsks.count;
        const call = label();
        const calls = tap();
        ride();
        const mounted = isMounted(character);
        const getOff = label();
        act(() =>
            setTrait(requireAuthority(world), world, FarmMapTrait, {
                map: FarmMap.MineInside,
            }),
        );
        const inside = button();

        expect(unowned).toBeNull();
        expect(unownedAsks).toBe(0);
        expect(boughtAsks).toBeGreaterThan(0);
        expect(call).toBe("Call the horse");
        expect(calls).toBe(true);
        expect(mounted).toBe(true);
        expect(getOff).toBe("Get off the horse");
        expect(inside).toBeNull();
    },
);

it(
    "mounts only once the loading screen lifts",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openFarm(scene);
        owned.add("horse");
        const view = render(
            <WorldProvider world={farm.world}>
                <RideButton />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const underScreen = view.queryByRole("button");
        const underScreenAsks = riderlessAsks.count;
        liftLoadingScreen();

        expect(underScreen).toBeNull();
        //  An owner's cold start asks once the button mounts, before a press.
        expect(underScreenAsks).toBe(0);
        expect(riderlessAsks.count).toBeGreaterThan(0);
        expect(view.queryByRole("button")).not.toBeNull();
    },
);

//  H calls the horse on a keyboard and the d-pad's down on a pad, so each
//  shows on the device in hand.
it(
    "shows the H cap for a mouse and the d-pad's down for a pad",
    { timeout },
    async ({ scene }) => {
        const { farm, player } = await openFarm(scene);
        const { world } = farm;
        const stopKeys = trackMovementKeys(window, world, () => undefined);
        onTestFinished(stopKeys);
        owned.add("horse");
        setOwnedProductsForTest(world, player, {
            horse: ProductOwnership.Bought,
        });
        const view = render(
            <WorldProvider world={world}>
                <RideButton />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        liftLoadingScreen();
        const cap = () => ({
            //  The key's own cap, not the kbd the pad's glyph draws in.
            key: view.container.querySelector(
                "kbd:not([data-gamepad-glyph] kbd, [data-gamepad-glyph])",
            )?.textContent,
            glyph: view.container
                .querySelector("[data-gamepad-glyph]")
                ?.getAttribute("aria-label"),
        });

        const onMouse = cap();
        await takeUpPad();
        const onPad = cap();

        expect({ onMouse, onPad }).toEqual({
            onMouse: { key: "H", glyph: undefined },
            onPad: { key: undefined, glyph: "D-pad down" },
        });
    },
);
