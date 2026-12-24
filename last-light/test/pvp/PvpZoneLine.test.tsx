// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { useLoading, WorldProvider } from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import {
    PvpZoneLine,
    pvpZoneLine,
    pvpZoneLineSeconds,
} from "../../src/pvp/PvpZoneLine";
import { openDeep, type DeepScene } from "../deep/scene";

//  The HUD's line on crossing into the dark where player damage is on:
//  shown for a few seconds on each crossing, and not while the player stays
//  outside it. The HUD layer
//  lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

//  The meadow is 100 m across, short of the forest edge's dark, so the
//  zone stands in as its west half; test/pvp/zone.test.ts reads the real
//  one.
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x < 0,
    isPastHomeLine: () => true,
}));
//  A claim's light stands in as every x under -30, inside the zone.
vi.mock("../../src/pvp/light", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/pvp/light")>()),
    isInClaimLightAt: (_world: unknown, x: number) => x < -30,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

const inZone: [number, number] = [-20, 0];
const inLight: [number, number] = [-40, 0];
const outside: [number, number] = [20, 0];

/** Steps `deepScene` and hands its events to the page's views. */
function step(deepScene: DeepScene, seconds: number) {
    act(() => {
        deepScene.step(seconds);
        drainEvents(deepScene.world);
    });
}

describe("the PvP zone's line", () => {
    it(
        "shows for a few seconds on each crossing into the zone, and never outside it",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...outside);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <PvpZoneLine />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).toBeNull();

            //  Into the zone: the line, for its seconds.
            moveTo(inZone);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
            step(deepScene, pvpZoneLineSeconds);
            expect(view.queryByText(pvpZoneLine)).toBeNull();

            //  Out and in again: the line once more.
            moveTo(outside);
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).toBeNull();
            moveTo(inZone);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
        },
    );

    it(
        "keeps quiet in a claim's light, where no hit lands, and speaks on leaving it within the crossing's seconds",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...outside);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <PvpZoneLine />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            //  Across into the zone straight into a light: no line.
            moveTo(inLight);
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).toBeNull();
            //  Out of the light 2 s after the crossing: the line, until its
            //  seconds from the crossing, not from leaving the light.
            step(deepScene, 1.8);
            moveTo(inZone);
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
            step(deepScene, pvpZoneLineSeconds - 2 - 0.2 + 0.3);
            expect(view.queryByText(pvpZoneLine)).toBeNull();

            //  Into a light while the line shows: it keeps quiet there.
            moveTo(outside);
            step(deepScene, 0.2);
            moveTo(inZone);
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
            moveTo(inLight);
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).toBeNull();
        },
    );

    it(
        "keeps its seconds for a player who comes back in the zone until the loading screen lifts",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            deepScene.join("ada", ...inZone);
            useLoading.setState({ covered: true });
            onTestFinished(() => useLoading.setState({ covered: false }));
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <PvpZoneLine />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            step(deepScene, 0.2);
            step(deepScene, pvpZoneLineSeconds * 2);
            act(() => useLoading.setState({ covered: false }));
            step(deepScene, 0.2);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
            step(deepScene, pvpZoneLineSeconds - 0.4);
            expect(view.queryByText(pvpZoneLine)).not.toBeNull();
            step(deepScene, 0.4);
            expect(view.queryByText(pvpZoneLine)).toBeNull();
        },
    );
});
