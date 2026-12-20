// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, onTestFinished, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import type { Entity } from "@spawnite/engine/core";
import {
    OpenCardFlag,
    OpenCardKind,
    readCardFlag,
    setCardOpen,
    useOpenCards,
} from "../../src/hud/openCard";
import { useLanternPanel } from "../../src/lantern/LanternPanel";
import { useMapScreen } from "../../src/map/MapScreen";
import { useGroupPanel } from "../../src/group/GroupPanel";
import { Notice } from "../../src/hud/Notice";
import { ActionHints } from "../../src/hud/ActionHints";
import { WorldProvider } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { useInventoryWindow } from "@spawnite/engine/inventory";
import { nodeGathers } from "../../src/gathering/resources";
import { SwingNodePrompt } from "../../src/gathering/SwingNodePrompt";
import type { PlacedSite } from "../../src/gathering/forestSites";
import { MaterialFeed } from "../../src/hud/MaterialFeed";
import { StarterObjectives } from "../../src/hud/StarterObjectives";

//  The engine's Hud and Panel draw through a screen layer a game's test
//  cannot mount, so they draw in place, each Panel keeping its class.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({
        children,
        className,
    }: {
        children?: ReactNode;
        className?: string;
    }) => <div className={className}>{children}</div>,
    InteractPrompt: ({
        children,
        className,
    }: {
        children?: ReactNode;
        className?: string;
    }) => (
        <div className={className} data-testid="swing-prompt">
            {children}
        </div>
    ),
}));
//  A tracker with one step, so the real one draws its panel.
vi.mock("../../src/hud/starterChain", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/starterChain")>()),
    readStarterObjectives: () => [
        {
            key: "first",
            title: "The first night",
            steps: [{ key: "step", label: "Gather wood", isComplete: false }],
        },
    ],
}));

/** A site whose tool a player swings. */
const swingSite = {
    id: "tree",
    kind: (Object.keys(nodeGathers) as (keyof typeof nodeGathers)[]).find(
        (kind) => nodeGathers[kind].tool !== null,
    ),
    x: 0,
    y: 0,
    z: 0,
} as PlacedSite;

//  The one flag an open card sets: the strongest open card stands on the
//  page's root, and the stylesheet hides what competes with it there.

afterEach(() => {
    useOpenCards.setState({ open: {} });
    useLanternPanel.setState({ lantern: null, inReach: null });
    useMapScreen.setState({ isOpen: false });
    useGroupPanel.setState({ isOpen: false });
});

/** Mounts the game's stylesheet's rules for the flag, without its import
 *  of the house sheet, which jsdom cannot follow, and answers them. */
function mountFlagRules(): CSSStyleRule[] {
    const sheet = readFileSync(
        fileURLToPath(new URL("../../src/styles.css", import.meta.url)),
        "utf8",
    );
    const rules = sheet.slice(sheet.indexOf("/*  The open-card flag"));
    const style = document.createElement("style");
    style.textContent = rules;
    document.head.append(style);
    onTestFinished(() => style.remove());
    //  A media rule's rules too, read as matching.
    const flatten = (list: CSSRuleList): CSSStyleRule[] =>
        [...list].flatMap((rule) =>
            rule instanceof CSSStyleRule
                ? [rule]
                : "cssRules" in rule
                  ? flatten(rule.cssRules as CSSRuleList)
                  : [],
        );
    return style.sheet ? flatten(style.sheet.cssRules) : [];
}

