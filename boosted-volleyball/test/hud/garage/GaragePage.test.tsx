// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandStatus, ProductOwnership, useLoading } from "@spawnite/engine";
import { PaintKey } from "../../../src/car/carLook";
import {
    baseFixture,
    createFixtureSource,
    type FixturePresses,
    type FixtureState,
} from "../../../src/hud/carShop/fixtureSource";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import {
    garageWords,
    notInDeck,
    previewWords,
    shopWords,
} from "../../../src/hud/carShop/words";
import { GaragePage } from "../../../src/hud/garage/GaragePage";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import {
    addTurn,
    clearTurn,
    useShowroom,
} from "../../../src/hud/carPreview/showroomState";
import { CarBody, keyBodies } from "../../../src/views/car/carBodies";

//  The garage over each state: focus previews a body or a paint on the
//  showroom's car alone, Enter equips through the room or the platform,
//  and losing the last item returns the player to Paint.

//  The livery switch pinned off, as it ships; `GarageLivery.test.tsx`
//  pins it on.
vi.mock("../../../src/car/liveryChoice", () => ({ isLiveryChoiceOn: false }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useFreeCursor: () => undefined,
    usePreferredInput: () => "keyboard-and-mouse",
    //  The live source's reads, which the fixture replaces: no world here.
    useWorld: () => ({}),
    usePlayer: () => undefined,
    useQueryFirst: () => undefined,
    useTrait: () => undefined,
    useProducts: () => ({}),
    useSubscription: () => ({}),
}));
vi.mock("../../../src/hud/carPreview/Showroom", () => ({
    Showroom: (props: {
        bodyKey: string;
        setup?: { yawDegrees: number };
        paint: string;
        number: number;
        play: { kind: string; effectKey?: string | null };
        preview: { wornName: string; shownName: string } | null;
    }) => (
        <div
            data-testid="showroom"
            data-previewing={
                props.preview
                    ? `${props.preview.wornName}|${props.preview.shownName}`
                    : ""
            }
            data-body={props.bodyKey}
            data-yaw={props.setup?.yawDegrees}
            data-paint={props.paint}
            data-number={props.number}
            data-play={props.play.kind}
            data-effect={props.play.effectKey ?? ""}
        >
            <button type="button">Orange</button>
        </div>
    ),
}));

afterEach(() => {
    document.body.replaceChildren();
});

function mount(
    state: Partial<FixtureState> = {},
    presses: FixturePresses = {},
) {
    const onBack = vi.fn();
    const source = createFixtureSource({ ...baseFixture, ...state }, presses);
    const view = render(
        <CarShopSourceContext value={source}>
            <GaragePage onBack={onBack} />
        </CarShopSourceContext>,
    );
    const rerender = (next: Partial<FixtureState>) =>
        view.rerender(
            <CarShopSourceContext
                value={createFixtureSource(
                    { ...baseFixture, ...state, ...next },
                    presses,
                )}
            >
                <GaragePage onBack={onBack} />
            </CarShopSourceContext>,
        );
    return { onBack, rerender };
}

function button(name: string) {
    return screen.getByRole("button", { name });
}

function showroom() {
    return screen.getByTestId("showroom").dataset;
}

/** The focus the Garage's style takes for "Enter equips": the selector
 *  list inside the `:has()` that shows Equip's Enter cap at rest. */
