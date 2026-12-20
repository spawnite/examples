// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import {
    GamepadButton,
    takeInput,
    type TakeInputOptions,
} from "@spawnite/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
    baseFixture,
    createFixtureSource,
} from "../../../src/hud/carShop/fixtureSource";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import { previewWords } from "../../../src/hud/carShop/words";
import { GaragePage } from "../../../src/hud/garage/GaragePage";
import { ShopPage } from "../../../src/hud/shop/ShopPage";

//  The showroom's side switch on a pad, beneath the lobby's search strip,
//  which cancels a live search on X from anywhere: X stays the strip's,
//  and the triggers pick the side.

/** Every panel that took the input, in the order taken. */
const takers = vi.hoisted(() => [] as TakeInputOptions[]);

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InCanvas: () => null,
        takeInput: (options: TakeInputOptions = {}) => {
            takers.push(options);
            return () => takers.splice(takers.indexOf(options), 1);
        },
        useFreeCursor: () => undefined,
        usePreferredInput: () => engine.InputType.Gamepad,
        //  The live source's reads, which the fixture replaces: no world.
        useWorld: () => ({}),
        usePlayer: () => undefined,
        useQueryFirst: () => undefined,
        useTrait: () => undefined,
        useProducts: () => ({}),
        useSubscription: () => ({}),
        takeCancel: () => () => undefined,
    };
});
vi.mock("../../../src/hud/carPreview/ShowroomCar", () => ({
    ShowroomCar: () => null,
}));

afterEach(() => {
    document.body.replaceChildren();
    takers.length = 0;
});

/** Presses the pad's `button` as the engine's route hands it on: the
 *  panel taken last hears it first, and the first that takes it ends it. */
function pressPad(button: GamepadButton) {
    act(() => {
        [...takers].reverse().some((taker) => taker.onGamepad?.(button));
    });
}

/** The search strip's take: X cancels a live search from anywhere. */
function takeSearchStrip(cancel: () => void) {
    return takeInput({
        onGamepad: (button) => {
            if (button !== GamepadButton.West) return false;
            cancel();
            return true;
        },
    });
}

/** The Shop has a segmented choice and the Garage has two toggles. */
function readSide() {
    return [previewWords.orange, previewWords.blue].find(
        (name) =>
            screen.queryByRole("radio", { name, checked: true }) ||
            screen.queryByRole("button", { name, pressed: true }),
    );
}

const pages = [
    [
        "the shop",
        () => <ShopPage initialKey="nightTide" onBack={() => undefined} />,
    ],
    ["the garage", () => <GaragePage onBack={() => undefined} />],
] as const;

describe.each(pages)("the side switch on %s", (_name, page) => {
    it("leaves X to the search strip opened before it, and picks the side on the triggers", () => {
        const cancel = vi.fn();
        takeSearchStrip(cancel);
        render(
            <CarShopSourceContext value={createFixtureSource(baseFixture, {})}>
                {page() as ReactNode}
            </CarShopSourceContext>,
        );
        expect(readSide()).toBe(previewWords.orange);
        pressPad(GamepadButton.West);
        expect(cancel).toHaveBeenCalledOnce();
        expect(readSide()).toBe(previewWords.orange);
        pressPad(GamepadButton.RightTrigger);
        expect(readSide()).toBe(previewWords.blue);
        //  The right trigger again keeps Blue: each trigger names a side.
        pressPad(GamepadButton.RightTrigger);
        expect(readSide()).toBe(previewWords.blue);
        pressPad(GamepadButton.LeftTrigger);
        expect(readSide()).toBe(previewWords.orange);
        expect(cancel).toHaveBeenCalledOnce();
    });
});
