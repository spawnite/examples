// @vitest-environment jsdom
import { useLoading } from "@spawnite/engine";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import {
    cancelStudioChange,
    changeStudio,
    isStudioOpening,
} from "../../../src/hud/carPreview/studioOpening";
import { PosterState, usePosters } from "../../../src/hud/shop/posters";
import { CarBody } from "../../../src/views/car/carBodies";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    ProductCatalogState,
    ProductOwnership,
    PurchaseOutcome,
    PurchaseReason,
    SubscribeOutcome,
    SubscribeReason,
    SignInOutcome,
    SignInRefusal,
    type SignInResult,
    type BuyResult,
    type ProductKey,
    type ProductLoss,
    type SubscribeResult,
} from "@spawnite/engine";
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
    shopWords,
} from "../../../src/hud/carShop/words";
import { ShopPage } from "../../../src/hud/shop/ShopPage";

//  The shop over each state of the platform's answers: the shelf, the
//  focused offer's detail and its one action, a purchase that never equips
//  by itself, the search's pause, and the focus that comes back to the
//  card. The showroom draws in the canvas, so a stand-in records what it
//  was asked to show.

// Buyer checks use the game's reduced-motion setting. The transition
// check below opts into animation and controls its clock.
let isGameStill = true;
vi.mock("@spawnite/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/ui")>()),
    useLiveReducedMotion: () => isGameStill,
}));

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
        autoReplay: boolean;
        bodyKey: string;
        paint: string;
        play: { kind: string; effectKey?: string | null };
        preview: { wornName: string; shownName: string } | null;
    }) => (
        <div
            data-testid="showroom"
            data-auto={props.autoReplay}
            data-previewing={
                props.preview
                    ? `${props.preview.wornName}|${props.preview.shownName}`
                    : ""
            }
            data-body={props.bodyKey}
            data-paint={props.paint}
            data-play={props.play.kind}
            data-effect={props.play.effectKey ?? ""}
        >
            <button type="button">Orange</button>
        </div>
    ),
}));

//  Both skins' files are here, unless a test says otherwise.
beforeEach(() => {
    const ready = { file: BodyFile.Ready, isFetched: true, read: 0 };
    useBodyFiles.setState({
        files: { [CarBody.ApexGt]: ready, [CarBody.NightTide]: ready },
    });
});
afterEach(() => {
    isGameStill = true;
    document.body.replaceChildren();
    useBodyFiles.setState(useBodyFiles.getInitialState(), true);
});

/** Mounts the shop over `state`, answering `presses`. */
function mount(
    state: Partial<FixtureState> = {},
    presses: FixturePresses = {},
    props: Partial<Parameters<typeof ShopPage>[0]> = {},
) {
    const onBack = vi.fn();
    const source = createFixtureSource({ ...baseFixture, ...state }, presses);
    const view = render(
        <CarShopSourceContext value={source}>
            <ShopPage onBack={onBack} {...props} />
        </CarShopSourceContext>,
    );
    return { onBack, view, source };
}

/** The shelf's card for `name`. */
function card(name: string) {
    return screen.getByRole("button", { name: new RegExp("^" + name + ",") });
}

/** The detail's action button. */
function action(label: string | RegExp) {
    return screen.getByRole("button", { name: label });
}

/** A promise the test settles. */
function deferred<Value>() {
    let settle: (value: Value) => void = () => undefined;
    const promise = new Promise<Value>((resolve) => {
        settle = resolve;
    });
    return { promise, settle };
}