function equipCapFocus() {
    const styles = readFileSync(
        join(__dirname, "../../../src/hud/garage/garage.css"),
        "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    const list =
        /\.ss-garage:has\(([^{}]*)\)\s*\.ss-detail-button:enabled\s*\.ss-k-confirm\s*>\s*kbd\.ss-k-cap\s*\{/.exec(
            styles,
        )?.[1];
    expect(list).toBeDefined();
    return list ?? "";
}

describe("GaragePage", () => {
    it("shows the stock door on both mark tabs and returns to the body’s own shot", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        const door = showroom().yaw;
        expect(Number(door)).toBeLessThan(47);
        act(() => button(notInDeck.numberTab).click());
        expect(showroom().yaw).toBe(door);
        act(() => button(garageWords.body).click());
        expect(showroom().yaw).toBeUndefined();
        act(() => button("Predator").click());
        expect(showroom().yaw).toBeUndefined();
    });

    it("faces the door to the player as each mark tab opens, and keeps a turn made there", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        const turned = () => useShowroom.getState().turnRadians;
        for (const tab of [
            notInDeck.numberTab,
            garageWords.paint,
            garageWords.body,
        ]) {
            act(() => addTurn(0.8));
            act(() => button(tab).click());
            expect(turned()).toBeCloseTo(tab === garageWords.body ? 0.8 : 0);
        }
        act(() => button(notInDeck.numberTab).click());
        act(() => addTurn(0.3));
        act(() => button(notInDeck.numberTab).click());
        expect(turned()).toBeCloseTo(0.3);
        clearTurn();
    });

    it("opens on Paint and only lists owned bodies, even when other skins are on sale", () => {
        const { rerender } = mount();
        expect(button(garageWords.paint).getAttribute("aria-pressed")).toBe(
            "true",
        );
        expect(
            screen.queryByRole("button", { name: garageWords.body }),
        ).toBeNull();
        rerender({
            owned: { predator: ProductOwnership.Bought },
            notForSale: ["predator"],
        });
        act(() => button(garageWords.body).click());
        expect(button("Predator")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Night Tide" })).toBeNull();
        rerender({ owned: {} });
        expect(
            screen.queryByRole("button", { name: garageWords.body }),
        ).toBeNull();
        expect(button(garageWords.paint).getAttribute("aria-pressed")).toBe(
            "true",
        );
    });

    it.each(["nightTide", "predator"] as const)(
        "colors the number on %s and turns its door to the player",
        async (body) => {
            let settle!: (status: CommandStatus) => void;
            const save = () =>
                new Promise<CommandStatus>((resolve) => {
                    settle = resolve;
                });
            const setPaint = vi.fn(save);
            const setNumber = vi.fn(save);
            const { rerender } = mount(
                {
                    owned: { [body]: ProductOwnership.Bought },
                    equipped: { body },
                    paint: PaintKey.Cream,
                    number: 27,
                },
                { setPaint, setNumber },
            );
            expect(
                document.querySelector(".ss-garage-cards .ss-garage-note"),
            ).toBeNull();
            act(() => button("Teal").focus());
            fireEvent.click(button("Equip Teal"));
            expect(button(notInDeck.equipping)).toBeDisabled();
            await act(async () => settle(CommandStatus.Accepted));
            expect(setPaint).toHaveBeenCalledWith(PaintKey.Teal);
            fireEvent.click(button(notInDeck.numberTab));
            expect(screen.getByText(/0 to 99/)).toBeTruthy();
            const slider = screen.getByRole("slider", {
                name: notInDeck.doorNumber,
            });
            fireEvent.keyDown(slider, { key: "5" });
            expect(showroom().number).toBe("5");
            fireEvent.keyDown(slider, { code: "Enter", key: "Enter" });
            await act(async () => settle(CommandStatus.Accepted));
            expect(setNumber).toHaveBeenCalledWith(5);
            rerender({ equipped: {}, paint: PaintKey.Teal, number: 5 });
            expect(showroom().number).toBe("5");
            fireEvent.click(button(garageWords.paint));
            expect(
                document.querySelector(".ss-garage-cards .ss-garage-note"),
            ).toBeNull();
            expect(showroom().paint).toBe(PaintKey.Teal);
        },
    );

    it("shows Point effect only for an owned effect and lets the player return to stock", () => {
        const equip = vi.fn(() => Promise.resolve(null));
        const unequip = vi.fn(() => Promise.resolve());
        const { rerender } = mount({}, { equip, unequip });
        expect(
            screen.queryByRole("button", { name: garageWords.pointEffect }),
        ).toBeNull();
        const owned = { pearlBloom: ProductOwnership.Bought };
        rerender({ owned });
        act(() => button(garageWords.pointEffect).click());
        act(() => button("Pearl Bloom").focus());
        act(() => button("Pearl Bloom").click());
        expect(equip).toHaveBeenCalledWith("pearlBloom");
        rerender({ owned, equipped: { pointEffect: "pearlBloom" } });
        act(() => button(garageWords.sandFan).focus());
        act(() => button(garageWords.sandFan).click());
        expect(unequip).toHaveBeenCalledWith("pointEffect");
        rerender({ owned: {} });
        expect(
            screen.queryByRole("button", { name: garageWords.pointEffect }),
        ).toBeNull();
        expect(button(garageWords.paint).getAttribute("aria-pressed")).toBe(
            "true",
        );
    });

    it("opens Body on the worn stock car and previews a focused skin", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        act(() => button(garageWords.body).click());
        expect(document.activeElement).toBe(button(garageWords.stockCar));
        expect(showroom().body).toBe("stock");
        expect(showroom().previewing).toBe("");
        act(() => button("Predator").focus());
        expect(showroom().body).toBe("predator");
        // The list already marks both the equipped and previewed car.
        expect(showroom().previewing).toBe("");
        expect(button("Predator").textContent).toBe("Predator");
        expect(button("Equip Predator")).toBeEnabled();
        expect(button(garageWords.stockCar)).toHaveAttribute(
            "aria-pressed",
            "true",
        );
    });

    it("marks each tab chosen or not for a screen reader", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        act(() => button(garageWords.body).click());
        expect(button(garageWords.body).getAttribute("aria-pressed")).toBe(
            "true",
        );
        expect(button(garageWords.paint).getAttribute("aria-pressed")).toBe(
            "false",
        );
    });

    it("names the row's action in the hints only while the list holds the focus", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        act(() => button(garageWords.body).click());
        const hints = () =>
            document.querySelector(".ss-shop-hints")?.textContent ?? "";
        act(() => button("Predator").focus());
        expect(hints()).toContain(shopWords.equip);
        act(() => button(garageWords.paint).focus());
        expect(hints()).not.toContain(shopWords.equip);
        //  The tab is a control the focus stands on, so A selects it.
        expect(hints()).toContain(notInDeck.select);
    });

    it("goes back on a click of Back while a paint saves, with nothing more equipped", () => {
        const setPaint = vi.fn(
            () => new Promise<CommandStatus>(() => undefined),
        );
        const { onBack } = mount({ paint: PaintKey.Cream }, { setPaint });
        act(() => button("Teal").focus());
        fireEvent.click(button("Equip Teal"));
        expect(button(notInDeck.equipping)).toBeDisabled();
        const back = button(previewWords.back);
        expect(back).toBeEnabled();
        fireEvent.pointerOver(back);
        expect(back).toHaveFocus();
        expect(button("Teal")).toHaveClass("is-preview");
        fireEvent.click(back);
        expect(onBack).toHaveBeenCalledOnce();
        expect(setPaint).toHaveBeenCalledOnce();
    });

    it("marks the saved tile and names the draft on the action without a second caption", () => {
        const { rerender } = mount({ paint: PaintKey.Cream });
        expect(
            screen.getByText(shopWords.equipped).closest("output"),
        ).toBeTruthy();
        expect(button("Cream").textContent).toContain("✓");
        expect(button("Cream")).toHaveAttribute("aria-pressed", "true");
        const teal = button("Teal");
        expect(teal).toHaveAttribute("aria-pressed", "false");
        act(() => teal.focus());
        expect(teal).toHaveClass("is-preview");
        act(() => button("Equip Teal").focus());
        expect(teal).toHaveClass("is-preview");
        expect(document.querySelector(".ss-shop-hints")).not.toHaveTextContent(
            "Equip Teal",
        );
        expect(screen.queryByText(/Previewing Teal/)).toBeNull();
        rerender({ paint: PaintKey.Teal });
        expect(
            screen.getByText(shopWords.equipped).closest("output"),
        ).toBeTruthy();
        expect(teal).not.toHaveClass("is-preview");
        expect(teal.textContent).toContain("✓");
        expect(teal).toHaveAttribute("aria-pressed", "true");
        expect(button("Cream")).toHaveAttribute("aria-pressed", "false");
    });

    it("chooses a paint when the browser clicks without focusing the button", () => {
        const setPaint = vi.fn(() => Promise.resolve(CommandStatus.Accepted));
        mount({ paint: PaintKey.Cream }, { setPaint });
        const teal = button("Teal");
        fireEvent.pointerDown(teal);
        fireEvent.click(teal);
        expect(showroom().paint).toBe(PaintKey.Teal);
        expect(setPaint).not.toHaveBeenCalled();
        expect(teal).toHaveFocus();
    });

    it("previews a row on a click before it acts", () => {
        const equip = vi.fn();
        mount({ owned: { predator: ProductOwnership.Bought } }, { equip });
        act(() => button(garageWords.body).click());
        fireEvent.pointerDown(button("Predator"));
        act(() => button("Predator").focus());
        act(() => void fireEvent.click(button("Predator")));
        expect(showroom().body).toBe("predator");
        expect(equip).not.toHaveBeenCalled();
    });

    it("equips an owned skin, and the stock car clears the slot", () => {
        const equip = vi.fn(() => Promise.resolve(null));
        const unequip = vi.fn(() => Promise.resolve());
        mount(
            {
                owned: { predator: ProductOwnership.Bought },
                equipped: { body: "nightTide" },
                subscription: {
                    isReady: true,
                    isAvailable: false,
                    isBenefitAllowed: true,
                },
            },
            { equip, unequip },
        );
        act(() => button(garageWords.body).click());
        act(() => button("Predator").focus());
        act(() => void fireEvent.click(button("Predator")));
        expect(equip).toHaveBeenCalledWith("predator");
        act(() => button(garageWords.stockCar).focus());
        expect(button("Equip Stock car")).toBeEnabled();
        act(() => void fireEvent.click(button(garageWords.stockCar)));
        expect(unequip).toHaveBeenCalledWith("body");
        expect(button(notInDeck.equipping)).toBeDisabled();
    });

    it("blocks equipping an owned body once the match is found", () => {
        const equip = vi.fn();
        mount(
            {
                owned: { predator: ProductOwnership.Bought },
                isSearchHeld: true,
                isMatchFound: true,
            },
            { equip },
        );
        act(() => button(garageWords.body).click());
        act(() => button("Predator").focus());
        act(() => void fireEvent.click(button("Predator")));
        expect(equip).not.toHaveBeenCalled();
    });

    it("equips during search and keeps the saved check when departure beats a paint change", async () => {
        let settle!: (status: CommandStatus) => void;
        const setPaint = vi.fn(
            () =>
                new Promise<CommandStatus>((resolve) => {
                    settle = resolve;
                }),
        );
        const { rerender } = mount(
            { paint: PaintKey.Cream, isSearchHeld: true },
            { setPaint },
        );
        act(() => button("Teal").focus());
        fireEvent.click(button("Equip Teal"));
        expect(setPaint).toHaveBeenCalledWith(PaintKey.Teal);
        rerender({ isMatchFound: true });
        await act(async () => settle(CommandStatus.Refused));
        expect(button("Cream").textContent).toContain("✓");
        expect(button("Teal").textContent).not.toContain("✓");
        expect((button("Equip Teal") as HTMLButtonElement).disabled).toBe(true);
    });

    it("previews a focused paint and saves it on Enter, saying when the room refused", async () => {
        const setPaint = vi.fn(() => Promise.resolve(CommandStatus.Refused));
        mount({}, { setPaint });
        act(() => button(garageWords.paint).focus());
        act(() => void fireEvent.click(button(garageWords.paint)));
        act(() => button("Teal").focus());
        expect(showroom().paint).toBe(PaintKey.Teal);
        //  The paints start right under the tabs, with no note between.
        const cards = button("Teal").closest(".ss-garage-cards");
        expect(cards?.previousElementSibling).toHaveClass("ss-garage-tabs");
        expect(cards?.firstElementChild).toBe(button("Cream"));
        expect(screen.queryByText(/stripe|door number/i)).toBeNull();
        expect(button("Equip Teal")).toBeEnabled();
        await act(async () => fireEvent.click(button("Teal")));
        expect(setPaint).toHaveBeenCalledWith(PaintKey.Teal);
        expect(screen.getByText(notInDeck.paintNotSaved)).toBeTruthy();
    });

    it("leaves the focus where the player moved it while the paint saved", async () => {
        let settle: (status: CommandStatus) => void = () => undefined;
        const setPaint = vi.fn(
            () =>
                new Promise<CommandStatus>((resolve) => {
                    settle = resolve;
                }),
        );
        mount({}, { setPaint });
        act(() => button(garageWords.paint).focus());
        act(() => void fireEvent.click(button(garageWords.paint)));
        act(() => button("Teal").focus());
        act(() => void fireEvent.click(button("Teal")));
        expect(setPaint).toHaveBeenCalledWith(PaintKey.Teal);
        const orange = within(screen.getByTestId("showroom")).getByRole(
            "button",
            { name: "Orange" },
        );
        act(() => orange.focus());
        await act(async () => settle(CommandStatus.Accepted));
        expect(document.activeElement).toBe(orange);
    });

    it("brings the focus back to the row once the paint saves", async () => {
        let settle: (status: CommandStatus) => void = () => undefined;
        const setPaint = vi.fn(
            () =>
                new Promise<CommandStatus>((resolve) => {
                    settle = resolve;
                }),
        );
        mount({}, { setPaint });
        act(() => button(garageWords.paint).focus());
        act(() => void fireEvent.click(button(garageWords.paint)));
        act(() => button("Teal").focus());
        act(() => void fireEvent.click(button("Teal")));
        act(() => (document.activeElement as HTMLElement).blur());
        await act(async () => settle(CommandStatus.Accepted));
        expect(document.activeElement).toBe(button("Teal"));
    });

    it("shows stock after Plus lapses and the platform's choice once it renews", () => {
        const plus = {
            isReady: true,
            isAvailable: false,
            isBenefitAllowed: true,
        };
        const { rerender } = mount({
            owned: { nightTide: ProductOwnership.Subscription },
            equipped: { body: "nightTide" },
            subscription: plus,
        });
        act(() => button(garageWords.body).click());
        expect(showroom().body).toBe("nightTide");
        act(() => button(garageWords.stockCar).focus());
        rerender({
            owned: {},
            equipped: {},
            subscription: {
                ...plus,
                isAvailable: true,
                isBenefitAllowed: false,
            },
            losses: [
                {
                    slot: "body",
                    key: "nightTide",
                    heldBy: ProductOwnership.Subscription,
                    isTold: false,
                    revision: 1,
                },
            ],
        });
        expect(showroom().body).toBe("stock");
        expect(
            screen.queryByRole("button", { name: garageWords.body }),
        ).toBeNull();
        expect(
            screen
                .getByText(notInDeck.plusLoss("Night Tide"))
                .closest(".ss-carshop-column"),
        ).not.toBeNull();
        rerender({
            owned: { nightTide: ProductOwnership.Subscription },
            equipped: { body: "nightTide" },
            subscription: plus,
        });
        act(() => button(garageWords.body).click());
        const member = button("Night Tide, Included with Spawnite Plus");
        expect(member.textContent?.match(/Plus/g)).toHaveLength(1);
        expect(member).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByText(shopWords.equipped)).toBeTruthy();
    });

    it("says why the stage is empty, offers the file again and equips no car that cannot draw", async () => {
        useLoading.setState({ mountedScene: "court" });
        const setFile = (file: BodyFile) =>
            act(() =>
                useBodyFiles.setState({
                    files: {
                        [CarBody.ApexGt]: { file, isFetched: false, read: 1 },
                        [keyBodies.stock]: {
                            file: BodyFile.Ready,
                            isFetched: true,
                            read: 0,
                        },
                    },
                }),
            );
        setFile(BodyFile.Loading);
        const equip = vi.fn(() => Promise.resolve(null));
        mount({ owned: { predator: ProductOwnership.Bought } }, { equip });
        try {
            act(() => button(garageWords.body).click());
            expect(
                screen.queryByText(notInDeck.previewLoading("Predator")),
            ).toBeNull();
            act(() => button("Predator").click());
            expect(
                await screen.findByText(notInDeck.previewLoading("Predator")),
            ).toBeTruthy();
            setFile(BodyFile.Failed);
            expect(
                screen.getByText(notInDeck.previewFailed("Predator")),
            ).toBeTruthy();
            expect(button(notInDeck.retry)).toBeEnabled();
            expect(button("Predator")).toHaveFocus();
            expect(button(garageWords.equip("Predator"))).toBeDisabled();
            act(() => button("Predator").click());
            expect(equip).not.toHaveBeenCalled();
            act(() => button(notInDeck.retry).focus());
            act(() => button(notInDeck.retry).click());
            expect(button("Predator")).toHaveFocus();
            setFile(BodyFile.Loading);
            expect(
                screen.getByText(notInDeck.previewLoading("Predator")),
            ).toBeTruthy();
            // The file is here a render before its car is on the stage.
            act(() => {
                useShowroom.setState({ hasCar: false });
                setFile(BodyFile.Ready);
            });
            expect(
                screen.getByText(notInDeck.previewLoading("Predator")),
            ).toBeTruthy();
            act(() => useShowroom.setState({ hasCar: true }));
            expect(
                screen.queryByText(notInDeck.previewLoading("Predator")),
            ).toBeNull();
            expect(button(garageWords.equip("Predator"))).toBeEnabled();
            setFile(BodyFile.Failed);
            act(() => button(garageWords.stockCar).click());
            expect(
                screen.queryByRole("button", { name: notInDeck.retry }),
            ).toBeNull();
        } finally {
            act(() => {
                useLoading.setState(useLoading.getInitialState());
                useBodyFiles.setState(useBodyFiles.getInitialState(), true);
            });
        }
    });

    it("shows Equip's Enter cap only on a focus where Enter equips", () => {
        const capFocus = equipCapFocus();
        const isCapShown = () =>
            (document.activeElement as HTMLElement).matches(capFocus);
        mount({ number: 27 });
        act(() => button("Teal").focus());
        expect(isCapShown()).toBe(true);
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        act(() => slider.focus());
        expect(isCapShown()).toBe(true);
        //  Enter on a step steps the number, so Equip shows no cap there.
        act(() => button(notInDeck.numberDown).focus());
        expect(isCapShown()).toBe(false);
        act(() => button(notInDeck.numberUp).focus());
        expect(isCapShown()).toBe(false);
    });

    it("picks a door number on its tab and saves it on Equip", async () => {
        const setNumber = vi.fn(() => Promise.resolve(CommandStatus.Accepted));
        mount({ number: 27 }, { setNumber });
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        expect(screen.queryByText("27 equipped.")).toBeNull();
        expect(
            screen.getByText(shopWords.equipped).closest("output"),
        ).toBeTruthy();
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        expect(document.activeElement).toBe(slider);
        fireEvent.keyDown(slider, { key: "4" });
        fireEvent.keyDown(slider, { key: "2" });
        expect(
            screen.getByText("27 equipped.").closest(".ss-number-panel"),
        ).toBeTruthy();
        expect(screen.getByText("42")).toBeTruthy();
        act(() => button("Equip 42").focus());
        await act(async () => fireEvent.click(button("Equip 42")));
        expect(setNumber).toHaveBeenCalledWith(42);
        expect(document.activeElement).toBe(slider);
    });

    it("takes a fresh pair of digits after a single step", () => {
        mount({ number: 27 });
        act(() => button(notInDeck.numberTab).click());
        const more = button(notInDeck.numberUp);
        act(() => more.focus());
        fireEvent.click(more);
        expect(showroom().number).toBe("28");
        fireEvent.keyDown(more, { key: "0" });
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        expect(slider).toHaveFocus();
        fireEvent.keyDown(slider, { key: "7" });
        expect(showroom().number).toBe("7");
        expect(screen.getByText("7")).not.toHaveClass("is-preview");
        expect(screen.getByText("27 equipped.")).toBeTruthy();
        expect(button("Equip 7")).toBeEnabled();
    });

    it("takes Enter directly on the number slider", async () => {
        const setNumber = vi.fn(() => Promise.resolve(CommandStatus.Accepted));
        mount({ number: 27 }, { setNumber });
        fireEvent.click(button(notInDeck.numberTab));
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        fireEvent.keyDown(slider, { key: "9" });
        await act(async () =>
            fireEvent.keyDown(slider, { code: "Enter", key: "Enter" }),
        );
        expect(setNumber).toHaveBeenCalledWith(9);
    });

    it("previews the number the player moves to on the car, and the saved one elsewhere", () => {
        mount({ number: 27 });
        const shown = () =>
            screen.getByTestId("showroom").getAttribute("data-number");
        expect(shown()).toBe("27");
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        act(() => void fireEvent.change(slider, { target: { value: "7" } }));
        expect(shown()).toBe("7");
        act(() => void fireEvent.click(button(garageWords.paint)));
        expect(shown()).toBe("27");
    });

    it("steps the number by exactly one with its buttons, and holds at each end with the focus", () => {
        mount({ number: 98 });
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        const figure = () =>
            document.querySelector(".ss-number-figure")?.textContent;
        const up = () => button(notInDeck.numberUp) as HTMLButtonElement;
        const down = () => button(notInDeck.numberDown) as HTMLButtonElement;
        act(() => up().focus());
        act(() => void fireEvent.click(up()));
        expect(figure()).toBe("99");
        //  A closed button would drop the pad's focus, so the end holds.
        act(() => void fireEvent.click(up()));
        expect(figure()).toBe("99");
        expect(up().disabled).toBe(false);
        expect(document.activeElement).toBe(up());
        act(() => void fireEvent.click(down()));
        act(() => void fireEvent.click(down()));
        expect(figure()).toBe("97");
        const slider = screen.getByRole("slider", {
            name: notInDeck.doorNumber,
        });
        act(() => void fireEvent.change(slider, { target: { value: "0" } }));
        act(() => void fireEvent.click(down()));
        expect(figure()).toBe("0");
        expect(down().disabled).toBe(false);
        act(() => void fireEvent.click(up()));
        expect(figure()).toBe("1");
    });

    it("keeps the room's refusal when a step at its end holds", async () => {
        const setNumber = vi.fn(() => Promise.resolve(CommandStatus.Refused));
        mount({ number: 98 }, { setNumber });
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        act(() => void fireEvent.click(button(notInDeck.numberUp)));
        await act(async () => fireEvent.click(button("Equip 99")));
        expect(screen.getByText(notInDeck.numberNotSaved)).toBeTruthy();
        act(() => void fireEvent.click(button(notInDeck.numberUp)));
        expect(screen.getByText(notInDeck.numberNotSaved)).toBeTruthy();
    });

    it("keeps a number chosen while an earlier one saved", async () => {
        let settle: (status: CommandStatus) => void = () => undefined;
        const setNumber = vi.fn(
            () =>
                new Promise<CommandStatus>((resolve) => {
                    settle = resolve;
                }),
        );
        mount({ number: 27 }, { setNumber });
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        const slider = () =>
            screen.getByRole("slider", { name: notInDeck.doorNumber });
        act(() => void fireEvent.change(slider(), { target: { value: "42" } }));
        act(() => void fireEvent.click(button("Equip 42")));
        expect(setNumber).toHaveBeenCalledWith(42);
        act(() => void fireEvent.change(slider(), { target: { value: "43" } }));
        await act(async () => settle(CommandStatus.Accepted));
        expect(document.querySelector(".ss-number-figure")?.textContent).toBe(
            "43",
        );
    });

    it("claims no refusal when the room's answer was lost", async () => {
        const setNumber = vi.fn(() => Promise.resolve(CommandStatus.Unknown));
        const { rerender } = mount({ number: 27 }, { setNumber });
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        act(
            () =>
                void fireEvent.change(
                    screen.getByRole("slider", { name: notInDeck.doorNumber }),
                    { target: { value: "42" } },
                ),
        );
        await act(async () => fireEvent.click(button("Equip 42")));
        expect(screen.queryByText(notInDeck.numberNotSaved)).toBeNull();
        //  Neither taken nor refused: 42 stays the choice, open to retry,
        //  until the replicated look says it landed.
        const figure = () =>
            document.querySelector(".ss-number-figure")?.textContent;
        expect(figure()).toBe("42");
        expect((button("Equip 42") as HTMLButtonElement).disabled).toBe(false);
        rerender({ number: 42 });
        expect(figure()).toBe("42");
        expect(
            screen.getByText(shopWords.equipped).closest("output"),
        ).toBeTruthy();
    });

    it("blocks the number's Equip once the match is found", () => {
        const setNumber = vi.fn(() => Promise.resolve(CommandStatus.Accepted));
        mount(
            { number: 27, isSearchHeld: true, isMatchFound: true },
            { setNumber },
        );
        act(() => void fireEvent.click(button(notInDeck.numberTab)));
        act(
            () =>
                void fireEvent.change(
                    screen.getByRole("slider", { name: notInDeck.doorNumber }),
                    { target: { value: "8" } },
                ),
        );
        act(() => void fireEvent.click(button("Equip 8")));
        expect(setNumber).not.toHaveBeenCalled();
    });

    it("offers no livery while the switch is off", () => {
        mount();
        expect(
            screen.queryByRole("button", { name: notInDeck.liveryTab }),
        ).toBeNull();
    });

    it("goes back on the engine's cancel", () => {
        const { onBack } = mount();
        act(() => {
            fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
        });
        expect(onBack).toHaveBeenCalledOnce();
    });
});
