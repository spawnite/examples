// @vitest-environment jsdom
import { trackMovementKeys } from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import {
    RankScreenFrame,
    type RankScreenFrameProps,
} from "../../../src/hud/rank/RankScreen";
import { hintWords } from "../../../src/lobby/homeContent";
import { HomeLink } from "../../../src/lobby/useHome";
import type { StripView } from "../../../src/lobby/searchStrip";

// The rail tests drive the input handlers directly. Here a real key
// travels through the engine so the browser cannot also act on it.
describe("the Rank page's Back", () => {
    it.each([
        ["Play ranked", "Play ranked"],
        ["Back itself", hintWords.back],
    ])("takes the Backspace key it shows, once, from %s", (_, name) => {
        const world = createGameWorld(game);
        const stopKeys = trackMovementKeys(window, world);
        const onBack = vi.fn();
        try {
            render(
                <RankScreenFrame
                    home={{ link: HomeLink.Connected, strip: null }}
                    onBack={onBack}
                    onPlay={vi.fn()}
                    canPlay
                >
                    <button type="button">Play ranked</button>
                </RankScreenFrame>,
            );
            expect(screen.getByLabelText("Backspace")).toBeInTheDocument();
            const button = screen.getByRole("button", { name });
            button.focus();
            const event = new KeyboardEvent("keydown", {
                code: "Backspace",
                key: "Backspace",
                bubbles: true,
                cancelable: true,
            });
            button.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
            expect(onBack).toHaveBeenCalledOnce();
        } finally {
            cleanup();
            stopKeys();
            world.destroy();
        }
    });

    it("goes back once on a click, with Play Ranked closed too", () => {
        const onBack = vi.fn();
        render(
            <RankScreenFrame
                home={{ link: HomeLink.Connected, strip: null }}
                onBack={onBack}
                onPlay={vi.fn()}
                canPlay={false}
            >
                {null}
            </RankScreenFrame>,
        );
        const back = screen.getByRole("button", { name: hintWords.back });
        expect(back).toBeEnabled();
        act(() => back.click());
        expect(onBack).toHaveBeenCalledOnce();
    });
});

describe("the Rank page's Select", () => {
    const searching: StripView = {
        title: "Searching for Ranked",
        clock: "0:22",
        line: null,
        canCancel: true,
        isWorking: true,
        nextMode: null,
    };

    function renderFrame({
        canPlay = true,
        strip = null,
    }: Partial<Pick<RankScreenFrameProps, "canPlay">> & {
        strip?: StripView | null;
    } = {}) {
        const onPlay = vi.fn();
        const onBack = vi.fn();
        render(
            <RankScreenFrame
                home={{ link: HomeLink.Connected, strip }}
                onBack={onBack}
                onPlay={onPlay}
                canPlay={canPlay}
            >
                {null}
            </RankScreenFrame>,
        );
        return { onPlay, onBack };
    }

    it("is a button that plays Ranked once on a click", () => {
        const { onPlay, onBack } = renderFrame();
        try {
            const select = screen.getByRole("button", {
                name: hintWords.select,
            });
            act(() => select.click());
            expect(onPlay).toHaveBeenCalledOnce();
            expect(onBack).not.toHaveBeenCalled();
        } finally {
            cleanup();
        }
    });

    it("prints the Enter key beside its word", () => {
        renderFrame();
        try {
            const select = screen.getByRole("button", {
                name: hintWords.select,
            });
            expect(select.querySelector("kbd")).toHaveTextContent("Enter");
        } finally {
            cleanup();
        }
    });

    it.each([
        ["Play Ranked is closed", { canPlay: false }],
        ["a search runs", { canPlay: false, strip: searching }],
    ])("is gone while %s", (_, facts) => {
        renderFrame(facts);
        try {
            expect(
                screen.queryByRole("button", { name: hintWords.select }),
            ).toBeNull();
            expect(screen.queryByText(hintWords.select)).toBeNull();
        } finally {
            cleanup();
        }
    });
});
