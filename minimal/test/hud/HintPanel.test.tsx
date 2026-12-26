import { act, render, screen } from "@testing-library/react";
import { Text, useLoading, useTime } from "@spawnite/engine";
import { afterEach, expect, it, vi } from "vitest";
import {
    HintPanel,
    hintSeconds,
    touchHintSeconds,
} from "../../src/hud/HintPanel";

const pointer = vi.hoisted(() => ({ isTouch: false }));

//  The HUD layer lives in the canvas; here it draws in place, with the
//  Panel a stand-in that draws its children alone. The pointer is the
//  test's to set.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useCoarsePointer: () => pointer.isTouch,
}));

afterEach(() => {
    pointer.isTouch = false;
    act(() => useTime.setState({ seconds: 0 }));
});

/** Steps the clock from `start` through `seconds` of play and checks the
 *  hint shows, fades, then leaves. */
function expectFade(start: number, seconds: number) {
    expect(screen.getByText("Collect the coins")).toBeVisible();

    act(() => useTime.setState({ seconds: start + seconds - 0.1 }));
    expect(screen.getByText("Collect the coins")).toBeVisible();

    //  Fading: the stand-in Panel draws no class, so a shot shows the fade.
    act(() => useTime.setState({ seconds: start + seconds + 0.1 }));
    expect(screen.getByText("Collect the coins")).toBeInTheDocument();

    act(() => useTime.setState({ seconds: start + seconds + 1 }));
    expect(screen.queryByText("Collect the coins")).toBeNull();
}

it.each([
    { isTouch: false, seconds: hintSeconds },
    { isTouch: true, seconds: touchHintSeconds },
])(
    "shows the guide for the game's own seconds, or throughout play where they are null, with touch set to $isTouch",
    ({ isTouch, seconds }) => {
        pointer.isTouch = isTouch;
        const page = render(
            <HintPanel>
                <Text>Collect the coins</Text>
            </HintPanel>,
        );

        if (seconds === null) {
            act(() => useTime.setState({ seconds: 600 }));
            expect(screen.getByText("Collect the coins")).toBeVisible();
        } else expectFade(0, seconds);
        page.unmount();
    },
);

//  Counted in seconds of play from the hint's mount, so a run that starts
//  late in the loop's clock shows it as long.
it("fades a hint after the seconds it is given, then gives the screen back", () => {
    act(() => useTime.setState({ seconds: 40 }));
    const page = render(
        <HintPanel seconds={8}>
            <Text>Collect the coins</Text>
        </HintPanel>,
    );

    expectFade(40, 8);
    page.unmount();
});

it("counts no second while the loading screen covers the page", () => {
    act(() => useLoading.setState({ covered: true }));
    const page = render(
        <HintPanel seconds={8}>
            <Text>Collect the coins</Text>
        </HintPanel>,
    );

    act(() => useTime.setState({ seconds: 20 }));
    act(() => useLoading.setState({ covered: false }));
    expectFade(20, 8);
    page.unmount();
});
