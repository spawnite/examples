// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { KnockoutScreen } from "../../src/deep/KnockoutScreen";
import { ComeBackPlace, readDownedScreen } from "../../src/deep/knockoutRead";
import { openNight } from "../night/scene";

//  The knocked-out screen names only what the downed player can do: the
//  revive's key is the rescuer's, so it shows on the rescuer's screen.
//  The HUD's panel lives in the canvas; here it draws in place. The
//  engine's shop is not mounted, so its close is watched.
const closeShop = vi.hoisted(() => vi.fn());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    closeShop,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

describe("the knocked-out screen", () => {
    it(
        "shows no key chip, and says a friend gets the player up",
        { timeout },
        async () => {
            const night = await openNight({ second: 300 });
            const screen = readDownedScreen({
                downerName: null,
                seconds: 90,
                place: ComeBackPlace.Home,
                bagMinutes: null,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <KnockoutScreen screen={screen} onGiveUp={vi.fn()} />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            expect(view.container.querySelector("kbd")).toBeNull();
            expect(
                view.queryByText("A friend beside you can get you up"),
            ).not.toBeNull();
            expect(view.queryByText("Your crafts were cancelled")).toBeNull();
            view.rerender(
                <WorldProvider world={night.world}>
                    <KnockoutScreen
                        screen={{
                            ...screen,
                            crafts: "Your crafts were cancelled",
                        }}
                        onGiveUp={vi.fn()}
                    />
                </WorldProvider>,
            );
            expect(
                view.queryByText("Your crafts were cancelled"),
            ).not.toBeNull();
        },
    );

    it("closes the engine's shop as it shows, so the player sees the clock and the way out", () => {
        closeShop.mockClear();
        const screen = readDownedScreen({
            downerName: null,
            seconds: 90,
            place: ComeBackPlace.Home,
            bagMinutes: null,
        });
        const view = render(
            <KnockoutScreen screen={screen} onGiveUp={vi.fn()} />,
        );
        onTestFinished(view.unmount);
        expect(closeShop).toHaveBeenCalledOnce();
        //  The clock ticking draws it again and closes nothing more.
        view.rerender(
            <KnockoutScreen
                screen={{ ...screen, clock: "1:29" }}
                onGiveUp={vi.fn()}
            />,
        );
        expect(closeShop).toHaveBeenCalledOnce();
    });
});
