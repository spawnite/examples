// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandStatus } from "@spawnite/engine";
import {
    baseFixture,
    createFixtureSource,
    type FixturePresses,
    type FixtureState,
} from "../../../src/hud/carShop/fixtureSource";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import { notInDeck } from "../../../src/hud/carShop/words";
import { GaragePage } from "../../../src/hud/garage/GaragePage";

//  The garage with the livery choice switched on, as the dress builder's
//  merge turns it on: the Livery tab and its Equip.

vi.mock("../../../src/car/liveryChoice", () => ({ isLiveryChoiceOn: true }));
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
    //  Escape's closers, last taken first, as the engine's menu keeps them.
    takeCancel: (close: () => void) => {
        escapes.push(close);
        return () => escapes.splice(escapes.indexOf(close), 1);
    },
}));
const escapes = vi.hoisted(() => [] as (() => void)[]);
vi.mock("../../../src/hud/carPreview/Showroom", () => ({
    Showroom: (props: {
        bodyKey: string;
        paint: string;
        play: { kind: string; effectKey?: string | null };
        isPreviewing: boolean;
    }) => (
        <div
            data-testid="showroom"
            data-previewing={String(props.isPreviewing)}
            data-body={props.bodyKey}
            data-paint={props.paint}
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

describe("GaragePage with the livery choice on", () => {
    it("shows the Livery tab and saves a livery on Enter", async () => {
        const setLivery = vi.fn(() => Promise.resolve(CommandStatus.Accepted));
        mount({}, { setLivery });
        act(() => void fireEvent.click(button(notInDeck.liveryTab)));
        expect(screen.getByText(notInDeck.liveryLine)).toBeTruthy();
        act(() => button(notInDeck.liveryNames["twin-stripe"]).focus());
        await act(async () => fireEvent.click(button("Equip Twin stripe")));
        expect(setLivery).toHaveBeenCalledWith("twin-stripe");
    });
});
