// @vitest-environment jsdom
import { holdTestTempo } from "../tempo";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    type WheelPad,
    WheelPointer,
    wheelTuning,
} from "../../../src/combat/radialMenu";
import {
    RadialMenu,
    type RadialMenuProps,
    type RadialMenuSlot,
} from "../../../src/combat/views/RadialMenu";

holdTestTempo();

//  The engine's primitives draw into its HUD's portal, which this page
//  has none of: here each is the element it stands for.
vi.mock("@spawnite/engine", async (importOriginal) => {
    type Props = { className?: string; style?: object; children?: ReactNode };
    const element =
        (tag: string) =>
        ({ className, style, children }: Props) =>
            createElement(tag, { className, style }, children);
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        Panel: element("div"),
        Text: element("div"),
        Image: element("img"),
    };
});

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const slots: RadialMenuSlot[] = ["a", "b", "c", "d"].map((id) => ({
    id,
    label: `Skill ${id}`,
    icon: `${id}.png`,
}));
const at = { x: 400, y: 300 };

let root: Root;
let host: HTMLDivElement;
let target: HTMLCanvasElement;
let onPick: ReturnType<typeof vi.fn<(id: string) => void>>;
let onPress: ReturnType<typeof vi.fn<(pointer: WheelPointer) => void>>;
let onRelease: ReturnType<
    typeof vi.fn<(pointer: WheelPointer, isCanceled: boolean) => void>
>;
let onOpen: ReturnType<typeof vi.fn<(pointer: WheelPointer) => void>>;
//  The page's clock, in milliseconds, which each event carries.
let now = 10_000;

function mount(props: Partial<RadialMenuProps> = {}) {
    act(() => {
        root.render(
            <RadialMenu
                target={target}
                slots={slots}
                onPick={onPick}
                onPress={onPress}
                onRelease={onRelease}
                onOpen={onOpen}
                {...props}
            />,
        );
    });
}

/** A pointer event of `type` on `on`, with the fields jsdom leaves out,
 *  `after` milliseconds past the last. */
function fire(
    on: EventTarget,
    type: string,
    fields: {
        x?: number;
        y?: number;
        button?: number;
        buttons?: number;
        pointerType?: string;
        pointerId?: number;
        after?: number;
    } = {},
) {
    now += fields.after ?? 16;
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: fields.x ?? at.x,
        clientY: fields.y ?? at.y,
        button: fields.button ?? 0,
        buttons: fields.buttons ?? 0,
    });
    Object.defineProperty(event, "pointerType", {
        value: fields.pointerType ?? "mouse",
    });
    Object.defineProperty(event, "pointerId", {
        value: fields.pointerId ?? 1,
    });
    Object.defineProperty(event, "timeStamp", { value: now });
    act(() => {
        on.dispatchEvent(event);
    });
    return event;
}

const pressLeft = (x = at.x, y = at.y) =>
    fire(target, "pointerdown", { x, y, button: 0, buttons: 1 });
const moveTo = (x: number, y: number, buttons = 1, after = 16) =>
    fire(target, "pointermove", { x, y, button: -1, buttons, after });
const letGoLeft = (x = at.x, y = at.y) =>
    fire(target, "pointerup", { x, y, button: 0, buttons: 0 });
const drag = wheelTuning.dragPixels + 4;

const wheel = () => document.querySelector(".radial-menu");

beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    target = document.createElement("canvas");
    document.body.append(host, target);
    root = createRoot(host);
    onPick = vi.fn<(id: string) => void>();
    onPress = vi.fn<(pointer: WheelPointer) => void>();
    onRelease = vi.fn<(pointer: WheelPointer, isCanceled: boolean) => void>();
    onOpen = vi.fn<(pointer: WheelPointer) => void>();
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
    target.remove();
    document.body.innerHTML = "";
    vi.useRealTimers();
});

