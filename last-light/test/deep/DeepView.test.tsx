// @vitest-environment jsdom
import { act, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { dealDamage, requireAuthority } from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { DeepView } from "../../src/deep/DeepView";
import { Material } from "../../src/gathering/resources";
import { HealItem, readHealInUse } from "../../src/deep/heals";
import { openDeep, type DeepScene } from "./scene";

//  The knocked-out screen on the player's own page: where and when the
//  player stands again, the rescuer's press, and the bag this knockout
//  dropped, never an older one. The HUD layer lives in the
//  canvas; here it draws in place, and the canvas's frame draws nothing.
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
    Views: ({ children }: { children?: ReactNode }) => <>{children}</>,
    InCanvas: () => null,
    Tap: () => null,
}));

let unmount: (() => void) | undefined;
afterEach(() => {
    unmount?.();
    unmount = undefined;
});

const timeout = 60_000;

/** Takes the whole health of `deepScene`'s player `character`. */
function knockOut(
    deepScene: DeepScene,
    character: Parameters<typeof dealDamage>[1],
) {
    dealDamage(requireAuthority(deepScene.world), character, { amount: 100 });
    deepScene.step(0.1);
}

function mountView(deepScene: DeepScene) {
    const view = render(
        <WorldProvider world={deepScene.world}>
            <DeepView />
        </WorldProvider>,
    );
    unmount = view.unmount;
    return view;
}

it(
    "names the place, the rescue and the bag the knockout dropped",
    async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        addItem(requireAuthority(deepScene.world), character, {
            item: Material.Sulfur,
            count: 5,
        });
        const view = mountView(deepScene);
        act(() => knockOut(deepScene, character));
        //  The screen's headline, and the status block's own line.
        const screen = view.container.querySelector(
            '[aria-label="Knocked out"]:not([role])',
        );
        expect(
            screen && within(screen as HTMLElement).getByText("Knocked out"),
        ).toBeTruthy();
        expect(view.getByRole("status", { name: "Knocked out" })).toBeTruthy();
        expect(view.getByText("Back where newcomers start")).toBeTruthy();
        expect(view.getByText(/^\d:\d\d$/)).toBeTruthy();
        expect(
            view.getByText("A friend beside you can get you up"),
        ).toBeTruthy();
        expect(view.getByRole("button", { name: "Give up" })).toBeTruthy();
        expect(
            view.getByText(
                "Your cargo lies in a bag where you fell, for 10 more minutes",
            ),
        ).toBeTruthy();
    },
    timeout,
);

it(
    "names no bag for an empty-handed fall where an older bag still lies",
    async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", 1, 0);
        addItem(requireAuthority(deepScene.world), character, {
            item: Material.Sulfur,
            count: 5,
        });
        knockOut(deepScene, character);
        deepScene.ask(bo.player, "revive");
        //  A moment on, empty-handed, at the same spot.
        deepScene.step(1);
        const view = mountView(deepScene);
        act(() => knockOut(deepScene, character));
        expect(view.getByText("Back where newcomers start")).toBeTruthy();
        expect(view.queryByText(/^Your cargo lies in a bag/)).toBeNull();
    },
    timeout,
);

it(
    "hatches on the bar what the heal in use gives back, never past the full bar",
    async () => {
        const deepScene = await openDeep();
        const { character, player } = deepScene.join("ada", 0, 0);
        const authority = requireAuthority(deepScene.world);
        addItem(authority, character, { item: HealItem.Bandage, count: 2 });
        dealDamage(authority, character, { amount: 20 });
        const view = mountView(deepScene);
        expect(view.container.querySelector(".ll-coming-health")).toBe(null);
        act(() => {
            deepScene.ask(player, "bandage");
            deepScene.step(0.5);
        });
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
        const coming =
            view.container.querySelector<HTMLElement>(".ll-coming-health");
        expect(coming?.style.left).toBe("80%");
        expect(coming?.style.width).toBe("20%");
    },
    timeout,
);

it(
    "hatches a second bandage's net gain: its 35 less the first's rest its finish ends",
    async () => {
        const deepScene = await openDeep();
        const { character, player } = deepScene.join("ada", 0, 0);
        const authority = requireAuthority(deepScene.world);
        addItem(authority, character, { item: HealItem.Bandage, count: 2 });
        dealDamage(authority, character, { amount: 80 });
        const view = mountView(deepScene);
        act(() => {
            deepScene.ask(player, "bandage");
            //  Finished at 2.5 s, then the shared cooldown's 4 s.
            deepScene.step(2.45 + 4.1);
            deepScene.ask(player, "bandage");
            deepScene.step(0.5);
        });
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
        const coming =
            view.container.querySelector<HTMLElement>(".ll-coming-health");
        //  The first's 25 over 10 s from 2.5 s ends at 12.5 s, and the
        //  second's finish at about 9.15 s ends its last 3.35 s, 8.4.
        expect(Number.parseFloat(coming?.style.width ?? "")).toBeCloseTo(
            35 - 8.4,
            0,
        );
    },
    timeout,
);

it(
    "hatches nothing for a second bandage where the first's rest already fills the bar",
    async () => {
        const deepScene = await openDeep();
        const { character, player } = deepScene.join("ada", 0, 0);
        const authority = requireAuthority(deepScene.world);
        addItem(authority, character, { item: HealItem.Bandage, count: 2 });
        dealDamage(authority, character, { amount: 30 });
        const view = mountView(deepScene);
        act(() => {
            deepScene.ask(player, "bandage");
            deepScene.step(2.45 + 4.1);
            deepScene.ask(player, "bandage");
            deepScene.step(0.5);
        });
        //  About 91 health and about 13 still to come from the first: the
        //  bar fills with the second or without it.
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
        expect(view.container.querySelector(".ll-coming-health")).toBe(null);
    },
    timeout,
);

it(
    "says the light's healing in the status block, as a word and a rate, only while it heals",
    async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        deepScene.plant(0, 0, "ada");
        const view = mountView(deepScene);
        expect(view.queryByText("Healing")).toBeNull();
        act(() => {
            dealDamage(requireAuthority(deepScene.world), character, {
                amount: 40,
            });
            deepScene.step(0.1);
        });
        const line = view.getByRole("status", { name: "Healing, +2 a second" });
        expect(within(line).getByText("Healing")).toBeTruthy();
        expect(within(line).getByText("+2/s")).toBeTruthy();
        expect(view.queryByText(/Healing in the light/)).toBeNull();
    },
    timeout,
);

it(
    "says the player is knocked out in the status block, in the danger's words, while down",
    async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        const view = mountView(deepScene);
        expect(view.queryByRole("status", { name: "Knocked out" })).toBeNull();
        act(() => knockOut(deepScene, character));
        expect(view.getByRole("status", { name: "Knocked out" })).toBeTruthy();
    },
    timeout,
);
