// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import { trackMovementKeys, WorldProvider } from "@spawnite/engine";
import type { Scene } from "@spawnite/engine/testing";
import type { ReactNode } from "react";
import { BoundPrompt } from "../../src/farm/BoundPrompt";
import { farm } from "../../src/farm/farm.plugin";
import { PadBadge } from "../../src/farm/PadBadge";
import { PromptKey } from "../../src/farm/PricedPrompt";
import { it, openFarm } from "./farmyard";
import { takeUpPad } from "./pad";

//  A prompt names the control of the device the player last used: the
//  key for a mouse, and the pad's button while a pad is in hand.

/** Draws `children` beside the farm's world, with the page's own reader
 *  of the keys and pads, and reads the prompt's text and pad glyph. */
async function drawPrompt(scene: Scene, children: ReactNode) {
    const yard = await openFarm(scene);
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>{children}</WorldProvider>,
    );
    onTestFinished(view.unmount);
    return () => ({
        text: view.container.textContent,
        glyph:
            view.container
                .querySelector("[data-gamepad-glyph]")
                ?.getAttribute("aria-label") ?? null,
    });
}

//  A press point's plate, such as a plot's Sow, reads Click for a mouse,
//  since the plate is what the player clicks, and shows the pad's A, the
//  farm's press there, while a pad is in hand.
it(
    "shows Click for a mouse and A for a pad",
    { timeout: 60_000 },
    async ({ scene }) => {
        const read = await drawPrompt(scene, <PromptKey />);

        const onMouse = read();
        await takeUpPad();
        const onPad = read();

        expect({ onMouse, onPad }).toEqual({
            onMouse: { text: "Click", glyph: null },
            onPad: { text: expect.any(String), glyph: "A button" },
        });
    },
);

//  A pick on a number key, such as a request card's fill, has no
//  button on a pad, so its cap steps aside rather than name a key the
//  player cannot press.
it(
    "shows a number key's cap for a mouse and nothing for a pad",
    { timeout: 60_000 },
    async ({ scene }) => {
        const read = await drawPrompt(
            scene,
            <BoundPrompt input={farm.actions.pickFirst} />,
        );

        const onMouse = read().text;
        await takeUpPad();
        const onPad = read().text;

        expect({ onMouse, onPad }).toEqual({ onMouse: "1", onPad: "" });
    },
);

//  The bag's and the book's tiles carry their pad button on the corner
//  while a pad is in hand, and nothing for a mouse, which clicks them.
it.for([
    ["bag", farm.actions.toggleBag, "Y button"],
    ["book", farm.actions.toggleBook, "Left trigger"],
] as const)(
    "shows the %s tile's pad button only while a pad is in hand",
    { timeout: 60_000 },
    async ([, action, glyph], { scene }) => {
        const read = await drawPrompt(scene, <PadBadge input={action} />);

        const onMouse = read().glyph;
        await takeUpPad();
        const onPad = read().glyph;

        expect({ onMouse, onPad }).toEqual({ onMouse: null, onPad: glyph });
    },
);
