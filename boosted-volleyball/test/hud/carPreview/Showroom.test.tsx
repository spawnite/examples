// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
    GamepadButton,
    useLoading,
    type TakeInputOptions,
} from "@spawnite/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Side } from "../../../src/rules/sides";
import { PaintKey } from "../../../src/car/carLook";
import { Showroom } from "../../../src/hud/carPreview/Showroom";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { keyBodies } from "../../../src/views/car/carBodies";
import {
    PreviewPlay,
    readKeyTurn,
} from "../../../src/hud/carPreview/showroomPlay";
import {
    stockSetup,
    nightTideSetup,
    apexGtSetup,
} from "../../../src/hud/carPreview/showroomSetup";
import {
    addTurn,
    advanceTurn,
    boostPreviewMs,
    studioReturnMs,
    useShowroom,
} from "../../../src/hud/carPreview/showroomState";
import {
    cancelStudioOpening,
    openStudio,
} from "../../../src/hud/carPreview/studioOpening";
import { notInDeck, previewWords } from "../../../src/hud/carShop/words";

//  The showroom's preview button and its shortcut: Y and R are taken, and
//  their glyph drawn, only while the preview can play, so the screen
//  around it keeps the keys otherwise. A pad's triggers pick the side from
//  anywhere on the screen, so a pad reaches it from every tab.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InCanvas: ({ children }: React.PropsWithChildren) => children,
    usePreferredInput: () => input.current,
    takeInput: (handlers: TakeInputOptions) => {
        taken.push(handlers);
        return () => taken.splice(taken.indexOf(handlers), 1);
    },
}));
const playEffect = vi.hoisted(() => vi.fn());
vi.mock("../../../src/views/effects/PointEffectPreview", () => ({
    PointEffectPreview: (props: unknown) => {
        playEffect(props);
        return null;
    },
}));
const taken = vi.hoisted(() => [] as TakeInputOptions[]);
const input = vi.hoisted(() => ({ current: "keyboard-and-mouse" }));
vi.mock("../../../src/hud/carPreview/Studio", () => ({ Studio: () => null }));
vi.mock("../../../src/hud/carPreview/ShowroomCar", () => ({
    ShowroomCar: () => null,
}));

afterEach(() => {
    document.body.replaceChildren();
    input.current = "keyboard-and-mouse";
});

/** Mounts the showroom over `play`. */
function mount(
    play: Parameters<typeof Showroom>[0]["play"],
    preview: Parameters<typeof Showroom>[0]["preview"] = null,
) {
    return render(
        <Showroom
            bodyKey="stock"
            paint={PaintKey.Teal}
            number={27}
            play={play}
            preview={preview}
        />,
    );
}