describe("the radial menu", () => {
    it("tells the game of a press as it goes down, before any move", () => {
        mount();
        pressLeft();
        expect(onPress).toHaveBeenCalledExactlyOnceWith(WheelPointer.Mouse);
        letGoLeft();
        expect(onRelease).toHaveBeenCalledExactlyOnceWith(
            WheelPointer.Mouse,
            false,
        );
        expect(onOpen).not.toHaveBeenCalled();
        expect(wheel()).toBeNull();
    });

    it("opens at the press on a drag, ending the press for the game", () => {
        mount();
        pressLeft();
        moveTo(at.x + drag, at.y);
        const shown = wheel() as HTMLElement | null;
        expect(shown).not.toBeNull();
        expect(shown?.style.left).toBe(`${at.x}px`);
        expect(shown?.style.top).toBe(`${at.y}px`);
        expect(shown?.querySelectorAll(".radial-menu-slot")).toHaveLength(4);
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(WheelPointer.Mouse);
        letGoLeft(at.x + 60, at.y);
        //  The open ended the press: its release is the wheel's alone.
        expect(onRelease).not.toHaveBeenCalled();
    });

    it("casts the slot the release lands on, once", () => {
        mount();
        pressLeft();
        moveTo(at.x + 60, at.y);
        letGoLeft(at.x + 60, at.y);
        expect(onPick).toHaveBeenCalledExactlyOnceWith("b");
        expect(wheel()).toBeNull();
    });

    it.for([1, 4])(
        "casts nothing when %s new slots arrive as the wheel is open",
        (count) => {
            mount();
            pressLeft();
            moveTo(at.x + 60, at.y);
            mount({
                slots: slots
                    .slice(0, count)
                    .map((slot) => ({ ...slot, id: `new-${slot.id}` })),
            });
            letGoLeft(at.x + 60, at.y);
            expect(onPick).not.toHaveBeenCalled();
            expect(wheel()).toBeNull();
        },
    );

    it("never opens for a stream that sweeps the pointer as it holds", () => {
        mount();
        //  Aiming as it presses: the pointer is moving at the press.
        for (let x = 200; x < at.x; x += 20) moveTo(x, at.y, 0);
        pressLeft();
        for (let x = at.x; x < at.x + 300; x += 20) moveTo(x, at.y);
        expect(wheel()).toBeNull();
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("never opens for a held press that sweeps after a pause", () => {
        mount();
        pressLeft();
        moveTo(at.x + 2, at.y, 1, wheelTuning.dragWindowSeconds * 1000 + 30);
        moveTo(at.x + 120, at.y);
        expect(wheel()).toBeNull();
        letGoLeft(at.x + 120, at.y);
        expect(onRelease).toHaveBeenCalledOnce();
    });

    it("casts nothing on a release in the centre", () => {
        mount();
        pressLeft();
        moveTo(at.x - 60, at.y);
        moveTo(at.x + 3, at.y - 2);
        letGoLeft(at.x + 3, at.y - 2);
        expect(onPick).not.toHaveBeenCalled();
    });

    it("casts nothing on a slot it refuses", () => {
        mount({
            readSlot: (id) => ({
                cooldownShare: id === "b" ? 0.5 : 0,
                isRefused: id === "b",
            }),
        });
        pressLeft();
        moveTo(at.x + 60, at.y);
        const icons = wheel()?.querySelectorAll(".radial-menu-slot");
        expect(icons?.[1].classList.contains("radial-menu-refused")).toBe(true);
        expect(icons?.[0].classList.contains("radial-menu-refused")).toBe(
            false,
        );
        letGoLeft(at.x + 60, at.y);
        expect(onPick).not.toHaveBeenCalled();
    });

    it("edges a cooling slot's sweep, and no slot that only refuses", () => {
        mount({
            readSlot: (id) => ({
                cooldownShare: id === "b" ? 0.5 : 0,
                isRefused: id === "b" || id === "c",
            }),
        });
        pressLeft();
        moveTo(at.x - 60, at.y);
        const ring = document.querySelector<HTMLElement>(".radial-menu-ring");
        const ticks = ring?.style.getPropertyValue("--radial-ticks") ?? "";
        //  Slot b spans 90 to 180 degrees past the ring's start, its rule
        //  the first 1.5: half its cooldown left puts the front at 135.75.
        expect(ticks.match(/--radial-sweep-edge/g)).toHaveLength(1);
        expect(ticks).toContain("var(--radial-sweep-edge) 134.25deg 135.75deg");
        expect(ring?.style.background).not.toContain("--radial-sweep-edge");
    });

    it("ends a held press, cancelled, when the page loses focus", () => {
        mount();
        pressLeft();
        act(() => {
            window.dispatchEvent(new Event("blur"));
        });
        expect(onRelease).toHaveBeenCalledExactlyOnceWith(
            WheelPointer.Mouse,
            true,
        );
    });

    it("shuts, casting nothing, when a menu takes the focus", () => {
        //  As the engine's play menu does on Escape, which it hears first.
        const menu = document.createElement("button");
        document.body.append(menu);
        mount();
        pressLeft();
        moveTo(at.x + 60, at.y);
        act(() => menu.focus());
        expect(wheel()).toBeNull();
        letGoLeft(at.x + 60, at.y);
        expect(onPick).not.toHaveBeenCalled();
    });

    it("opens whatever held the focus before the press", () => {
        const field = document.createElement("button");
        document.body.append(field);
        field.focus();
        mount();
        pressLeft();
        moveTo(at.x + 60, at.y);
        expect(wheel()).not.toBeNull();
    });

    it("takes no focus, so it traps none", () => {
        mount();
        const before = document.activeElement;
        pressLeft();
        moveTo(at.x + 60, at.y);
        expect(document.activeElement).toBe(before);
        expect(wheel()?.querySelector("button, [tabindex]")).toBeNull();
    });

    it("hears a left press made while the right is held", () => {
        mount();
        fire(target, "pointerdown", { button: 2, buttons: 2 });
        expect(onPress).not.toHaveBeenCalled();
        fire(target, "pointermove", { button: 0, buttons: 3 });
        expect(onPress).toHaveBeenCalledOnce();
        moveTo(at.x + 60, at.y, 3);
        expect(wheel()).not.toBeNull();
        fire(target, "pointermove", { x: at.x + 60, button: 0, buttons: 2 });
        expect(onPick).toHaveBeenCalledExactlyOnceWith("b");
    });

    it("leaves the right button alone", () => {
        mount();
        fire(target, "pointerdown", { button: 2, buttons: 2 });
        moveTo(at.x + 60, at.y, 2);
        fire(target, "pointerup", { button: 2, buttons: 0 });
        expect(wheel()).toBeNull();
        expect(onPress).not.toHaveBeenCalled();
    });

    it("opens on a touch's drag, however long it was held first", () => {
        mount();
        fire(target, "pointerdown", { pointerType: "touch", pointerId: 7 });
        expect(onPress).toHaveBeenCalledExactlyOnceWith(WheelPointer.Touch);
        fire(target, "pointermove", {
            pointerType: "touch",
            pointerId: 7,
            y: at.y - 60,
            after: 2000,
        });
        expect(wheel()).not.toBeNull();
        fire(target, "pointerup", {
            pointerType: "touch",
            pointerId: 7,
            y: at.y - 60,
        });
        expect(onPick).toHaveBeenCalledExactlyOnceWith("a");
    });
});

describe("the radial menu on a pad", () => {
    const pad: WheelPad = { isHeld: false, stick: { x: 0, y: 0 } };
    /** One frame of the pad's poll, with the pad as `hold` leaves it. */
    const frame = (hold: Partial<WheelPad>) => {
        Object.assign(pad, hold);
        act(() => {
            vi.advanceTimersToNextFrame();
        });
    };

    beforeEach(() => {
        Object.assign(pad, { isHeld: false, stick: { x: 0, y: 0 } });
    });

    it("opens on the hold, keeps the pick as the stick centres, casts once on the release", () => {
        mount({ readPad: () => pad });
        frame({});
        frame({ isHeld: true });
        expect(wheel()).not.toBeNull();
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(WheelPointer.Pad);
        frame({ stick: { x: 1, y: 0 } });
        frame({ stick: { x: 0, y: 0 } });
        expect(wheel()?.querySelector(".radial-menu-selected")).not.toBeNull();
        expect(onPick).not.toHaveBeenCalled();
        frame({ isHeld: false });
        frame({});
        expect(onPick).toHaveBeenCalledExactlyOnceWith("b");
        expect(wheel()).toBeNull();
    });

    it("casts nothing on a release before the stick picks", () => {
        mount({ readPad: () => pad });
        frame({});
        frame({ isHeld: true });
        frame({ stick: { x: 0.2, y: 0 } });
        frame({ isHeld: false });
        expect(onPick).not.toHaveBeenCalled();
        expect(wheel()).toBeNull();
    });

    it("casts nothing on a slot it refuses", () => {
        mount({
            readPad: () => pad,
            readSlot: (id) => ({ cooldownShare: 0, isRefused: id === "b" }),
        });
        frame({});
        frame({ isHeld: true });
        frame({ stick: { x: 1, y: 0 } });
        frame({ isHeld: false });
        expect(onPick).not.toHaveBeenCalled();
    });
});
