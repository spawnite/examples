// @vitest-environment jsdom
import { act, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { WorldProvider } from "@spawnite/engine";
import { createQuery, requireAuthority, setTrait } from "@spawnite/engine/core";
import { drainEvents } from "@spawnite/engine/testing";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPanel, useLanternPanel } from "../../src/lantern/LanternPanel";
import { InventoryPane } from "../../src/inventory/InventoryPane";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openNight, type NightScene } from "../night/scene";
import { setTestGroup } from "../group/fixtures";
import { addItem } from "@spawnite/engine/inventory";
import { BenchItem } from "../../src/lantern/bench";
import { Material } from "../../src/gathering/resources";
import { joinKeeper } from "../join";

//  The hints at a lantern, on its keeper's page; the home's window is
//  LanternWindow.test.tsx. The HUD layer and the window live in the canvas;
//  here they draw in place.
//  The reach watch steps on the canvas's frames, which jsdom has none of:
//  each test sets what is in reach itself.
vi.mock("@react-three/fiber", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/fiber")>()),
    useFrame: () => undefined,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    //  The prompts stand inside the canvas; the page has none here.
    InCanvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
    InteractPrompt: ({
        prompt,
        children,
    }: {
        prompt?: string;
        children?: ReactNode;
    }) =>
        children ? (
            <span role="note" aria-label="Prompt">
                {children}
            </span>
        ) : prompt ? (
            <span>{prompt}</span>
        ) : null,
    Window: ({ open, children }: { open: boolean; children?: ReactNode }) =>
        open ? <div>{children}</div> : null,
    //  The bank's cell drops through the dragAndDrop plugin a <Game>
    //  mounts, which this page has none of.
    DropTarget: ({ children }: { children?: ReactNode }) => (
        <div>{children}</div>
    ),
}));

/** The key caps a prompt shows, in order. */
const readKeys = (prompt: HTMLElement) =>
    [...prompt.querySelectorAll("kbd")].map((key) => key.textContent);

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

const nightStart = cycleSeconds - nightSeconds;
const lanterns = createQuery(LanternTrait);

/** Steps `night` and hands its events to the page's views. */
function step(night: NightScene, seconds: number) {
    act(() => {
        night.step(seconds);
        drainEvents(night.world);
    });
}

describe("the hints at the lantern", () => {
    it(
        "name the lantern's own key alone, since crafting is at a table and a bandage is made anywhere on the bag's key",
        { timeout },
        async () => {
            const night = await openNight({ second: nightStart - 600 });
            const home = night.world.queryFirst(lanterns);
            if (!home?.has(LanternTrait)) throw new Error("No lantern.");
            setTrait(requireAuthority(night.world), home, LanternTrait, {
                planter: "ada",
            });
            setTestGroup(night.world, home, {
                level: 1,
                leader: "ada",
                members: ["ada"],
                //  Its first bell not rung, so its first night leads.
                hasRung: false,
            });
            //  A keeper with a whole character, as the first hour's card
            //  reads one.
            const { character } = joinKeeper(night.world, {
                name: "ada",
                position: new Vector3(1, 0, 0),
            });
            step(night, 1 / 60);
            //  The first night's tree felled, its bandages not made: the
            //  bandages lead.
            addItem(requireAuthority(night.world), character, {
                item: Material.Wood,
                count: 24,
            });
            onTestFinished(() => useLanternPanel.setState({ inReach: null }));
            const view = render(
                <WorldProvider world={night.world}>
                    <LanternPanel />
                    <InventoryPane />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useLanternPanel.setState({ inReach: home }));
            step(night, 0.6);
            //  The lantern makes nothing: its prompt names its own key.
            const prompt = view.getByRole("note", { name: "Prompt" });
            expect(readKeys(prompt)).toEqual(["E"]);
            expect(prompt).not.toHaveTextContent(/Craft|Make/);
            //  Tab's window holds crafting, the bandage open anywhere.
            const recipes = view.getByRole("group", { name: "Recipes" });
            expect(
                within(recipes).getByRole("button", { name: "Bandage" }),
            ).toBeTruthy();
            addItem(requireAuthority(night.world), character, {
                item: BenchItem.Bandage,
                count: 2,
            });
            step(night, 0.6);
            expect(
                readKeys(view.getByRole("note", { name: "Prompt" })),
            ).toEqual(["E"]);
        },
    );
});
