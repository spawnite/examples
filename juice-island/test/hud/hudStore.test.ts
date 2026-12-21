import { afterEach, describe, expect, it, vi } from "vitest";
import {
    Placing,
    readLitTarget,
    tapFlashSeconds,
    useHud,
} from "../../src/hud/hudStore";
import { readFlashColour } from "../../src/views/HoverLight";
import { TapKind } from "../../src/controls/tap";

const tree = { kind: TapKind.Socket, index: 3 };
const press = { kind: TapKind.Press, index: 0 };

describe("readLitTarget", () => {
    it("lights what the pointer is on over the selection", () => {
        expect(
            readLitTarget({
                placing: Placing.None,
                hovered: press,
                selection: tree,
            }),
        ).toBe(press);
    });

    it("keeps the selection lit with no pointer, as on a phone", () => {
        expect(
            readLitTarget({
                placing: Placing.None,
                hovered: null,
                selection: tree,
            }),
        ).toBe(tree);
    });

    it("lights nothing while a palm is placed", () => {
        const placing = Object.values(Placing).find(
            (value) => value !== Placing.None,
        );
        expect(placing).toBeDefined();
        expect(
            readLitTarget({
                placing: placing ?? Placing.None,
                hovered: press,
                selection: tree,
            }),
        ).toBeNull();
    });
});

it("clears an emptied crate without disturbing a later selection", () => {
    const hud = useHud.getState();
    const crate = { kind: TapKind.Crate, index: 0 };
    hud.select(crate);
    hud.setHovered(crate);
    hud.answerTap(crate);
    hud.clearTarget(TapKind.Crate);
    expect(useHud.getState()).toMatchObject({
        selection: null,
        hovered: null,
        flash: null,
    });
    hud.select(tree);
    hud.setHovered(press);
    hud.clearTarget(TapKind.Crate);
    expect(useHud.getState()).toMatchObject({
        selection: tree,
        hovered: press,
    });
    useHud.setState(useHud.getInitialState(), true);
});

describe("the tap flash", () => {
    afterEach(() => {
        vi.useRealTimers();
        useHud.setState({ flash: null, taps: {} });
    });

    it("flashes the thing a tap landed on, then clears", () => {
        vi.useFakeTimers();
        useHud.getState().answerTap(press);
        expect(useHud.getState().flash).toMatchObject(press);
        vi.advanceTimersByTime(tapFlashSeconds * 1000);
        expect(useHud.getState().flash).toBeNull();
    });

    it("changes colour on a repeat tap and runs it its whole length", () => {
        vi.useFakeTimers();
        useHud.getState().answerTap(press);
        const first = useHud.getState().flash;
        vi.advanceTimersByTime((tapFlashSeconds * 1000) / 2);
        useHud.getState().answerTap(press);
        const second = useHud.getState().flash;
        if (!first || !second) throw new Error("Each tap should flash.");
        expect(readFlashColour(second)).not.toBe(readFlashColour(first));
        vi.advanceTimersByTime((tapFlashSeconds * 1000) / 2);
        expect(useHud.getState().flash).toBe(second);
        vi.advanceTimersByTime((tapFlashSeconds * 1000) / 2);
        expect(useHud.getState().flash).toBeNull();
    });
});
