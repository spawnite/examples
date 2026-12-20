// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    useCursor,
    useLoading,
    useMenu,
    WorldProvider,
} from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { game } from "../../../src/game";
import {
    baseFixture,
    createFixtureSource,
} from "../../../src/hud/carShop/fixtureSource";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import { notInDeck, previewWords } from "../../../src/hud/carShop/words";
import { GaragePage } from "../../../src/hud/garage/GaragePage";

//  Sandshot-side Garage control ownership checks: verifies GaragePage holds
//  the cursor free via useFreeCursor and handles Backspace cleanly across its
//  focused controls (paint swatch, Number tab button, Door number slider, and
//  Showroom button). Stock PlayMenu fullscreen Escape recovery is tested in
//  packages/engine/test/components/PlayMenuFullscreenEscape.test.tsx (where
//  PlayMenu is mounted directly).

vi.mock("../../../src/car/liveryChoice", () => ({ isLiveryChoiceOn: false }));
vi.mock("../../../src/hud/carPreview/Showroom", () => ({
    Showroom: () => (
        <div data-testid="showroom">
            <button type="button">Orange</button>
            <button type="button">Blue</button>
        </div>
    ),
}));

function dispatchKey(target: EventTarget, code: string) {
    const event = new KeyboardEvent("keydown", {
        code,
        key: code,
        bubbles: true,
        cancelable: true,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
}

let world: ReturnType<typeof createGameWorld> | null = null;

afterEach(() => {
    world?.destroy();
    world = null;
    document.body.replaceChildren();
    useMenu.setState(useMenu.getInitialState(), true);
    useCursor.setState(useCursor.getInitialState(), true);
    useLoading.setState(useLoading.getInitialState(), true);
    vi.restoreAllMocks();
});

function mountGarage() {
    world = createGameWorld(game);
    useLoading.setState({ ready: true, covered: false });
    const onBack = vi.fn();
    const source = createFixtureSource(baseFixture);
    const view = render(
        <WorldProvider world={world}>
            <CarShopSourceContext value={source}>
                <GaragePage onBack={onBack} />
            </CarShopSourceContext>
        </WorldProvider>,
    );
    return { view, onBack };
}

describe("GaragePage cursor freedom and Backspace ownership", () => {
    it("holds cursor free and routes Backspace to Back across swatch, Number tab, Door number slider, and Showroom button", () => {
        const { view, onBack } = mountGarage();

        expect(useCursor.getState().freed).toBe(true);

        const swatch = screen.getAllByRole("button")[0];
        swatch.focus();
        expect(dispatchKey(swatch, "Backspace")).toBe(true);
        expect(onBack).toHaveBeenCalledTimes(1);

        const numberTab = screen.getByRole("button", {
            name: notInDeck.numberTab,
        });
        fireEvent.click(numberTab);

        const slider = screen.getByRole("slider");
        slider.focus();
        expect(dispatchKey(slider, "Backspace")).toBe(true);
        expect(onBack).toHaveBeenCalledTimes(2);

        const showroomButton = screen.getByRole("button", { name: "Orange" });
        showroomButton.focus();
        expect(dispatchKey(showroomButton, "Backspace")).toBe(true);
        expect(onBack).toHaveBeenCalledTimes(3);

        //  Back shows the key and is a press of its own, each once.
        const back = screen.getByRole("button", { name: previewWords.back });
        back.focus();
        expect(dispatchKey(back, "Backspace")).toBe(true);
        expect(onBack).toHaveBeenCalledTimes(4);
        act(() => back.click());
        expect(onBack).toHaveBeenCalledTimes(5);

        view.unmount();
        expect(useCursor.getState().freed).toBe(false);
    });

    it("releases useFreeCursor and Backspace ownership cleanly across repeated mount/unmount cycles", () => {
        for (let cycle = 0; cycle < 3; cycle++) {
            const { view, onBack } = mountGarage();
            expect(useCursor.getState().freed).toBe(true);

            const swatch = screen.getAllByRole("button")[0];
            swatch.focus();
            expect(dispatchKey(swatch, "Backspace")).toBe(true);
            expect(onBack).toHaveBeenCalledOnce();

            view.unmount();
            world?.destroy();
            world = null;
            expect(useCursor.getState().freed).toBe(false);
        }
    });
});
