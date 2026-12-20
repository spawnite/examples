// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import { useMenu, type PanelProps } from "@spawnite/engine";
import { FarmCornerButtons } from "../../src/farm/FarmCornerButtons";

//  The HUD layer lives in the canvas; here the corner's panel draws in
//  place, and the chat's button, which reads the room, draws nothing.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <section>{children}</section>
    ),
    TextChatButton: () => null,
}));

it.each([
    { pointer: "a mouse", isCoarse: false },
    { pointer: "a finger", isCoarse: true },
])(
    "opens the menu from the engine's own button under $pointer",
    ({ isCoarse }) => {
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: isCoarse && query === "(pointer: coarse)",
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
        }));
        onTestFinished(() => {
            useMenu.getState().closeMenu();
            vi.unstubAllGlobals();
        });
        const view = render(<FarmCornerButtons />);
        onTestFinished(view.unmount);
        const button = screen.getByRole("button", { name: "Menu" });

        fireEvent.click(button);

        //  The mark a tutorial's dim lets a press through by.
        expect(button.hasAttribute("data-menu-button")).toBe(true);
        expect(useMenu.getState().open).toBe(true);
    },
);
