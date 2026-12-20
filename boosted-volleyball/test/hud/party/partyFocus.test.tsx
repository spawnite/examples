// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { usePartyFocusKey } from "../../../src/hud/party/partyFocus";

afterEach(cleanup);

/** Two members' tags and an own tag with no card, as the home draws them. */
function Party() {
    usePartyFocusKey();
    return (
        <>
            <button type="button">Quick play</button>
            <span className="ss-plate-pane is-tag">
                <button type="button" className="ss-plate-button">
                    Bo
                </button>
            </span>
            <span className="ss-plate-pane is-tag">
                <button type="button" className="ss-plate-button">
                    Cy
                </button>
            </span>
        </>
    );
}

const pressP = () =>
    act(() => {
        window.dispatchEvent(
            new KeyboardEvent("keydown", { code: "KeyP", key: "p" }),
        );
    });

it("walks the party's tags on P, from the menu to each tag and round", () => {
    render(<Party />);
    act(() => screen.getByRole("button", { name: "Quick play" }).focus());
    pressP();
    expect(screen.getByRole("button", { name: "Bo" })).toHaveFocus();
    pressP();
    expect(screen.getByRole("button", { name: "Cy" })).toHaveFocus();
    pressP();
    expect(screen.getByRole("button", { name: "Bo" })).toHaveFocus();
});

it("leaves P alone while a card or an ask holds the focus", () => {
    render(
        <>
            <Party />
            <section className="ss-member-card" aria-label="Bo">
                <button type="button">Make leader</button>
            </section>
        </>,
    );
    act(() => screen.getByRole("button", { name: "Make leader" }).focus());
    pressP();
    expect(screen.getByRole("button", { name: "Make leader" })).toHaveFocus();
});

it("walks the strip's marks where the strip shows, where its key cap stands", () => {
    render(
        <>
            <Party />
            <span className="ss-party-strip">
                <button type="button" className="ss-party-mark">
                    B
                </button>
            </span>
        </>,
    );
    pressP();
    expect(screen.getByRole("button", { name: "B" })).toHaveFocus();
});

it("walks on from the marks to Friends, and to Friends alone for a player alone", () => {
    const { unmount } = render(
        <>
            <Party />
            <span className="ss-party-strip">
                <button type="button" className="ss-party-mark">
                    B
                </button>
                <button type="button" className="ss-party-friends">
                    Friends
                </button>
            </span>
        </>,
    );
    pressP();
    expect(screen.getByRole("button", { name: "B" })).toHaveFocus();
    pressP();
    expect(screen.getByRole("button", { name: "Friends" })).toHaveFocus();
    pressP();
    expect(screen.getByRole("button", { name: "B" })).toHaveFocus();
    unmount();
    render(
        <>
            <Party />
            <span className="ss-party-strip">
                <button type="button" className="ss-party-friends">
                    Friends
                </button>
            </span>
        </>,
    );
    pressP();
    expect(screen.getByRole("button", { name: "Friends" })).toHaveFocus();
});