describe("Showroom", () => {
    it("uses the item's camera and lights, then the next body's when it has no override", () => {
        const props = {
            bodyKey: "stock" as const,
            paint: PaintKey.Teal,
            number: 27,
            play: { kind: PreviewPlay.Boost } as const,
            preview: null,
        };
        const view = render(<Showroom {...props} setup={apexGtSetup} />);
        expect(useShowroom.getState().setup).toBe(apexGtSetup);
        view.rerender(<Showroom {...props} />);
        expect(useShowroom.getState().setup).toBe(stockSetup);
        act(() => addTurn(0.4));
        view.rerender(<Showroom {...props} bodyKey="nightTide" />);
        const changed = useShowroom.getState();
        expect(changed.setup).toBe(nightTideSetup);
        expect(changed.turnOriginDegrees).toBeNull();
        expect(changed.turnRadians).toBeCloseTo(0.4);
        view.unmount();
    });

    it("takes the preview's keys and draws their glyph while the boost can play", () => {
        const view = mount({ kind: PreviewPlay.Boost });
        const button = screen.getByRole("button", {
            name: previewWords.previewBoost,
        });
        expect(button.querySelector("kbd")).not.toBeNull();
        //  The preview's keys, and the side's pad button.
        expect(taken).toHaveLength(2);
        view.unmount();
        expect(taken).toHaveLength(0);
    });

    it("offers no boost and no turn while a car's file is away", () => {
        useLoading.setState({ mountedScene: "court" });
        const setFile = (file: BodyFile) =>
            act(() =>
                useBodyFiles.setState({
                    files: {
                        [keyBodies.stock]: { file, isFetched: false, read: 1 },
                    },
                }),
            );
        setFile(BodyFile.Failed);
        const view = mount({ kind: PreviewPlay.Boost });
        try {
            const button = screen.getByRole("button", {
                name: previewWords.previewBoost,
            });
            expect(button).toBeDisabled();
            expect(screen.queryByText(previewWords.keysToTurn)).toBeNull();
            view.unmount();
            setFile(BodyFile.Ready);
            mount({ kind: PreviewPlay.Boost });
            expect(
                screen.getByRole("button", { name: previewWords.previewBoost }),
            ).toBeEnabled();
            expect(screen.getByText(previewWords.keysToTurn)).toBeTruthy();
        } finally {
            useBodyFiles.setState(useBodyFiles.getInitialState(), true);
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps the inspection still while the checkout dialog has focus", () => {
        const view = render(
            <Showroom
                isInspection
                bodyKey="stock"
                paint={PaintKey.Teal}
                number={27}
                play={{ kind: PreviewPlay.Effect, effectKey: "pearlBloom" }}
                preview={null}
            />,
        );
        expect(screen.queryByRole("slider")).toBeNull();
        expect(
            taken.some((handler) =>
                handler.onKey?.(new KeyboardEvent("keydown", { code: "KeyL" })),
            ),
        ).toBe(false);
        const sheet = document.createElement("dialog");
        const yes = document.createElement("button");
        sheet.open = true;
        sheet.append(yes);
        document.body.append(sheet);
        act(() => yes.focus());
        const pad = (button: GamepadButton) =>
            taken.some((input) => input.onGamepad?.(button));
        expect(pad(GamepadButton.RightTrigger)).toBe(false);
        expect(pad(GamepadButton.North)).toBe(false);
        expect(useShowroom.getState().effectCount).toBe(0);
        sheet.remove();
        act(() => {
            expect(pad(GamepadButton.RightTrigger)).toBe(true);
            expect(pad(GamepadButton.North)).toBe(true);
        });
        expect(useShowroom.getState().effectCount).toBe(1);
        expect(
            screen
                .getByRole("radio", { name: previewWords.blue })
                .getAttribute("aria-checked"),
        ).toBe("true");
        view.unmount();
        expect(useShowroom.getState().isShown).toBe(false);
        expect(useShowroom.getState().effectCount).toBe(0);
    });

    describe("the right stick's press", () => {
        const eighth = Math.PI / 4;
        const press = (button = GamepadButton.RightStickButton) => {
            let isTaken = false;
            act(() => {
                isTaken = taken.some((handler) => handler.onGamepad?.(button));
            });
            return isTaken;
        };
        const turn = () => useShowroom.getState().turnRadians;

        it("turns the car an eighth of a circle a press, the way L does, and leaves the left stick's", () => {
            mount({ kind: PreviewPlay.Boost });
            expect(press()).toBe(true);
            expect(turn()).toBeCloseTo(eighth);
            //  One press is one step: no time or frame adds to it.
            advanceTurn(1, readKeyTurn());
            expect(turn()).toBeCloseTo(eighth);
            expect(press(GamepadButton.LeftStickButton)).toBe(false);
            expect(turn()).toBeCloseTo(eighth);
            expect(press()).toBe(true);
            expect(turn()).toBeCloseTo(2 * eighth);
        });

        it("ends a boost preview, as a drag does", () => {
            mount({ kind: PreviewPlay.Boost });
            press(GamepadButton.North);
            expect(useShowroom.getState().boostUntil).toBeGreaterThan(0);
            press();
            expect(useShowroom.getState().boostUntil).toBe(0);
            expect(turn()).toBeCloseTo(eighth);
        });

        it("turns once where one page opens over another", () => {
            for (let page = 0; page < 2; page++)
                mount({ kind: PreviewPlay.Boost });
            expect(press()).toBe(true);
            expect(turn()).toBeCloseTo(eighth);
        });

        it("is left alone while an effect is inspected, with no car to turn", () => {
            render(
                <Showroom
                    isInspection
                    bodyKey="stock"
                    paint={PaintKey.Teal}
                    number={27}
                    play={{ kind: PreviewPlay.Effect, effectKey: null }}
                    preview={null}
                />,
            );
            expect(press()).toBe(false);
            expect(turn()).toBe(0);
        });

        it("waits while a point effect's replay hides the Garage's car", () => {
            mount({ kind: PreviewPlay.Effect, effectKey: null });
            press(GamepadButton.North);
            expect(press()).toBe(false);
            expect(turn()).toBe(0);
            act(() => useShowroom.setState({ effectUntil: 0 }));
            expect(press()).toBe(true);
            expect(turn()).toBeCloseTo(eighth);
        });

        it("waits behind a dialog", () => {
            mount({ kind: PreviewPlay.Boost });
            const dialog = document.createElement("dialog");
            const yes = document.createElement("button");
            dialog.open = true;
            dialog.append(yes);
            document.body.append(dialog);
            act(() => yes.focus());
            expect(press()).toBe(false);
            expect(turn()).toBe(0);
            dialog.remove();
            expect(press()).toBe(true);
            expect(turn()).toBeCloseTo(eighth);
        });

        it("waits for the car's file", () => {
            useLoading.setState({ mountedScene: "court" });
            useBodyFiles.setState({
                files: {
                    [keyBodies.stock]: {
                        file: BodyFile.Failed,
                        isFetched: false,
                        read: 1,
                    },
                },
            });
            const view = mount({ kind: PreviewPlay.Boost });
            try {
                expect(press()).toBe(false);
                expect(turn()).toBe(0);
            } finally {
                view.unmount();
                useBodyFiles.setState(useBodyFiles.getInitialState(), true);
                useLoading.setState(useLoading.getInitialState());
            }
        });
    });

    it("ends a held turn as the screen goes, so the next visit stays at rest", () => {
        const view = mount({ kind: PreviewPlay.Boost });
        const turn = () => useShowroom.getState().turnRadians;
        taken.some((handler) =>
            handler.onKey?.(new KeyboardEvent("keydown", { code: "KeyL" })),
        );
        advanceTurn(0.1, readKeyTurn());
        advanceTurn(0.1, readKeyTurn());
        expect(turn()).toBeCloseTo(0.5);
        view.unmount();
        const next = mount({ kind: PreviewPlay.Boost });
        advanceTurn(0.2, readKeyTurn());
        expect(turn()).toBe(0);
        next.unmount();
    });

    it("turns with J and L without stealing the menu arrows or modified keys", () => {
        const view = mount({ kind: PreviewPlay.Boost });
        const key = (code: string, ctrlKey = false) =>
            taken.some((handler) =>
                handler.onKey?.(
                    new KeyboardEvent("keydown", { code, ctrlKey }),
                ),
            );
        expect(key("ArrowLeft")).toBe(false);
        expect(key("KeyL", true)).toBe(false);
        expect(readKeyTurn()).toBe(0);
        expect(key("KeyJ")).toBe(true);
        expect(readKeyTurn()).toBe(-1);
        view.unmount();
        expect(readKeyTurn()).toBe(0);
    });

    it("turns at one rate while J or L is held, whatever the key repeats, and stops on its release", () => {
        vi.useFakeTimers();
        const view = mount({ kind: PreviewPlay.Boost });
        try {
            const press = (code: string, repeat = false) =>
                taken.some((handler) =>
                    handler.onKey?.(
                        new KeyboardEvent("keydown", { code, repeat }),
                    ),
                );
            const release = (code: string) =>
                window.dispatchEvent(new KeyboardEvent("keyup", { code }));
            const turn = () => useShowroom.getState().turnRadians;
            //  Draws 100 ms, as the canvas does, in ten frames.
            const draw = () => {
                for (let frame = 0; frame < 10; frame++) {
                    vi.advanceTimersByTime(10);
                    advanceTurn(0.01, readKeyTurn());
                }
            };
            press("KeyL");
            draw();
            const step = turn();
            expect(step).toBeCloseTo(0.25);
            for (let repeat = 0; repeat < 5; repeat++)
                expect(press("KeyL", true)).toBe(true);
            draw();
            expect(turn()).toBeCloseTo(2 * step);
            //  The later key wins, and the first takes over once it lifts.
            press("KeyJ");
            draw();
            expect(turn()).toBeCloseTo(step);
            release("KeyJ");
            draw();
            expect(turn()).toBeCloseTo(2 * step);
            release("KeyL");
            draw();
            expect(turn()).toBeCloseTo(2 * step);
            //  A tap shorter than a frame still shows, and ends by itself.
            press("KeyJ");
            release("KeyJ");
            draw();
            const tapped = turn();
            expect(tapped).toBeLessThan(2 * step);
            expect(tapped).toBeGreaterThan(step);
            draw();
            expect(turn()).toBe(tapped);
        } finally {
            view.unmount();
            vi.useRealTimers();
        }
    });

    it.each([
        [
            "the window loses the focus",
            () => window.dispatchEvent(new Event("blur")),
        ],
        [
            "a chat line takes the keys",
            () => {
                const line = document.createElement("input");
                document.body.append(line);
                line.focus();
            },
        ],
        [
            "a dialog opens",
            () => {
                const dialog = document.createElement("dialog");
                const button = document.createElement("button");
                dialog.open = true;
                dialog.append(button);
                document.body.append(dialog);
                button.focus();
            },
        ],
    ])("stops a held turn when %s, until the next press", (_, interrupt) => {
        mount({ kind: PreviewPlay.Boost });
        const press = () =>
            taken.some((handler) =>
                handler.onKey?.(new KeyboardEvent("keydown", { code: "KeyL" })),
            );
        press();
        expect(readKeyTurn()).toBe(1);
        interrupt();
        expect(readKeyTurn()).toBe(0);
        document.body.replaceChildren();
        expect(readKeyTurn()).toBe(0);
        mount({ kind: PreviewPlay.Boost });
        press();
        expect(readKeyTurn()).toBe(1);
    });

    describe("where one page opens over another", () => {
        const press = (code: string, repeat = false) =>
            taken.some((handler) =>
                handler.onKey?.(new KeyboardEvent("keydown", { code, repeat })),
            );
        const lift = (code: string) =>
            window.dispatchEvent(new KeyboardEvent("keyup", { code }));
        const blur = () => window.dispatchEvent(new Event("blur"));

        it.each([
            ["the older page goes, as an opening ends", 0],
            ["the newer page goes, as an opening is given up", 1],
        ])("keeps a turn until its own release when %s", (_, going) => {
            vi.useFakeTimers();
            const views = [0, 1].map(() => mount({ kind: PreviewPlay.Boost }));
            const [left] = views.splice(going, 1);
            try {
                press("KeyL");
                left.unmount();
                expect(readKeyTurn()).toBe(1);
                vi.advanceTimersByTime(200);
                lift("KeyL");
                expect(readKeyTurn()).toBe(0);
                //  A tap still plays out its shortest turn.
                press("KeyJ");
                lift("KeyJ");
                vi.advanceTimersByTime(69);
                expect(readKeyTurn()).toBe(-1);
                vi.advanceTimersByTime(1);
                expect(readKeyTurn()).toBe(0);
                press("KeyL");
                blur();
                expect(readKeyTurn()).toBe(0);
            } finally {
                for (const view of views) view.unmount();
                vi.useRealTimers();
            }
        });

        it("ends a key held from the page before, whatever it repeats", () => {
            const before = mount({ kind: PreviewPlay.Boost });
            press("KeyL");
            const next = mount({ kind: PreviewPlay.Boost });
            press("KeyL", true);
            before.unmount();
            expect(readKeyTurn()).toBe(0);
            press("KeyJ");
            expect(readKeyTurn()).toBe(-1);
            next.unmount();
        });

        it("ends the turn and stops listening once the last page goes", () => {
            const listen = vi.spyOn(window, "addEventListener");
            const unlisten = vi.spyOn(window, "removeEventListener");
            const views = [0, 1].map(() => mount({ kind: PreviewPlay.Boost }));
            press("KeyL");
            for (const view of views) view.unmount();
            expect(readKeyTurn()).toBe(0);
            for (const type of ["keyup", "blur"]) {
                const added = listen.mock.calls.filter(([to]) => to === type);
                expect(added.length).toBeGreaterThan(0);
                for (const call of added)
                    expect(unlisten.mock.calls).toContainEqual(call);
            }
            listen.mockRestore();
            unlisten.mockRestore();
        });
    });

    it("keeps boost lit through a second burst and releases it at the end", () => {
        vi.useFakeTimers();
        try {
            mount({ kind: PreviewPlay.Boost });
            const button = screen.getByRole("button", {
                name: previewWords.previewBoost,
            });
            fireEvent.click(button);
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            fireEvent.click(button);
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(button.classList.contains("is-playing")).toBe(true);
            act(() => {
                vi.advanceTimersByTime(boostPreviewMs + studioReturnMs - 1000);
            });
            expect(button.classList.contains("is-playing")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it("replays the selected effect in the previewed side on a press or Y", () => {
        mount({ kind: PreviewPlay.Effect, effectKey: "pearlBloom" });
        act(() =>
            screen.getByRole("button", { name: previewWords.blue }).click(),
        );
        act(() =>
            screen
                .getByRole("button", { name: previewWords.playEffect })
                .click(),
        );
        expect(playEffect).toHaveBeenLastCalledWith(
            expect.objectContaining({
                effectKey: "pearlBloom",
                side: Side.Blue,
                playCount: 1,
            }),
        );
        act(() => {
            expect(
                taken.some((input) => input.onGamepad?.(GamepadButton.North)),
            ).toBe(true);
        });
        expect(playEffect).toHaveBeenLastCalledWith(
            expect.objectContaining({
                effectKey: "pearlBloom",
                playCount: 2,
            }),
        );
    });

    it("tells a screen reader alone what the car previews, once the stage shows it", () => {
        vi.useFakeTimers();
        const cue = notInDeck.previewingCue("Stock car", "Night Tide");
        // A live region speaks what arrives after it, so the words wait.
        useLoading.setState({ mountedScene: "court", isChanging: true });
        openStudio(
            () => undefined,
            () => undefined,
        );
        try {
            const view = mount(
                { kind: PreviewPlay.Boost },
                { wornName: "Stock car", shownName: "Night Tide" },
            );
            act(() => void vi.advanceTimersByTime(1000));
            expect(screen.queryByText(cue)).toBeNull();
            act(() => cancelStudioOpening());
            expect(screen.queryByText(cue)).toBeNull();
            act(() => void vi.advanceTimersByTime(1000));
            expect(screen.getByText(cue)).toHaveClass("sr-only");
            view.unmount();
            mount({ kind: PreviewPlay.Boost }, null);
            act(() => void vi.advanceTimersByTime(1000));
            expect(screen.queryByText(/Previewing/)).toBeNull();
        } finally {
            vi.useRealTimers();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("marks each scheme chosen or not for a screen reader", () => {
        mount({ kind: PreviewPlay.Boost });
        const pressed = (name: string) =>
            screen.getByRole("button", { name }).getAttribute("aria-pressed");
        expect(pressed(previewWords.orange)).toBe("true");
        expect(pressed(previewWords.blue)).toBe("false");
        expect(screen.queryByRole("button", { name: "Lobby" })).toBeNull();
    });

    it("picks the side on the pad's triggers from anywhere, leaves X, and draws each trigger's glyph in its button on a pad alone", () => {
        mount({ kind: PreviewPlay.Effect, effectKey: "pearlBloom" });
        const pressed = (name: string) =>
            screen.getByRole("button", { name }).getAttribute("aria-pressed");
        const side = taken.find((input) => !input.onKey);
        if (!side) throw new Error("The showroom took no pad buttons.");
        //  A keyboard reaches the schemes by Tab: no key and no key cap,
        //  so a typed key stays the page's or the player's own binding.
        expect(side.onKey).toBeUndefined();
        expect(document.querySelector(".ss-showroom-schemes kbd")).toBeNull();
        act(() => {
            expect(side.onGamepad?.(GamepadButton.RightTrigger)).toBe(true);
        });
        expect(pressed(previewWords.blue)).toBe("true");
        //  X is the search strip's Cancel, and A the focused card's.
        act(() => {
            expect(side.onGamepad?.(GamepadButton.West)).toBe(false);
            expect(side.onGamepad?.(GamepadButton.South)).toBe(false);
        });
        expect(pressed(previewWords.blue)).toBe("true");
        act(() => {
            expect(side.onGamepad?.(GamepadButton.LeftTrigger)).toBe(true);
        });
        expect(pressed(previewWords.orange)).toBe("true");
        document.body.replaceChildren();
        input.current = "gamepad";
        mount({ kind: PreviewPlay.Effect, effectKey: "pearlBloom" });
        for (const name of [previewWords.orange, previewWords.blue])
            expect(
                screen.getByRole("button", { name }).querySelector("kbd"),
            ).not.toBeNull();
    });
});
