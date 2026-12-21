// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePartyFocusKey } from "../../../src/hud/party/partyFocus";

afterEach(cleanup);

function Party({ press }: { press: () => void }) {
    usePartyFocusKey(press);
    return (
        <>
            <button type="button">Quick play</button>
            <input aria-label="Chat" />
            <section className="ss-member-card">
                <button type="button">Make leader</button>
            </section>
        </>
    );
}

it("opens once on P and keeps the focused action for the return", () => {
    const press = vi.fn();
    render(<Party press={press} />);
    const play = screen.getByRole("button", { name: "Quick play" });
    play.focus();
    fireEvent.keyDown(play, { code: "KeyP" });
    fireEvent.keyDown(play, { code: "KeyP", repeat: true });
    expect(press).toHaveBeenCalledOnce();
    expect(play).toHaveFocus();
});

it("leaves modified shortcuts, chat and a member's card alone", () => {
    const press = vi.fn();
    render(<Party press={press} />);
    const play = screen.getByRole("button", { name: "Quick play" });
    play.focus();
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"])
        expect(
            fireEvent.keyDown(play, { code: "KeyP", [modifier]: true }),
        ).toBe(true);
    for (const control of [
        screen.getByRole("textbox"),
        screen.getByRole("button", { name: "Make leader" }),
    ]) {
        control.focus();
        expect(fireEvent.keyDown(control, { code: "KeyP" })).toBe(true);
        expect(control).toHaveFocus();
    }
    expect(press).not.toHaveBeenCalled();
});