describe("ShopPage", () => {
    it("hands the inspection focus only after both the reveal and the last dialog", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const buy = vi.fn();
        const { view } = mount({}, { buy });
        const dialog = document.createElement("dialog");
        const resume = document.createElement("button");
        dialog.append(resume);
        const open = () => {
            fireEvent.click(card("Predator"));
            dialog.open = true;
            document.body.append(dialog);
            act(() => resume.focus());
        };
        try {
            open();
            await act(async () => Promise.resolve());
            expect(resume).toHaveFocus();
            const newer = document.createElement("dialog");
            newer.open = true;
            document.body.append(newer);
            await act(async () => {
                dialog.remove();
            });
            expect(document.body).toHaveFocus();
            await act(async () => newer.remove());
            expect(action(/^Buy/)).toHaveFocus();

            fireEvent.click(action("Back"));
            open();
            dialog.remove();
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            await act(async () => Promise.resolve());
            expect(action(/^Buy/)).toHaveFocus();
            fireEvent.click(action("Back"));
            open();
            await act(async () => Promise.resolve());
            const chosen = action("Orange");
            await act(async () => {
                dialog.remove();
                chosen.focus();
            });
            expect(chosen).toHaveFocus();
            expect(buy).not.toHaveBeenCalled();
        } finally {
            view.unmount();
            dialog.remove();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps the board with the pressed poster until the item is drawn", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const { view } = mount();
        try {
            const pressed = card("Predator");
            fireEvent.click(pressed);
            expect(pressed).toBeVisible();
            expect(pressed).toHaveClass("is-chosen");
            //  Neither a press nor the focus picks another meanwhile.
            fireEvent.click(card("Pearl Bloom"));
            act(() => card("Pearl Bloom").focus());
            expect(pressed).toHaveClass("is-chosen");
            await act(async () => Promise.resolve());
            expect(pressed).not.toBeInTheDocument();
            expect(action(/Buy.*300/)).toHaveFocus();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps a pending inspection inert and retires its focus when Back wins", async () => {
        const buy = vi.fn();
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const { view } = mount({}, { buy });
        try {
            fireEvent.click(card("Predator"));
            const button = screen.getByText(/^Buy/);
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            expect(button).not.toHaveFocus();
            fireEvent.click(button);
            expect(buy).not.toHaveBeenCalled();
            act(() => action("Back").focus());
            fireEvent.click(action("Back"));
            await act(async () => Promise.resolve());
            expect(card("Predator")).toHaveFocus();
            expect(isStudioOpening()).toBe(false);
            fireEvent.click(card("Night Tide"));
            expect(isStudioOpening()).toBe(true);
            view.unmount();
            expect(isStudioOpening()).toBe(false);
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("holds back the offer with a late car, leaves Back open and never sells it unseen", async () => {
        const buy = vi.fn();
        useLoading.setState({ mountedScene: "court" });
        const setFile = (file: BodyFile) =>
            act(() =>
                useBodyFiles.setState({
                    files: {
                        [CarBody.ApexGt]: { file, isFetched: false, read: 1 },
                    },
                }),
            );
        setFile(BodyFile.Loading);
        const { view } = mount({}, { buy }, { initialKey: "predator" });
        try {
            expect(
                await screen.findByText(notInDeck.previewLoading("Predator")),
            ).toBeTruthy();
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            fireEvent.click(screen.getByText(/^Buy/));
            expect(buy).not.toHaveBeenCalled();
            expect(
                screen.queryByRole("button", { name: notInDeck.retry }),
            ).toBeNull();

            setFile(BodyFile.Failed);
            expect(
                screen.getByText(notInDeck.previewFailed("Predator")),
            ).toBeTruthy();
            expect(action(notInDeck.retry)).toHaveFocus();
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            expect(action("Back")).toBeEnabled();

            //  The file is here, but the canvas still builds the car.
            act(() => useShowroom.setState({ hasCar: false }));
            setFile(BodyFile.Ready);
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            //  The page now asks for the car, and the canvas still holds the
            //  empty stage until all of it can draw.
            act(() => {
                useShowroom.setState({ hasCar: true });
                changeStudio(() => undefined);
            });
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
            expect(
                await screen.findByText(notInDeck.previewLoading("Predator")),
            ).toBeTruthy();
            await act(async () => cancelStudioChange());
            expect(action(/^Buy/)).toBeEnabled();
            expect(
                screen.queryByText(notInDeck.previewLoading("Predator")),
            ).toBeNull();
        } finally {
            view.unmount();
            useShowroom.setState(useShowroom.getInitialState());
            useLoading.setState(useLoading.getInitialState());
        }
    });

    describe("with a pressed skin's file on its way", () => {
        const setFile = (file: BodyFile) =>
            act(() =>
                useBodyFiles.setState(({ files }) => ({
                    files: {
                        ...files,
                        [CarBody.ApexGt]: { file, isFetched: false, read: 1 },
                    },
                })),
            );
        const fetched = vi.fn(() => new Promise<Response>(() => undefined));
        beforeEach(() => {
            vi.stubGlobal("fetch", fetched.mockClear());
            useLoading.setState({ mountedScene: "court" });
            setFile(BodyFile.Loading);
        });
        afterEach(() => {
            vi.unstubAllGlobals();
            useLoading.setState(useLoading.getInitialState());
        });

        it("keeps the board open and opens the skin once its car is here", async () => {
            const { view } = mount();
            fireEvent.click(card("Predator"));
            expect(isStudioOpening()).toBe(false);
            expect(card("Night Tide")).toBeVisible();
            expect(
                await screen.findByText(notInDeck.previewLoading("Predator")),
            ).toBeVisible();
            setFile(BodyFile.Ready);
            expect(isStudioOpening()).toBe(true);
            view.unmount();
        });

        it("drops the wait when the player picks another poster or goes Back", async () => {
            const { view, onBack } = mount();
            fireEvent.click(card("Predator"));
            act(() => card("Pearl Bloom").focus());
            setFile(BodyFile.Ready);
            expect(isStudioOpening()).toBe(false);

            setFile(BodyFile.Loading);
            fireEvent.click(card("Predator"));
            await screen.findByText(notInDeck.previewLoading("Predator"));
            fireEvent.click(action("Back"));
            expect(
                screen.queryByText(notInDeck.previewLoading("Predator")),
            ).toBeNull();
            expect(onBack).not.toHaveBeenCalled();
            setFile(BodyFile.Ready);
            expect(isStudioOpening()).toBe(false);
            view.unmount();
        });

        it("says a file failed on the board, and asks again on Retry or another press", async () => {
            const { view } = mount();
            fireEvent.click(card("Predator"));
            expect(fetched).not.toHaveBeenCalled();
            setFile(BodyFile.Failed);
            expect(
                await screen.findByText(notInDeck.previewFailed("Predator")),
            ).toBeVisible();
            expect(card("Predator")).toBeVisible();
            fireEvent.click(action(notInDeck.retry));
            expect(fetched).toHaveBeenCalledTimes(1);
            setFile(BodyFile.Failed);
            fireEvent.click(card("Predator"));
            expect(fetched).toHaveBeenCalledTimes(2);
            view.unmount();
        });
    });

    it("opens a point effect behind the same whole first picture as a car", () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const { view } = mount();
        try {
            fireEvent.click(card("Pearl Bloom"));
            expect(isStudioOpening()).toBe(true);
            expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("draws a poster's plate until its picture has decoded, and no broken image", () => {
        usePosters.setState({
            states: {
                nightTide: PosterState.Ready,
                predator: PosterState.Failed,
                pearlBloom: PosterState.Loading,
            },
        });
        const { view } = mount();
        expect(card("Night Tide").querySelector("img")).not.toBeNull();
        expect(card("Predator").querySelector("img")).toBeNull();
        expect(card("Pearl Bloom").querySelector("img")).toBeNull();
        expect(card("Predator")).toHaveTextContent("300 Spawnites");
        view.unmount();
        usePosters.setState(usePosters.getInitialState(), true);
    });

    it("marks the chosen card by its class, and leaves no card off", () => {
        //  An off toggle of the engine's plain button draws at half its
        //  opacity, which would leave every other card see-through.
        mount();
        act(() => card("Predator").focus());
        expect(card("Predator").classList).toContain("is-chosen");
        expect(card("Night Tide").classList).not.toContain("is-chosen");
        expect(card("Night Tide").hasAttribute("aria-pressed")).toBe(false);
    });

    it("shows the shelf with each offer's status and focuses the first card", () => {
        mount();
        expect(screen.queryByTestId("showroom")).toBeNull();
        expect(card("Night Tide")).toHaveTextContent(/Plus exclusive/i);
        expect(card("Predator")).toHaveTextContent("300 Spawnites");
        expect(card("Pearl Bloom")).toHaveTextContent("150 Spawnites");
        expect(document.activeElement).toBe(card("Night Tide"));
        expect(
            screen.queryByRole("button", { name: shopWords.getPlus }),
        ).toBeNull();
    });

    it("opens the platform's Plus sheet from Get Plus", async () => {
        const subscribe = vi.fn((): Promise<SubscribeResult> =>
            Promise.resolve({ outcome: SubscribeOutcome.Pending }),
        );
        mount({}, { subscribe });
        fireEvent.click(card("Night Tide"));
        expect(subscribe).not.toHaveBeenCalled();
        await act(async () => {
            fireEvent.click(action(shopWords.getPlus));
        });
        expect(subscribe).toHaveBeenCalledOnce();
        expect(
            screen.getByText(notInDeck.plusPending("Night Tide")),
        ).toBeTruthy();
    });

    it("offers guest sign-in on a separate press and never starts Plus on its own", async () => {
        const subscribe = vi.fn((): Promise<SubscribeResult> =>
            Promise.resolve({
                outcome: SubscribeOutcome.Unavailable,
                reason: SubscribeReason.SignIn,
            }),
        );
        const signIn = vi
            .fn<() => Promise<SignInResult>>()
            .mockResolvedValueOnce({
                outcome: SignInOutcome.Cancelled,
                refusal: null,
            })
            .mockResolvedValueOnce({
                outcome: SignInOutcome.HandedOff,
                refusal: null,
            })
            .mockResolvedValueOnce({
                outcome: SignInOutcome.Refused,
                refusal: SignInRefusal.PopupBlocked,
            })
            .mockResolvedValueOnce({
                outcome: SignInOutcome.Refused,
                refusal: SignInRefusal.SignInFailed,
            })
            .mockResolvedValueOnce({
                outcome: SignInOutcome.Done,
                refusal: null,
            });
        mount({}, { subscribe, signIn });
        fireEvent.click(card("Night Tide"));
        await act(async () => fireEvent.click(action(shopWords.getPlus)));
        expect(signIn).not.toHaveBeenCalled();
        for (let i = 0; i < 3; ++i) {
            expect(screen.getByText("Sign in to subscribe.")).toBeTruthy();
            await act(async () => fireEvent.click(action("Sign in")));
        }
        expect(screen.getByText(/click Sign in or press Enter/i)).toBeTruthy();
        await act(async () => fireEvent.click(action("Sign in")));
        expect(screen.getByText(/Sign-in didn't finish/)).toBeTruthy();
        await act(async () => fireEvent.click(action("Sign in")));
        expect(action(shopWords.getPlus)).toBeEnabled();
        expect(subscribe).toHaveBeenCalledOnce();
    });

    it.each([
        [
            { outcome: SignInOutcome.Refused, refusal: SignInRefusal.Declined },
            /Sign-in can't open/,
        ],
        [
            { outcome: SignInOutcome.DoneOnNewPage, refusal: null },
            /You're signed in/,
        ],
    ] as const)("stops asking after %j", async (answer, line) => {
        const signIn = vi.fn(() => Promise.resolve(answer));
        mount(
            {},
            {
                subscribe: async () => ({
                    outcome: SubscribeOutcome.Unavailable,
                    reason: SubscribeReason.SignIn,
                }),
                signIn,
            },
        );
        fireEvent.click(card("Night Tide"));
        await act(async () => fireEvent.click(action(shopWords.getPlus)));
        await act(async () => fireEvent.click(action("Sign in")));
        expect(screen.getByText(line)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(signIn).toHaveBeenCalledOnce();
    });

    it("opens Get Plus again after a pending checkout the player closed", async () => {
        const subscribe = vi.fn((): Promise<SubscribeResult> =>
            Promise.resolve({ outcome: SubscribeOutcome.Pending }),
        );
        mount({}, { subscribe });
        fireEvent.click(card("Night Tide"));
        await act(async () => fireEvent.click(action(shopWords.getPlus)));
        expect(
            (action(notInDeck.reopenCheckout) as HTMLButtonElement).disabled,
        ).toBe(false);
        await act(async () =>
            fireEvent.click(action(notInDeck.reopenCheckout)),
        );
        expect(subscribe).toHaveBeenCalledTimes(2);
    });

    it("retires a pending checkout once Plus arrives, so a lapse opens Get Plus", async () => {
        const subscribe = vi.fn((): Promise<SubscribeResult> =>
            Promise.resolve({ outcome: SubscribeOutcome.Pending }),
        );
        const { view } = mount({}, { subscribe });
        fireEvent.click(card("Night Tide"));
        await act(async () => fireEvent.click(action(shopWords.getPlus)));
        const remount = (isBenefitAllowed: boolean) =>
            view.rerender(
                <CarShopSourceContext
                    value={createFixtureSource(
                        {
                            ...baseFixture,
                            subscription: {
                                ...baseFixture.subscription,
                                isBenefitAllowed,
                            },
                        },
                        { subscribe },
                    )}
                >
                    <ShopPage onBack={() => undefined} />
                </CarShopSourceContext>,
            );
        act(() => remount(true));
        expect(action(shopWords.equip)).toBeTruthy();
        act(() => remount(false));
        expect(
            screen.queryByText(notInDeck.plusPending("Night Tide")),
        ).toBeNull();
        expect((action(shopWords.getPlus) as HTMLButtonElement).disabled).toBe(
            false,
        );
    });

    it("previews the focused car and buys it without equipping it", async () => {
        const answer = deferred<BuyResult>();
        const buy = vi.fn(() => answer.promise);
        const equip = vi.fn(() => Promise.resolve(null));
        const { view } = mount({}, { buy, equip });
        fireEvent.click(card("Predator"));
        expect(screen.getByTestId("showroom").dataset.body).toBe("predator");
        const buyButton = action("Buy · 300 Spawnites");
        act(() => void fireEvent.click(action(/Buy.*300/)));
        expect(buy).toHaveBeenCalledWith("predator");
        expect(screen.getByText(shopWords.paymentPending)).toBeTruthy();
        expect((buyButton as HTMLButtonElement).disabled).toBe(true);
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Bought }),
        );
        //  The platform's ownership arrives beside the answer.
        view.rerender(
            <CarShopSourceContext
                value={createFixtureSource(
                    {
                        ...baseFixture,
                        owned: { predator: ProductOwnership.Bought },
                    },
                    { buy, equip },
                )}
            >
                <ShopPage onBack={() => undefined} />
            </CarShopSourceContext>,
        );
        expect(screen.getByText(notInDeck.bought("Predator"))).toBeTruthy();
        expect(screen.getAllByText(shopWords.owned).length).toBeGreaterThan(0);
        expect(equip).not.toHaveBeenCalled();
    });

    it("keeps a purchase a match interrupted, unequipped, for the next visit", async () => {
        //  A match claims the player while the sheet is open: the page
        //  closes with the answer still out, the platform settles it, and
        //  the next visit reads the ownership that settlement wrote.
        const owned: FixtureState["owned"] = {};
        const answer = deferred<BuyResult>();
        const buy = vi.fn((key: ProductKey) =>
            answer.promise.then((result) => {
                if (result.outcome === PurchaseOutcome.Bought)
                    owned[key] = ProductOwnership.Bought;
                return result;
            }),
        );
        const equip = vi.fn(() => Promise.resolve(null));
        const { view } = mount({}, { buy, equip });
        fireEvent.click(card("Predator"));
        act(() => void fireEvent.click(action(/Buy.*300/)));
        expect(buy).toHaveBeenCalledWith("predator");
        view.unmount();
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Bought }),
        );
        mount({ owned }, { equip }, { initialKey: "predator" });
        expect(screen.getAllByText(shopWords.owned).length).toBeGreaterThan(0);
        expect(action(shopWords.equip)).toBeTruthy();
        expect(equip).not.toHaveBeenCalled();
    });

    it("says a refused payment charged nothing, and a closed sheet says nothing", async () => {
        let outcome = PurchaseOutcome.Unavailable;
        const buy = vi.fn(() =>
            Promise.resolve({ outcome, reason: PurchaseReason.Blocked }),
        );
        mount({}, { buy });
        fireEvent.click(card("Predator"));
        await act(async () => fireEvent.click(action(/Buy.*300/)));
        expect(screen.getByText(shopWords.paymentRefused)).toBeTruthy();
        outcome = PurchaseOutcome.Cancelled;
        await act(async () => fireEvent.click(action(/Buy.*300/)));
        expect(screen.queryByText(shopWords.paymentRefused)).toBeNull();
    });

    it("brings the focus back to the action once the sheet's answer lands", async () => {
        const answer = deferred<BuyResult>();
        mount({}, { buy: () => answer.promise });
        fireEvent.click(card("Predator"));
        act(() => void fireEvent.click(action(/Buy.*300/)));
        const sheet = document.createElement("dialog");
        sheet.open = true;
        const close = document.createElement("button");
        sheet.append(close);
        document.body.append(sheet);
        act(() => close.focus());
        expect(close).toHaveFocus();
        sheet.remove();
        expect(document.activeElement).toBe(document.body);
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Cancelled }),
        );
        expect(action(/Buy.*300/)).toHaveFocus();
    });

    it("takes the focus from the rail button that opened it", () => {
        const rail = document.createElement("button");
        document.body.append(rail);
        rail.focus();
        mount({}, {}, { initialKey: "predator" });
        expect(document.activeElement).toBe(action(/Buy.*300/));
    });

    it("leaves the focus on another control the player moved to while the answer was out", async () => {
        const answer = deferred<BuyResult>();
        mount({}, { buy: () => answer.promise });
        fireEvent.click(card("Predator"));
        act(() => void fireEvent.click(action(/Buy.*300/)));
        const orange = screen.getByRole("button", { name: "Orange" });
        act(() => orange.focus());
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Cancelled }),
        );
        expect(document.activeElement).toBe(orange);
    });

    it("drops a return still waiting on a dialog once its page closes", async () => {
        const dialog = document.createElement("dialog");
        dialog.setAttribute("open", "");
        document.body.append(dialog);
        const answer = deferred<BuyResult>();
        const { view } = mount({}, { buy: () => answer.promise });
        fireEvent.click(card("Predator"));
        act(() => void fireEvent.click(action(/Buy.*300/)));
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Cancelled }),
        );
        view.unmount();
        mount();
        expect(document.activeElement).toBe(card("Night Tide"));
        dialog.remove();
        await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
        expect(document.activeElement).toBe(card("Night Tide"));
    });

    it("leaves the focus where the player took it out of the page", async () => {
        const answer = deferred<BuyResult>();
        mount({}, { buy: () => answer.promise });
        fireEvent.click(card("Predator"));
        act(() => void fireEvent.click(action(/Buy.*300/)));
        const rail = document.createElement("button");
        document.body.append(rail);
        act(() => rail.focus());
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Cancelled }),
        );
        expect(document.activeElement).toBe(rail);
    });

    it("previews a clicked card when the browser does not focus buttons", () => {
        const buy = vi.fn();
        mount({}, { buy });
        const skin = card("Predator");
        fireEvent.pointerDown(skin);
        fireEvent.click(skin);
        expect(document.activeElement).toBe(action(/Buy.*300/));
        expect(buy).not.toHaveBeenCalled();
    });

    it("selects a card on a click before it buys, so a click never buys by surprise", async () => {
        const buy = vi.fn(() =>
            Promise.resolve({ outcome: PurchaseOutcome.Cancelled }),
        );
        mount({}, { buy });
        fireEvent.pointerDown(card("Predator"));
        act(() => card("Predator").focus());
        fireEvent.click(card("Predator"));
        expect(buy).not.toHaveBeenCalled();
        await act(async () => void fireEvent.click(action(/Buy.*300/)));
        expect(buy).toHaveBeenCalledOnce();
    });

    it("pauses buying during a search, keeping browsing and the preview open", () => {
        const buy = vi.fn();
        mount({ isSearchHeld: true }, { buy });
        fireEvent.click(card("Pearl Bloom"));
        expect(screen.getByTestId("showroom").dataset.play).toBe("effect");
        expect(screen.getByText(shopWords.duringSearch)).toBeTruthy();
        expect(
            (action("Buy · 150 Spawnites") as HTMLButtonElement).disabled,
        ).toBe(true);
        fireEvent.click(action(/Buy.*150/));
        expect(buy).not.toHaveBeenCalled();
    });

    it("offers Equip on an owned item and Equipped on a worn one", async () => {
        const equip = vi.fn(() => Promise.resolve(null));
        mount(
            {
                owned: { predator: ProductOwnership.Bought },
                equipped: {},
            },
            { equip },
        );
        fireEvent.click(card("Predator"));
        await act(async () => void fireEvent.click(action(shopWords.equip)));
        expect(equip).toHaveBeenCalledWith("predator");
    });

    it("marks a loss told only once its notice is on screen", () => {
        const onScreen: boolean[] = [];
        const dismissLoss = vi.fn(() => {
            onScreen.push(
                screen.queryByText(notInDeck.plusLoss("Night Tide")) !== null,
            );
            return Promise.resolve();
        });
        const loss = {
            slot: "body",
            key: "nightTide",
            heldBy: ProductOwnership.Subscription,
            isTold: false,
            revision: 1,
        } as const;
        mount({ losses: [loss] }, { dismissLoss });
        //  The news sits in the column under the detail, so a live loss
        //  moves no control.
        const notice = screen.getByText(notInDeck.plusLoss("Night Tide"));
        expect(notice.closest(".ss-shelf")).not.toBeNull();
        expect(
            notice.closest(".ss-shelf")?.lastElementChild?.contains(notice),
        ).toBe(true);
        expect(dismissLoss).toHaveBeenCalledWith(loss);
        expect(onScreen).toEqual([true]);
    });

    it("keeps each loss told for the visit as the platform marks it told", async () => {
        //  A prompt local authority marks each loss told at once: both
        //  stay on screen for the visit, each marked once.
        const losses = [
            {
                slot: "body",
                key: "nightTide",
                heldBy: ProductOwnership.Subscription,
                isTold: false,
                revision: 1,
            },
            {
                slot: "pointEffect",
                key: "pearlBloom",
                heldBy: ProductOwnership.Bought,
                isTold: false,
                revision: 1,
            },
        ] as const;
        const dismissLoss = vi.fn((loss: ProductLoss) => {
            told.add(loss.revision + loss.slot);
            return Promise.resolve().then(rerender);
        });
        const told = new Set<string>();
        const readSource = () =>
            createFixtureSource(
                {
                    ...baseFixture,
                    losses: losses.map((loss) => ({
                        ...loss,
                        isTold: told.has(loss.revision + loss.slot),
                    })),
                },
                { dismissLoss },
            );
        const view = render(
            <CarShopSourceContext value={readSource()}>
                <ShopPage onBack={() => undefined} />
            </CarShopSourceContext>,
        );
        function rerender() {
            view.rerender(
                <CarShopSourceContext value={readSource()}>
                    <ShopPage onBack={() => undefined} />
                </CarShopSourceContext>,
            );
        }
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(screen.getByText(notInDeck.plusLoss("Night Tide"))).toBeTruthy();
        expect(
            screen.getByText(notInDeck.refunded("Pearl Bloom")),
        ).toBeTruthy();
        expect(dismissLoss).toHaveBeenCalledTimes(2);
    });

    it("closes a sale the platform withdrew, in place, and says why", () => {
        mount({ notForSale: ["predator"] });
        fireEvent.click(card("Predator"));
        expect(screen.getAllByText(notInDeck.notForSale).length).toBe(1);
        const buy = action(`${shopWords.buy} · 300 Spawnites`);
        expect((buy as HTMLButtonElement).disabled).toBe(true);
        expect(
            screen.getByText(notInDeck.noLongerSold("Predator")),
        ).toBeTruthy();
        expect(screen.getByText(notInDeck.withdrawnSkinDetail)).toBeTruthy();
    });

    it("has a way back when the whole live catalog is absent", () => {
        const source = createFixtureSource({
            ...baseFixture,
            notForSale: ["predator", "pearlBloom"],
        });
        const missing = {
            ...source,
            product: (key: ProductKey) => ({
                ...source.product(key),
                subscribers: undefined,
            }),
        };
        render(
            <CarShopSourceContext value={missing}>
                <ShopPage onBack={vi.fn()} />
            </CarShopSourceContext>,
        );
        expect(document.activeElement).toBe(action(notInDeck.backToHome));
        expect(screen.queryByRole("button", { name: /Buy/ })).toBeNull();
    });

    it("selects and focuses the first card when the shelf returns", () => {
        const { view, onBack } = mount({ offers: [] });
        view.rerender(
            <CarShopSourceContext value={createFixtureSource(baseFixture)}>
                <ShopPage onBack={onBack} />
            </CarShopSourceContext>,
        );
        expect(document.activeElement).toBe(card("Night Tide"));
        expect(card("Night Tide").classList).toContain("is-chosen");
        expect(screen.queryByTestId("showroom")).toBeNull();
    });

    it("says the shop is unavailable and focuses its way back", () => {
        const { onBack } = mount({ offers: [] });
        expect(screen.getByText(shopWords.unavailable)).toBeTruthy();
        const back = action(notInDeck.backToHome);
        expect(document.activeElement).toBe(back);
        fireEvent.click(back);
        expect(onBack).toHaveBeenCalledOnce();
    });

    it("opens only the clicked poster from the rail and returns to it on Back", () => {
        const { onBack } = mount();
        const rail = document.createElement("button");
        rail.className = "ss-rail";
        document.body.append(rail);
        act(() => card("Pearl Bloom").focus());
        act(() => rail.focus());
        // Tab and spatial gamepad focus can both land on the first button.
        act(() => card("Night Tide").focus());
        expect(card("Pearl Bloom")).toHaveFocus();
        act(() => rail.focus());
        const predator = card("Predator");
        fireEvent.pointerDown(predator);
        act(() => predator.focus());
        fireEvent.click(predator);
        expect(action(/Buy.*300/)).toHaveFocus();
        fireEvent.click(action("Back"));
        expect(card("Predator")).toHaveFocus();
        expect(onBack).not.toHaveBeenCalled();
    });

    it("cuts straight to inspection when the player requests reduced motion", () => {
        mount();
        fireEvent.click(card("Predator"));
        expect(action(/Buy.*300/)).toHaveFocus();
    });

    it("leaves the purchase button alone on a poster press and on Back", () => {
        const buy = vi.fn();
        mount({}, { buy });
        fireEvent.click(card("Pearl Bloom"));
        expect(action(/Buy.*150/)).toHaveFocus();
        fireEvent.click(action("Back"));
        expect(card("Pearl Bloom")).toHaveFocus();
        expect(screen.queryByTestId("showroom")).toBeNull();
        expect(buy).not.toHaveBeenCalled();
    });

    it("pauses automatic plays while the app answers a purchase outside the game document", async () => {
        isGameStill = false;
        const answer = deferred<BuyResult>();
        mount({}, { buy: () => answer.promise }, { initialKey: "pearlBloom" });
        const preview = screen.getByTestId("showroom");
        expect(preview.dataset.auto).toBe("true");
        fireEvent.click(action(/Buy.*150/));
        expect(preview.dataset.auto).toBe("false");
        await act(async () =>
            answer.settle({ outcome: PurchaseOutcome.Bought }),
        );
        expect(preview.dataset.auto).toBe("true");
    });

    it("returns focus to Back when buying needs the Spawnite app", async () => {
        const buy = vi.fn(() =>
            Promise.resolve({
                outcome: PurchaseOutcome.Unavailable,
                reason: PurchaseReason.NotInApp,
            }),
        );
        mount({}, { buy });
        fireEvent.click(card("Predator"));
        await act(async () => fireEvent.click(action(/Buy.*300/)));
        expect(
            screen.getByText("Buy this item in the Spawnite app."),
        ).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Buy.*300/ })).toBeNull();
        expect(action("Back")).toHaveFocus();
        fireEvent.click(action("Back"));
        expect(card("Predator")).toHaveFocus();
    });

    it("draws Buy quiet while a payment's answer did not come back", async () => {
        const buy = vi.fn(() =>
            Promise.resolve({
                outcome: PurchaseOutcome.Unavailable,
                reason: PurchaseReason.SessionChanged,
            }),
        );
        mount({}, { buy });
        fireEvent.click(card("Predator"));
        const face = () => action(`${shopWords.buy} · 300 Spawnites`).classList;
        expect(face().contains("ss-k-main")).toBe(true);
        await act(async () => fireEvent.click(action(/Buy.*300/)));
        expect(screen.getByText(notInDeck.paymentUnconfirmed)).toBeTruthy();
        expect(face().contains("ss-k-main")).toBe(false);
        //  Open, in the secondary style: it still buys.
        expect(face().contains("ss-k-quiet")).toBe(true);
        // The replacement button can appear under a stationary cursor.
        fireEvent.pointerOver(action(/Buy.*300/));
        expect(action("Back")).toHaveFocus();
        expect(
            (action(`${shopWords.buy} · 300 Spawnites`) as HTMLButtonElement)
                .disabled,
        ).toBe(false);
    });

    it("holds each card's status place while the platform's reads load", () => {
        mount({ isReady: false });
        expect(screen.getAllByRole("button", { name: /Loading/ })).toHaveLength(
            3,
        );
    });

    it("marks the showroom a preview while it shows what the car does not wear", () => {
        mount({ owned: { predator: ProductOwnership.Bought } });
        fireEvent.click(card("Night Tide"));
        const previewing = () =>
            screen.getByTestId("showroom").dataset.previewing;
        expect(previewing()).toBe(`${garageWords.stockCar}|Night Tide`);
        mount(
            {
                owned: { predator: ProductOwnership.Bought },
                equipped: { body: "predator" },
            },
            {},
            { initialKey: "predator" },
        );
        expect(
            screen.getAllByTestId("showroom").at(-1)?.dataset.previewing,
        ).toBe("");
    });

    it("draws a member's Plus status as its words alone, so the card line fits", () => {
        mount({
            subscription: {
                isReady: true,
                isAvailable: false,
                isBenefitAllowed: true,
            },
            owned: { nightTide: ProductOwnership.Subscription },
        });
        expect(card("Night Tide")).toHaveTextContent(
            shopWords.includedWithPlus,
        );
        expect(screen.queryByText(shopWords.plus)).toBeNull();
    });

    it("opens on the selected card, and goes back on the engine's cancel", () => {
        const { onBack } = mount({}, {}, { initialKey: "pearlBloom" });
        expect(document.activeElement).toBe(action(/Buy.*150/));
        fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
        expect(card("Pearl Bloom")).toHaveFocus();
        act(() => {
            fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
        });
        expect(onBack).toHaveBeenCalledOnce();
    });
});

