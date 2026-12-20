// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, onTestFinished, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import { WorldProvider } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { groups } from "../../src/group/groups.plugin";
import { StarterObjectives } from "../../src/hud/StarterObjectives";

//  The first card's note as the HUD draws it: after the card's step, and
//  gone with the card's own note or behind another card.

const cards = vi.hoisted(() => ({ list: [] as unknown[] }));
const prompted = vi.hoisted(() => ({ inputs: [] as unknown[] }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    InputPrompt: ({ input }: { input: unknown }) => {
        prompted.inputs.push(input);
        return <kbd>key</kbd>;
    },
}));
vi.mock("../../src/hud/starterChain", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/starterChain")>()),
    readStarterObjectives: () => cards.list,
}));

const before = "Press ";
const after = " to invite friends before anyone plants";
const line = { before, after };
const plant = { key: "plant", label: "Plant your lantern", isComplete: false };
const first = {
    key: "first-night",
    title: "First",
    steps: [plant],
};
const second = {
    key: "second",
    title: "Second",
    steps: [{ key: "chest", label: "Build a chest", isComplete: false }],
};

function draw(world: World, list: unknown[]) {
    cards.list = list;
    const view = render(
        <WorldProvider world={world}>
            <StarterObjectives />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

beforeEach(() => {
    cards.list = [];
    prompted.inputs = [];
});

describe("the first card's note", () => {
    it("stands after the step, outside its plate, with the plant current", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const input = groups.actions.open;
        const view = draw(world, [{ ...first, note: { line, input } }, second]);
        //  One sentence with the key inside it, as a step's line draws it.
        const note = view.getByText(
            (_, element) =>
                element?.tagName === "SPAN" &&
                element.textContent === `${before}key${after}`,
        );
        const step = view.getByText("Plant your lantern");
        expect(
            step.compareDocumentPosition(note) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(note.closest("[role=region]")).toBeNull();
        //  The group's key inside its words, and no other.
        expect(new Set(prompted.inputs)).toEqual(new Set([input]));
        expect(note.querySelector("kbd")).not.toBeNull();
        expect(
            step.closest("[aria-current]")?.getAttribute("aria-current"),
        ).toBe("step");
    });

    it("is not drawn without one, nor for a card that is done", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const words = new RegExp(after);
        expect(draw(world, [first, second]).queryByText(words)).toBeNull();
        const done = { ...first, steps: [{ ...plant, isComplete: true }] };
        expect(
            draw(world, [{ ...done, note: { line } }, second]).queryByText(
                words,
            ),
        ).toBeNull();
    });
});
