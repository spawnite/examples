// @vitest-environment jsdom
import { GamepadFamily } from "@spawnite/engine";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
    baseFixture,
    createFixtureSource,
} from "../../../src/hud/carShop/fixtureSource";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import { previewWords } from "../../../src/hud/carShop/words";
import { GaragePage } from "../../../src/hud/garage/GaragePage";
import { ShopPage } from "../../../src/hud/shop/ShopPage";

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InCanvas: () => null,
        takeInput: () => () => undefined,
        useFreeCursor: () => undefined,
        usePreferredInput: () =>
            preferred.isPad
                ? engine.InputType.Gamepad
                : engine.InputType.KeyboardAndMouse,
        useGamepadFamily: () => preferred.family,
        //  The live source's reads, which the fixture replaces: no world.
        useWorld: () => ({}),
        usePlayer: () => undefined,
        useQueryFirst: () => undefined,
        useTrait: () => undefined,
        useProducts: () => ({}),
        useSubscription: () => ({}),
        takeCancel: () => () => undefined,
    };
});
const preferred = vi.hoisted(() => ({
    isPad: true,
    family: "xbox" as GamepadFamily,
}));
vi.mock("../../../src/hud/carPreview/ShowroomCar", () => ({
    ShowroomCar: () => null,
}));

afterEach(() => {
    document.body.replaceChildren();
    preferred.isPad = true;
    preferred.family = GamepadFamily.Xbox;
});

/** Mounts `page` over the base fixture. */
function mount(page: ReactNode) {
    render(
        <CarShopSourceContext value={createFixtureSource(baseFixture, {})}>
            {page}
        </CarShopSourceContext>,
    );
}

const pages = [
    [
        "the shop",
        () => <ShopPage initialKey="nightTide" onBack={() => undefined} />,
        true,
    ],
    ["the garage", () => <GaragePage onBack={() => undefined} />, false],
] as const;

describe.each(pages)("the turn hint on %s", (_name, page, isShop) => {
    it("offers drag without a turn slider on a keyboard and mouse", () => {
        preferred.isPad = false;
        mount(page());
        expect(screen.queryByRole("slider")).toBeNull();
        expect(screen.getByText("Drag or J/L to turn")).toBeVisible();
    });

    it.each([
        ["RS", "Right stick button", GamepadFamily.Xbox],
        ["R3", "R3 button", GamepadFamily.PlayStation],
    ])(
        "names the press of %s on a pad and keeps the d-pad for tabs",
        (text, label, family) => {
            preferred.family = family;
            mount(page());
            expect(screen.queryByRole("slider")).toBeNull();
            const glyph = screen.getByLabelText(label);
            expect(glyph).toBeVisible();
            expect(glyph).toHaveTextContent(text);
            expect(glyph.parentElement?.textContent).toBe(
                `Press ${text} to turn`,
            );
            expect(screen.queryByText(/drag|J\/L/i)).toBeNull();
            if (!isShop)
                expect(
                    screen.getByText("D-pad").closest(".ss-garage-heading"),
                ).toBeTruthy();
        },
    );

    it("places each trigger beside its own team", () => {
        mount(page());
        if (isShop) {
            const group = screen
                .getByRole("radiogroup", { name: previewWords.switchSide })
                .closest(".ss-k-segmented")!;
            expect(
                group.previousElementSibling?.classList.contains(
                    "ss-shop-glyph",
                ),
            ).toBe(true);
            expect(
                group.nextElementSibling?.classList.contains("ss-shop-glyph"),
            ).toBe(true);
            return;
        }
        for (const label of [previewWords.orange, previewWords.blue]) {
            const scheme = screen.getByRole("button", { name: label });
            expect(
                scheme.querySelector(".ss-showroom-scheme .ss-shop-glyph"),
            ).not.toBeNull();
        }
    });

    it("shows each side hint once on a pad, and no trigger keys on a keyboard", () => {
        mount(page());
        expect(
            document.querySelectorAll(
                ".ss-showroom-schemes .ss-shop-glyph, .ss-inspect-sides .ss-shop-glyph",
            ),
        ).toHaveLength(2);
        // The Shop names its side switch on the control itself.
        const hints = () =>
            document.querySelector(
                ".ss-shop-hints, .ss-inspect .ss-showroom-turn",
            )?.textContent ?? "";
        expect(hints()).not.toContain(previewWords.switchSide);
        //  A keyboard reaches Orange and Blue by Tab, so it gets no key.
        document.body.replaceChildren();
        preferred.isPad = false;
        mount(page());
        expect(
            document.querySelector(
                ".ss-showroom-schemes .ss-shop-glyph, .ss-inspect-sides .ss-shop-glyph",
            ),
        ).toBeNull();
        expect(hints()).not.toContain(previewWords.switchSide);
    });
});
