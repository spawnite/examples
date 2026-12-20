// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { MotionConfig } from "motion/react";
import { afterEach, expect, it } from "vitest";
import { Treasury } from "../../src/hud/CoinPill";

//  The treasury's number: it rolls from the old value to the new one, and
//  stands at once where there is nothing to roll from or no motion wanted.

afterEach(() => document.body.replaceChildren());

/** The number the pill draws, which the screen reader skips for its words. */
const readNumber = () => document.querySelector(".origin-right")?.textContent;

it("shows the first value at once, with no roll up from zero", () => {
    render(<Treasury coins={1200} isVisiting={false} />);
    expect(readNumber()).toBe("1,200");
});

it("rolls from the old value to the new one, and names the new one at once", async () => {
    const { rerender } = render(<Treasury coins={1200} isVisiting={false} />);
    act(() => rerender(<Treasury coins={1250} isVisiting={false} />));
    expect(screen.getByText("1,250 coins")).toBeTruthy();
    expect(readNumber()).toBe("1,200");
    await waitFor(() => expect(readNumber()).toBe("1,250"));
});

it("shows the new value at once under reduced motion", () => {
    const shown = (coins: number) => (
        <MotionConfig reducedMotion="always">
            <Treasury coins={coins} isVisiting={false} />
        </MotionConfig>
    );
    const { rerender } = render(shown(1200));
    act(() => rerender(shown(980)));
    expect(readNumber()).toBe("980");
});

it("stands the number at its value when reduced motion turns on mid-roll, and keeps it when it turns off", () => {
    const shown = (coins: number, motion: "never" | "always") => (
        <MotionConfig reducedMotion={motion}>
            <Treasury coins={coins} isVisiting={false} />
        </MotionConfig>
    );
    const { rerender } = render(shown(1200, "never"));
    act(() => rerender(shown(1250, "never")));
    expect(readNumber()).toBe("1,200");
    act(() => rerender(shown(1250, "always")));
    expect(readNumber()).toBe("1,250");
    act(() => rerender(shown(1250, "never")));
    expect(readNumber()).toBe("1,250");
});
