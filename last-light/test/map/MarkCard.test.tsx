// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, onTestFinished } from "vitest";
import { MarkCard, type MarkStateTone } from "../../src/map/MarkCard";

//  A card's state line in its tone's colour: a ready site in the ink, a
//  lit lamp in amber, kept for light and the reader's own places.

/** The colour the card draws the state `state` in, under `tone`. */
function readStateColor(state: string, tone: MarkStateTone) {
    const view = render(
        <MarkCard
            title="A mark"
            state={state}
            stateTone={tone}
            noun="the mark"
            point={{ waypoint: null, ping: null }}
        />,
    );
    onTestFinished(view.unmount);
    return (screen.getByText(state).closest("[data-mark-state]") as HTMLElement)
        .style.color;
}

it("draws a ready site's state in the ink and a lit lamp's in amber", () => {
    expect(readStateColor("Ready", "ink")).toBe("var(--hud-ink)");
    expect(readStateColor("Lit", "lit")).toBe("rgb(255, 197, 107)");
});
