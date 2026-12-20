// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
    GuideStep,
    useBuildGuide,
    useGuidedClass,
} from "../../src/home/buildGuide";
import { GuideOverlay } from "../../src/home/GuideOverlay";
import { BuildTab, listTabPieces, palette } from "../../src/home/palette";
import { HomePiece } from "../../src/home/pieces";
import { takePiece, useHammer } from "../../src/home/toolStore";
import {
    closeBuildWheel,
    holdBuildWheelOpen,
    moveBuildWheel,
    openBuildWheel,
    readSliceMiddle,
    showBuildTab,
    useBuildWheel,
    wheelRadii,
} from "../../src/home/wheel";

//  The walk-through as a player who has never opened the wheel meets it:
//  one press lit at a time, each going out as it is made.

/** The hotbar's cell and the strip's key, by the class that lights each. */
function Keys() {
    return (
        <>
            <i
                data-testid="hammer"
                className={useGuidedClass(GuideStep.Hammer)}
            />
            <i
                data-testid="wheel"
                className={useGuidedClass(GuideStep.Wheel)}
            />
        </>
    );
}

beforeEach(() => {
    useBuildGuide.setState({ piece: HomePiece.Chest });
});
afterEach(() => {
    closeBuildWheel();
    takePiece(palette[0]);
    useHammer.setState({ isHolding: false });
    useBuildGuide.setState({ piece: null });
});

function mount() {
    const view = render(
        <>
            <Keys />
            {/*  The wheel's box, which the overlay draws inside. */}
            <div role="group" aria-label="Pieces" />
            <GuideOverlay />
        </>,
    );
    /** What is lit now, and the words over the wheel. */
    const read = () => ({
        hammer: view.getByTestId("hammer").className !== "",
        wheel: view.getByTestId("wheel").className !== "",
        tab: document.documentElement.dataset.llGuide !== undefined,
        slice: view.container.querySelector(".ll-guide-slice") !== null,
        words: view.queryByRole("status")?.textContent ?? null,
    });
    return { view, read };
}

const dark = {
    hammer: false,
    wheel: false,
    tab: false,
    slice: false,
    words: null,
};

it("lights the hammer's cell, the right button, the Stations tab and the chest's slice in turn, then nothing once the chest is in hand", () => {
    const { view, read } = mount();
    expect(read()).toEqual({ ...dark, hammer: true });
    act(() => useHammer.setState({ isHolding: true }));
    expect(read()).toEqual({ ...dark, wheel: true });
    act(() => openBuildWheel(BuildTab.Build, false));
    expect(read()).toEqual({
        ...dark,
        tab: true,
        words: "Press 2 for Stations",
    });
    act(() => showBuildTab(BuildTab.Stations));
    const lit = {
        ...dark,
        slice: true,
        words: "Point at the chest, then let go",
    };
    expect(read()).toEqual(lit);
    //  A tap leaves the wheel open for a click.
    act(holdBuildWheelOpen);
    expect(read()).toEqual({ ...lit, words: "Click the chest" });
    //  Pointed at, the wheel's own focus shows it.
    const pieces = listTabPieces(BuildTab.Stations);
    const turn =
        (readSliceMiddle(pieces.indexOf(HomePiece.Chest), pieces.length) *
            Math.PI) /
        180;
    const reach = (wheelRadii.outer + wheelRadii.hub) / 2;
    act(() => moveBuildWheel(Math.sin(turn) * reach, -Math.cos(turn) * reach));
    expect(useBuildWheel.getState().target).not.toBeNull();
    expect(read().slice).toBe(false);
    act(() => {
        takePiece(HomePiece.Chest);
        closeBuildWheel();
    });
    expect(read()).toEqual(dark);
    view.unmount();
});

it("skips what the player already did: a wheel that opens on Stations lights no tab", () => {
    takePiece(HomePiece.Kiln);
    useHammer.setState({ isHolding: true });
    openBuildWheel(BuildTab.Stations, false);
    const { view, read } = mount();
    expect(read()).toMatchObject({ tab: false, slice: true });
    view.unmount();
});

it("lights nothing with no piece to walk to, and leaves no mark on the page once it goes", () => {
    const { view, read } = mount();
    act(() => {
        useHammer.setState({ isHolding: true });
        openBuildWheel(BuildTab.Build, false);
    });
    expect(read().tab).toBe(true);
    act(() => useBuildGuide.setState({ piece: null }));
    expect(read()).toEqual(dark);
    view.unmount();
    expect(document.documentElement.dataset.llGuide).toBeUndefined();
});
