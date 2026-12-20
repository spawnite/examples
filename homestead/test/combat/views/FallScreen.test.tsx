// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { useSettings } from "@spawnite/engine";
import { expect, it, onTestFinished, vi } from "vitest";
import { FallScreen } from "../../../src/combat/views/FallScreen";

//  The HUD layer and its panels live in the canvas; here they draw in
//  place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: PropsWithChildren) => <div>{children}</div>,
    Panel: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

//  The wait after a fall, as Game hands it the seconds: the line that
//  says what comes next, its count of whole seconds, and the line under
//  it that empties as the wait runs out.

it("counts the whole seconds left until the player is back", () => {
    const view = render(<FallScreen seconds={5} secondsLeft={2.2} />);
    onTestFinished(view.unmount);
    expect(view.getByRole("timer").textContent).toBe("Back on your feet in 3");
    view.rerender(<FallScreen seconds={5} secondsLeft={0.4} />);
    expect(view.getByRole("timer").textContent).toBe("Back on your feet in 1");
});

it("empties its line as the wait runs out", () => {
    const view = render(<FallScreen seconds={5} secondsLeft={2} />);
    onTestFinished(view.unmount);
    const line = view.getByRole("meter");
    expect(line.getAttribute("aria-valuenow")).toBe("2");
    expect(line.getAttribute("aria-valuemax")).toBe("5");
});

it("draws no emptying line with reduced motion on", () => {
    useSettings.setState({ reducedMotion: true });
    onTestFinished(() => {
        useSettings.setState({ reducedMotion: null });
    });
    const view = render(<FallScreen seconds={5} secondsLeft={2} />);
    onTestFinished(view.unmount);
    expect(view.queryByRole("meter")).toBeNull();
    expect(view.getByRole("timer").textContent).toBe("Back on your feet in 2");
});
