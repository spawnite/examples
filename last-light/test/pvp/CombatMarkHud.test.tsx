// @vitest-environment jsdom
import { act, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { dealDamage, requireAuthority } from "@spawnite/engine/core";
import { drainEvents } from "@spawnite/engine/testing";
import { WeaponId } from "../../src/weapons/arms";
import { formatClock } from "../../src/hud/clock";
import { CombatMarkHud } from "../../src/pvp/CombatMarkHud";
import { TopPlace, TopRow } from "../../src/hud/topSlots";
import { combatMarkSeconds } from "../../src/pvp/mark";
import { openDeep, type DeepScene } from "../deep/scene";

//  The combat mark on the player's page: the timer shows while the local
//  player is marked and goes as the mark clears. The HUD layer lives in
//  the canvas; here it draws in place. The wedge is a stand-in, every x
//  from `wedgeStartX`, as the rule's own cases have it.
const { wedgeStartX } = vi.hoisted(() => ({ wedgeStartX: 20 }));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= wedgeStartX,
    isPastHomeLine: () => true,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 60_000;

//  The mark's rule, which the lesson line teaches once and the tag leaves
//  out.
const markLine = "No light takes you in until it clears";

/** Steps `deepScene` and hands its events to the page's views. */
function step(deepScene: DeepScene, seconds: number) {
    act(() => {
        deepScene.step(seconds);
        drainEvents(deepScene.world);
    });
}

describe("the combat mark's timer", () => {
    it("reads whole seconds up, as m:ss", () => {
        expect(formatClock(120)).toBe("2:00");
        expect(formatClock(61.2)).toBe("1:02");
        expect(formatClock(-1)).toBe("0:00");
    });

    it(
        "shows as a small tag in the bar's side while the local player is marked, and goes as the mark clears",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            //  The local player is the first to join: Ada.
            const ada = deepScene.join("ada", 30, 0);
            const bo = deepScene.join("bo", 36, 0);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <TopRow
                        place={TopPlace.Side}
                        className="side"
                        label="The bar's side"
                    />
                    <CombatMarkHud />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            expect(view.queryByText(/^Marked/)).toBeNull();
            dealDamage(requireAuthority(deepScene.world), bo.character, {
                amount: 20,
                source: ada.character,
                weapon: WeaponId.Revolver,
            });
            step(deepScene, 1);
            //  A state that lasts, so a tag with its clock beside the
            //  Deep's depth, not a line of the news row.
            expect(
                within(view.getByLabelText("The bar's side")).getByRole(
                    "status",
                    { name: "Your combat mark" },
                ).textContent,
            ).toMatch(/^Marked 0:(29|30)$/);
            expect(view.queryByText(markLine)).toBeNull();
            step(deepScene, combatMarkSeconds);
            expect(view.queryByText(/^Marked/)).toBeNull();
        },
    );

    it("shows on the player hit as on the dealer", { timeout }, async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 30, 0);
        const bo = deepScene.join("bo", 36, 0);
        const view = render(
            <WorldProvider world={deepScene.world}>
                <CombatMarkHud />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        //  Bo's hit on Ada, the local player.
        dealDamage(requireAuthority(deepScene.world), ada.character, {
            amount: 20,
            source: bo.character,
            weapon: WeaponId.Revolver,
        });
        step(deepScene, 1);
        expect(view.getByText(/^Marked 0:(29|30)$/)).toBeTruthy();
    });
});