//  The platform's catalog read: the plate offers Retry where a fresh read
//  can help, and keeps Back to Home alone where the app cannot read again.
describe("ShopPage when the catalog cannot be read", () => {
    /** The catalog's first read failed, so no live product has come. */
    const failed: Partial<FixtureState> = {
        isReady: false,
        catalogState: ProductCatalogState.Failed,
    };

    /** Mounts the plate over `state`, with a press that counts its reads. */
    function mountRetry(state: Partial<FixtureState>) {
        const fetchCatalog = vi.fn();
        const mounted = mount(state, { fetchCatalog });
        /** Draws the page again over `next`, as the platform answers. */
        const answer = (next: Partial<FixtureState>) =>
            mounted.view.rerender(
                <CarShopSourceContext
                    value={createFixtureSource(
                        { ...baseFixture, ...next },
                        { fetchCatalog },
                    )}
                >
                    <ShopPage onBack={mounted.onBack} />
                </CarShopSourceContext>,
            );
        return { ...mounted, fetchCatalog, answer };
    }

    /** The plate's message line. */
    function message() {
        return screen.getByRole("status");
    }

    it("offers Retry first and reads the catalog once on its press", () => {
        const { fetchCatalog, onBack } = mountRetry(failed);
        expect(message()).toHaveTextContent(shopWords.unavailable);
        const retry = action(notInDeck.retry);
        expect(document.activeElement).toBe(retry);
        expect(screen.queryByTestId("showroom")).toBeNull();
        expect(screen.queryByRole("button", { name: /Buy/ })).toBeNull();
        fireEvent.click(retry);
        expect(fetchCatalog).toHaveBeenCalledOnce();
        fireEvent.click(action(notInDeck.backToHome));
        expect(onBack).toHaveBeenCalledOnce();
    });

    it("says it is checking, with Retry closed, while the read runs", () => {
        const { answer } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.Pending });
        expect(message()).toHaveTextContent(notInDeck.catalogChecking);
        expect(action(notInDeck.checking)).toBeDisabled();
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
        expect(action(notInDeck.backToHome)).toBeEnabled();
    });

    it("stays on the plate while a read the player asked for loads", () => {
        const { answer } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.Loading });
        expect(message()).toHaveTextContent(notInDeck.catalogChecking);
        expect(
            screen.queryByRole("button", { name: /^Night Tide,/ }),
        ).toBeNull();
    });

    it("says the shop is still unavailable and hands Retry the focus again", () => {
        const { answer, fetchCatalog } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.Pending });
        //  A browser drops the focus to the body from a button that
        //  closes, which jsdom does not: a removed stand-in does.
        act(() => {
            const stand = document.createElement("button");
            document.body.append(stand);
            stand.focus();
            stand.remove();
        });
        expect(document.activeElement).toBe(document.body);
        answer(failed);
        expect(message()).toHaveTextContent(notInDeck.catalogStillDown);
        const retry = action(notInDeck.retry);
        expect(document.activeElement).toBe(retry);
        fireEvent.click(retry);
        expect(fetchCatalog).toHaveBeenCalledTimes(2);
    });

    it("asks for a press where the app saw none", () => {
        const { answer } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.PressRequired });
        expect(message()).toHaveTextContent(notInDeck.catalogPressAgain);
        expect(action(notInDeck.retry)).toBeEnabled();
    });

    it("shows the shelf in place once a read succeeds", () => {
        const { answer, onBack } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.Pending });
        answer({ catalogState: ProductCatalogState.Ready });
        expect(document.activeElement).toBe(card("Night Tide"));
        expect(card("Predator")).toHaveTextContent("300 Spawnites");
        expect(screen.queryByRole("status")).toBeNull();
        expect(onBack).not.toHaveBeenCalled();
    });

    it("offers Retry where the catalog came back empty", () => {
        mountRetry({ catalogState: ProductCatalogState.Empty });
        expect(message()).toHaveTextContent(shopWords.unavailable);
        expect(document.activeElement).toBe(action(notInDeck.retry));
    });

    it("offers Retry to an owner whose catalog came back empty", () => {
        mountRetry({
            catalogState: ProductCatalogState.Empty,
            owned: { predator: ProductOwnership.Bought },
        });
        expect(message()).toHaveTextContent(shopWords.unavailable);
        expect(action(notInDeck.retry)).toBeEnabled();
        expect(screen.queryByText(/no longer sold/)).toBeNull();
    });

    it("keeps an owner on the plate through each read over an empty catalog", () => {
        //  The app keeps the empty rows through a failed read.
        const owner: Partial<FixtureState> = {
            isCatalogEmpty: true,
            owned: { predator: ProductOwnership.Bought },
        };
        const { answer } = mountRetry({
            ...owner,
            catalogState: ProductCatalogState.Empty,
        });
        fireEvent.click(action(notInDeck.retry));
        answer({ ...owner, catalogState: ProductCatalogState.Pending });
        expect(message()).toHaveTextContent(notInDeck.catalogChecking);
        expect(screen.queryByText(/no longer sold/)).toBeNull();
        answer({ ...owner, catalogState: ProductCatalogState.Loading });
        expect(message()).toHaveTextContent(notInDeck.catalogChecking);
        answer({ ...owner, catalogState: ProductCatalogState.Failed });
        expect(message()).toHaveTextContent(notInDeck.catalogStillDown);
        expect(screen.queryByText(/no longer sold/)).toBeNull();
        answer({ ...owner, catalogState: ProductCatalogState.PressRequired });
        expect(message()).toHaveTextContent(notInDeck.catalogPressAgain);
        answer({ ...owner, catalogState: ProductCatalogState.Unsupported });
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
        expect(screen.queryByText(/no longer sold/)).toBeNull();
    });

    it("keeps an owner's shelf where every product was retired", () => {
        mountRetry({
            notForSale: ["predator", "pearlBloom"],
            owned: { predator: ProductOwnership.Bought },
        });
        expect(screen.queryByRole("status")).toBeNull();
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
    });

    it("keeps Back to Home alone where the app cannot read again", () => {
        const { answer } = mountRetry(failed);
        fireEvent.click(action(notInDeck.retry));
        answer({ ...failed, catalogState: ProductCatalogState.Unsupported });
        expect(message()).toHaveTextContent(shopWords.unavailable);
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
        expect(document.activeElement).toBe(action(notInDeck.backToHome));
    });

    it("offers no Retry where the catalog was read and sells nothing", () => {
        mountRetry({ offers: [], catalogState: ProductCatalogState.Ready });
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
        expect(document.activeElement).toBe(action(notInDeck.backToHome));
    });

    it("keeps the shelf's loading cards on the first read", () => {
        mountRetry({
            isReady: false,
            catalogState: ProductCatalogState.Loading,
        });
        expect(card("Night Tide")).toHaveTextContent(notInDeck.loading);
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
    });

    it("keeps the shelf while a failed read leaves the last good catalog", () => {
        mountRetry({ catalogState: ProductCatalogState.Failed });
        expect(card("Predator")).toHaveTextContent("300 Spawnites");
        expect(
            screen.queryByRole("button", { name: notInDeck.retry }),
        ).toBeNull();
    });
});
