// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Slot, type PanelProps } from "@spawnite/engine";
import { FootSheet } from "../../src/town/FootSheet";

//  The HUD's slots live in a Game; here a Panel names the slot it was
//  given, so a test reads where the sheet stands.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children, slot }: Pick<PanelProps, "children" | "slot">) => (
        <div data-slot={slot}>{children}</div>
    ),
}));

/** A screen as tall as `height`, which the farm's short-screen query reads. */
function standScreen(height: number) {
    const original = globalThis.matchMedia;
    //  jsdom has no matchMedia; a stub of what the hook reads stands in.
    globalThis.matchMedia = ((query: string) => ({
        matches: query === "(max-height: 540px)" && height <= 540,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    })) as unknown as typeof matchMedia;
    onTestFinished(() => {
        globalThis.matchMedia = original;
    });
}

/** The sheet open. */
function openSheet() {
    const view = render(
        <FootSheet
            open
            title="Take to town"
            mainLabel="Go with nothing"
            onMain={vi.fn()}
            onCancel={vi.fn()}
        >
            <p>Goods</p>
        </FootSheet>,
    );
    onTestFinished(view.unmount);
    return view;
}

describe("FootSheet", () => {
    it("stands at the foot of a tall screen, over the move stick", () => {
        standScreen(844);
        const view = openSheet();
        expect(view.container.querySelector("[data-slot]")).toHaveProperty(
            "dataset.slot",
            Slot.Bottom,
        );
    });

    it("stands in the middle of a screen as short as a phone held sideways, where the room over the stick is too short", () => {
        standScreen(390);
        const view = openSheet();
        expect(view.container.querySelector("[data-slot]")).toHaveProperty(
            "dataset.slot",
            Slot.Center,
        );
    });
});
