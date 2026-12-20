// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InputType } from "@spawnite/engine";
import { MouseGuide } from "../../../src/combat/views/MouseGuide";
import { pointerGround } from "../../../src/combat/views/Swordplay";

//  The input the player last used, the guide's writes and its frame; a
//  stand-in character at the origin, with no monster to ring.
const { state } = vi.hoisted(() => ({
    state: {
        input: "keyboard-and-mouse",
        points: [] as { x: number; y: number }[],
        frame: undefined as (() => void) | undefined,
        character: { get: () => ({ position: { x: 0, y: 0, z: 0 } }) },
    },
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    readPreferredInput: () => state.input,
    readLocalCharacter: () => state.character,
    useWorld: () => ({}),
    setInput: (_handle: unknown, point: { x: number; y: number }) => {
        state.points.push(point);
    },
}));
vi.mock("@react-three/fiber", () => ({
    extend: () => undefined,
    useFrame: (frame: () => void) => {
        state.frame = frame;
    },
}));
vi.mock("../../../src/combat/mouseGuide", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/combat/mouseGuide")
    >()),
    findSwordTarget: () => undefined,
}));
vi.mock("../../../src/combat/weapons", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../src/combat/weapons")>()),
    isWeaponHeld: () => false,
}));

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

/** A mouse's move on the page, as a nudge of the desk makes. */
function nudgeMouse() {
    const event = new Event("pointermove");
    Object.assign(event, { pointerType: "mouse" });
    window.dispatchEvent(event);
}

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.assign(pointerGround, { x: -9.5, z: -3.2, isSet: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<MouseGuide />));
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
    state.points.length = 0;
    state.input = InputType.KeyboardAndMouse;
    pointerGround.isSet = false;
});

it("guides from the cursor while the mouse is the input in use", () => {
    state.input = InputType.KeyboardAndMouse;
    nudgeMouse();
    state.frame?.();
    expect(state.points.at(-1)?.x).toBeLessThan(0);
});

it("lets the cursor go once the pad is the input in use, whatever the mouse's moves", () => {
    state.input = InputType.KeyboardAndMouse;
    nudgeMouse();
    state.frame?.();
    expect(state.points.at(-1)?.x).toBeLessThan(0);
    state.input = InputType.Gamepad;
    nudgeMouse();
    state.frame?.();
    expect(state.points.at(-1)).toEqual({ x: 0, y: 0 });
});
