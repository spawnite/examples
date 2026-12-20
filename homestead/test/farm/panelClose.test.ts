// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useMenu } from "@spawnite/engine";
import {
    closeOnPressOutside,
    useCloseUnderMenu,
} from "../../src/farm/panelClose";

const pointer = (target: Element, type: string, button = 0, pointerId = 1) =>
    target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button, pointerId }),
    );

//  As Chrome sends it: a pointer's click counts one and carries its id, and
//  a key's activation counts none.
const click = (target: Element, detail = 1, pointerId = 1) =>
    target.dispatchEvent(
        new PointerEvent("click", { bubbles: true, detail, pointerId }),
    );

const press = (target: Element, button = 0) => {
    pointer(target, "pointerdown", button);
    pointer(target, "pointerup", button);
    click(target);
};

describe("closeOnPressOutside", () => {
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    const setUp = () => {
        const panel = document.body.appendChild(document.createElement("div"));
        const inside = panel.appendChild(document.createElement("button"));
        //  As R3F's Canvas lays the scene out: its box, a wrapper, and the
        //  canvas three.js marks and renders to. drei anchors each prompt's
        //  box in the scene's box, whatever a game's class on the plate.
        const scene = document.body.appendChild(document.createElement("div"));
        const world = scene
            .appendChild(document.createElement("div"))
            .appendChild(document.createElement("canvas"));
        world.dataset.engine = "three.js";
        const plate = scene
            .appendChild(document.createElement("div"))
            .appendChild(document.createElement("button"));
        //  A surface that draws on a canvas of its own, as the minimap does.
        const sheet = document.body.appendChild(
            document.createElement("button"),
        );
        const sheetCanvas = sheet.appendChild(document.createElement("canvas"));
        const close = vi.fn();
        const swing = vi.fn();
        const readButtons = vi.fn();
        const pressPlate = vi.fn();
        plate.addEventListener("pointerdown", swing);
        plate.addEventListener("click", pressPlate);
        //  As the engine reads the mouse's buttons, from before any panel.
        document.addEventListener("pointerdown", readButtons, true);
        const giveBack = closeOnPressOutside(() => [panel], close);
        const giveAllBack = () => {
            giveBack();
            document.removeEventListener("pointerdown", readButtons, true);
        };
        return {
            inside,
            plate,
            world,
            sheet,
            sheetCanvas,
            close,
            swing,
            readButtons,
            pressPlate,
            giveAllBack,
        };
    };

    it("closes at a press outside and keeps that press from the game", () => {
        const { plate, close, swing, readButtons, pressPlate, giveAllBack } =
            setUp();
        press(plate);
        press(plate, 2);
        expect(close).toHaveBeenCalledTimes(2);
        expect(swing).not.toHaveBeenCalled();
        expect(readButtons).not.toHaveBeenCalled();
        expect(pressPlate).not.toHaveBeenCalled();
        giveAllBack();
    });

    it("keeps a press on the world from play", () => {
        const { world, close, readButtons, giveAllBack } = setUp();
        press(world);
        expect(close).toHaveBeenCalledOnce();
        expect(readButtons).not.toHaveBeenCalled();
        giveAllBack();
    });

    it("closes at a press on another surface and leaves that press to it", () => {
        const { sheet, sheetCanvas, close, readButtons, giveAllBack } = setUp();
        const pressSheet = vi.fn();
        sheet.addEventListener("click", pressSheet);
        press(sheetCanvas);
        expect(close).toHaveBeenCalledOnce();
        expect(readButtons).toHaveBeenCalledOnce();
        expect(pressSheet).toHaveBeenCalledOnce();
        giveAllBack();
    });

    it("leaves a press inside the panel alone", () => {
        const { inside, close, giveAllBack } = setUp();
        const pressInside = vi.fn();
        inside.addEventListener("click", pressInside);
        press(inside);
        expect(close).not.toHaveBeenCalled();
        expect(pressInside).toHaveBeenCalledOnce();
        giveAllBack();
    });

    it("swallows no click past the press that closed it", () => {
        vi.useFakeTimers();
        const { plate, pressPlate, giveAllBack } = setUp();
        //  A press dragged off ends with no click.
        pointer(plate, "pointerdown");
        pointer(plate, "pointerup");
        vi.runAllTimers();
        giveAllBack();
        //  A key's activation of the plate, with no press before it.
        click(plate, 0);
        expect(pressPlate).toHaveBeenCalledOnce();
    });

    it("lets a key's activation through while the press is still held", () => {
        const { plate, pressPlate, giveAllBack } = setUp();
        pointer(plate, "pointerdown");
        click(plate, 0);
        expect(pressPlate).toHaveBeenCalledOnce();
        giveAllBack();
    });

    it("swallows its own click whatever another pointer does", () => {
        vi.useFakeTimers();
        const { plate, pressPlate, giveAllBack } = setUp();
        pointer(plate, "pointerdown", 0, 1);
        pointer(plate, "pointerup", 0, 2);
        vi.runAllTimers();
        pointer(plate, "pointerup", 0, 1);
        click(plate);
        expect(pressPlate).not.toHaveBeenCalled();
        giveAllBack();
    });

    it("drops the swallow at that pointer's next press", () => {
        const { plate, pressPlate, giveAllBack } = setUp();
        pointer(plate, "pointerdown");
        //  The release fell outside the page, and the panel is shut.
        giveAllBack();
        pointer(plate, "pointerdown");
        click(plate);
        expect(pressPlate).toHaveBeenCalledOnce();
    });

    it("drops the swallow when the page loses its window", () => {
        const { plate, pressPlate, giveAllBack } = setUp();
        pointer(plate, "pointerdown");
        window.dispatchEvent(new Event("blur"));
        click(plate);
        expect(pressPlate).toHaveBeenCalledOnce();
        giveAllBack();
    });
});

describe("useCloseUnderMenu", () => {
    it("closes the panel as the menu opens over it", () => {
        const close = vi.fn();
        const { unmount } = renderHook(() => useCloseUnderMenu(close));
        act(() => useMenu.setState({ open: true }));
        expect(close).toHaveBeenCalledOnce();
        act(() => useMenu.setState({ open: false }));
        unmount();
    });
});