describe("the open-card flag", () => {
    it("takes the strongest open card", () => {
        expect(readCardFlag({})).toBeNull();
        expect(
            readCardFlag({
                group: OpenCardKind.Card,
                bench: OpenCardKind.Station,
            }),
        ).toBe(OpenCardKind.Station);
        expect(
            readCardFlag({
                bench: OpenCardKind.Station,
                night: OpenCardKind.Lost,
            }),
        ).toBe(OpenCardKind.Lost);
    });

    it("blurs the world behind the window Tab opens from a layer over the canvas, and filters no canvas behind any card, whose faded sides draw a bright line round the screen", () => {
        const rules = mountFlagRules();
        const view = render(
            <>
                <OpenCardFlag />
                <div data-game-name="last-light">
                    <canvas data-testid="canvas" />
                </div>
            </>,
        );
        onTestFinished(view.unmount);
        const canvas = view.getByTestId("canvas");
        const layers = [canvas, canvas.parentElement as Element];
        const readFilters = () =>
            rules.filter(
                (rule) =>
                    rule.style.getPropertyValue("filter") !== "" &&
                    layers.some((each) => each.matches(rule.selectorText)),
            );
        const readBackdrops = () =>
            rules.filter((rule) => {
                //  A media rule's may not hold on the player's screen.
                if (rule.parentRule) return false;
                const [host, layer] = rule.selectorText.split("::");
                return (
                    layer !== undefined &&
                    /blur/.test(
                        rule.style.getPropertyValue("backdrop-filter"),
                    ) &&
                    //  Without content the layer is no box at all.
                    /^["']/.test(rule.style.getPropertyValue("content")) &&
                    rule.style.getPropertyValue("position") === "absolute" &&
                    rule.style.getPropertyValue("inset") === "0px" &&
                    rule.style.getPropertyValue("pointer-events") === "none" &&
                    layers.some((each) => each.matches(host))
                );
            });
        expect(readFilters()).toEqual([]);
        expect(readBackdrops()).toEqual([]);
        //  The window the engine's inventory key, Tab, opens.
        act(() => useInventoryWindow.setState({ isOpen: true }));
        expect(document.documentElement.dataset.llCard).toBe("station");
        expect(readFilters()).toEqual([]);
        expect(readBackdrops()).toHaveLength(1);
        act(() => useInventoryWindow.setState({ isOpen: false }));
        for (const kind of Object.values(OpenCardKind)) {
            act(() => setCardOpen("bench", kind));
            expect(readFilters()).toEqual([]);
        }
        act(() => setCardOpen("bench", null));
        expect(readBackdrops()).toEqual([]);
    });

    it("hides the prompts that compete with an open card, keeping the revive key, the windows and the knockout screen behind a station, and the live HUD behind the night's result but an open dialog", ({
        createTestWorld,
    }) => {
        mountFlagRules();
        //  The revive key binds the characters plugin's jump.
        const { world } = createTestWorld({ plugins: [characters()] });
        const view = render(
            <WorldProvider world={world}>
                <OpenCardFlag />
                <Notice title="Saved">The chest holds it.</Notice>
                <ActionHints
                    isKeptOverCard
                    hints={[
                        { label: "Revive Bea", input: characters.inputs.jump },
                    ]}
                />
                <ActionHints
                    hints={[
                        {
                            label: "Light the lamp",
                            input: characters.inputs.jump,
                        },
                    ]}
                />
                <MaterialFeed />
                <StarterObjectives />
                <SwingNodePrompt
                    site={swingSite}
                    entity={spawn(requireAuthority(world), {})}
                />
                {/*  The engine's own layers: a window or a modal stands
                    in the HUD layer, the knockout screen in the screen
                    layer. */}
                <div data-hud-layer="">
                    <div data-testid="window" />
                    <dialog open data-testid="menu" />
                </div>
                <div data-screen-layer="">
                    <div data-testid="knockout" />
                </div>
                {/*  The engine's corner row, the menu's button, set
                    outside both layers. */}
                <div data-corner-row="">
                    <div data-testid="corner" />
                </div>
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        //  The visibility the nearest element a rule sets it on gives,
        //  as the property inherits; a media rule is read as matching.
        const readRules = (rules: CSSRuleList): CSSStyleRule[] =>
            [...rules].flatMap((rule) =>
                rule instanceof CSSStyleRule
                    ? [rule]
                    : rule instanceof CSSMediaRule
                      ? readRules(rule.cssRules)
                      : [],
            );
        const isHidden = (element: Element) => {
            const rules = [...document.styleSheets].flatMap((sheet) =>
                readRules(sheet.cssRules),
            );
            for (
                let node: Element | null = element;
                node;
                node = node.parentElement
            ) {
                const each = node;
                const set = rules.filter(
                    (rule) =>
                        rule.style.visibility !== "" &&
                        each.matches(rule.selectorText),
                );
                const last = set.at(-1);
                if (last) return last.style.visibility === "hidden";
            }
            return false;
        };
        const toast = view.getByRole("status");
        const revive = view.getByText("Revive Bea");
        const competing = [
            toast,
            view.getByText("Light the lamp"),
            view.getByLabelText("Taken"),
            view.getByText("Gather wood"),
            view.getByTestId("swing-prompt"),
        ];
        for (const each of competing) expect(isHidden(each)).toBe(false);
        for (const kind of [
            OpenCardKind.Station,
            OpenCardKind.Held,
            OpenCardKind.Lost,
        ]) {
            act(() => setCardOpen("bench", kind));
            expect(document.documentElement.dataset.llCard).toBe(kind);
            for (const each of competing) expect(isHidden(each)).toBe(true);
            expect(isHidden(revive)).toBe(false);
            expect(isHidden(view.getByTestId("menu"))).toBe(false);
            //  The result card yields to a window and to the knockout
            //  screen, so behind it the live HUD hides whole.
            const isResult = kind !== OpenCardKind.Station;
            for (const layer of ["window", "knockout", "corner"])
                expect(isHidden(view.getByTestId(layer))).toBe(isResult);
        }
        act(() => setCardOpen("bench", null));
        expect(document.documentElement.dataset.llCard).toBeUndefined();
        expect(isHidden(toast)).toBe(false);
    });

    it("sets itself for the lantern's window, the group's and the map, which predate it", () => {
        const view = render(<OpenCardFlag />);
        onTestFinished(view.unmount);
        act(() =>
            useLanternPanel.setState({ lantern: {} as unknown as Entity }),
        );
        expect(document.documentElement.dataset.llCard).toBe("station");
        act(() => useLanternPanel.setState({ lantern: null }));
        expect(document.documentElement.dataset.llCard).toBeUndefined();
        //  The map hides the world whole, so it blurs nothing behind it.
        act(() => useMapScreen.setState({ isOpen: true }));
        expect(document.documentElement.dataset.llCard).toBe("card");
        act(() => useMapScreen.setState({ isOpen: false }));
        act(() => useGroupPanel.setState({ isOpen: true }));
        expect(document.documentElement.dataset.llCard).toBe("station");
        act(() => useGroupPanel.setState({ isOpen: false }));
        expect(document.documentElement.dataset.llCard).toBeUndefined();
        act(() => useInventoryWindow.setState({ isOpen: true }));
        onTestFinished(() => useInventoryWindow.setState({ isOpen: false }));
        expect(document.documentElement.dataset.llCard).toBe("station");
    });
});
