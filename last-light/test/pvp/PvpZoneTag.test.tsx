// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { dealDamage, requireAuthority } from "@spawnite/engine/core";
import { drainEvents, setHeldWorld } from "@spawnite/engine/testing";
import { WeaponId } from "../../src/weapons/arms";
import { CombatMarkHud } from "../../src/pvp/CombatMarkHud";
import { pvpZoneLineSeconds } from "../../src/pvp/PvpZoneLine";
import { PvpZonesView } from "../../src/pvp/PvpZonesView";
import { openDeep, type DeepScene } from "../deep/scene";

//  The HUD's standing tag in the vitals column: while the local player
//  stands where player damage is on, past the crossing line's few seconds,
//  and not outside it, a marked player's own mark HUD speaking there. The
//  HUD layer lives in the canvas; here it draws in place. The zone is a
//  stand-in, every x from `zoneStartX`, as the rule's own cases have it;
//  test/pvp/zone.test.ts reads the real one.
//  A claim's light stands in as every x from `lightStartX`.
const { zoneStartX, lightStartX } = vi.hoisted(() => ({
    zoneStartX: 20,
    lightStartX: 40,
}));
vi.mock("../../src/pvp/light", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/pvp/light")>()),
    isInClaimLightAt: (_world: unknown, x: number) => x >= lightStartX,
}));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= zoneStartX,
    isPastHomeLine: () => true,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 60_000;

/** Steps `deepScene` and hands its events to the page's views. */
function step(deepScene: DeepScene, seconds: number) {
    act(() => {
        deepScene.step(seconds);
        drainEvents(deepScene.world);
    });
}

/** The standing tag's own "PvP zone", apart from the crossing's title at
 *  the top, which names the zone for its few seconds too. */
function queryTag(view: ReturnType<typeof render>) {
    return (
        view
            .queryAllByText("PvP zone")
            .find((each) => !each.closest("[data-place-title]")) ?? null
    );
}

describe("the PvP zone's standing tag", () => {
    it(
        "stands while the player is in the zone, past the crossing line's seconds, and goes on the step out",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", -10, 0);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <PvpZonesView />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const moveTo = (x: number) =>
                act(() => deepScene.moveTo(ada.character, x, 0));
            step(deepScene, 0.2);
            expect(queryTag(view)).toBeNull();

            moveTo(30);
            step(deepScene, 0.2);
            expect(queryTag(view)).not.toBeNull();
            expect(view.getByText("Players can fight you")).toBeTruthy();
            step(deepScene, pvpZoneLineSeconds + 2);
            expect(queryTag(view)).not.toBeNull();

            //  In a claim's light, where no hit lands: the tag says so.
            moveTo(45);
            step(deepScene, 0.2);
            expect(queryTag(view)).not.toBeNull();
            expect(view.getByText("Safe in this light")).toBeTruthy();
            expect(view.queryByText("Players can fight you")).toBeNull();
            moveTo(30);
            step(deepScene, 0.2);
            expect(view.getByText("Players can fight you")).toBeTruthy();

            moveTo(-10);
            step(deepScene, 0.2);
            expect(queryTag(view)).toBeNull();

            //  A world made in PvP mode names the zone as every world does.
            setHeldWorld(deepScene.world, { settings: { mode: "pvp" } });
            moveTo(30);
            step(deepScene, 0.2);
            expect(queryTag(view)).not.toBeNull();
            expect(view.queryByText("PvP world")).toBeNull();
        },
    );

    it(
        "leaves a marked player outside the zone to the mark's own HUD",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            //  The local player is the first to join: Ada.
            const ada = deepScene.join("ada", 30, 0);
            const bo = deepScene.join("bo", 36, 0);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <PvpZonesView />
                    <CombatMarkHud />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            dealDamage(requireAuthority(deepScene.world), bo.character, {
                amount: 20,
                source: ada.character,
                weapon: WeaponId.Revolver,
            });
            step(deepScene, 1);
            expect(queryTag(view)).not.toBeNull();
            act(() => deepScene.moveTo(ada.character, -10, 0));
            step(deepScene, 0.2);
            expect(view.getByText(/^Marked/)).toBeTruthy();
            expect(queryTag(view)).toBeNull();
        },
    );
});
