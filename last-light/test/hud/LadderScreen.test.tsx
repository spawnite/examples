// @vitest-environment jsdom
import { EmberSource } from "../../src/gathering/materials";
import { act, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { Vector3 } from "three";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { trackMovementKeys, useMenu, WorldProvider } from "@spawnite/engine";
import {
    addTrait,
    characterInputs,
    DownedTrait,
    hasTrait,
    readLocalCharacter,
    readPlayerId,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
    type PredictedEntity,
} from "@spawnite/engine/core";
import { drainEvents, readHeldInput } from "@spawnite/engine/testing";
import { HealItem, HealUseTrait, readNoHealUse } from "../../src/deep/heals";
import { addToPurse } from "../../src/gathering/purse";
import { useGroupPanel } from "../../src/group/GroupPanel";
import {
    countGiftColumns,
    LadderScreen,
    useLadderScreen,
} from "../../src/hud/LadderScreen";
import { OpenCardFlag, useOpenCards } from "../../src/hud/openCard";
import { useLanternPanel } from "../../src/lantern/LanternPanel";
import { useMapScreen } from "../../src/map/MapScreen";
import { usePlantTool } from "../../src/lantern/toolStore";
import { PlantTool } from "../../src/lantern/PlantTool";
import { readRiseCost } from "../../src/lantern/ladder";
import { Material } from "../../src/gathering/resources";
import { night as nightPlugin } from "../../src/night/night.plugin";
import type { LanternLevel } from "../../src/lantern/lantern";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The lantern's levels on a page: U opens and closes the screen, A and D
//  and a click open another level, and no key walks the character while
//  it stands.

//  The modal and the Escape menu's row live outside jsdom's reach; the
//  screen draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    MenuItem: () => null,
    InCanvas: () => null,
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Modal: ({ open, children }: { open: boolean; children?: ReactNode }) =>
        open ? <div>{children}</div> : null,
}));

afterEach(() => {
    useLadderScreen.setState({ isOpen: false, level: null });
    useMapScreen.setState({ isOpen: false, showsClaims: false });
    useGroupPanel.setState({ isOpen: false });
    useLanternPanel.setState({ lantern: null, inReach: null });
    usePlantTool.setState({ isHolding: false });
});

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 60_000;

/** Ada's page, her home at `level` or no home for 0, a party of hers with
 *  none for `isParty`, with `embers` in her purse, put in her lantern for
 *  `isPutIn`, and another home of a stranger at level 9. */
async function openPage({
    level = 4,
    isParty = false,
    embers = 0,
    isPutIn = false,
}: {
    level?: LanternLevel | 0;
    isParty?: boolean;
    embers?: number;
    isPutIn?: boolean;
} = {}) {
    const night = await openNight({ second: 300 });
    const { world } = night;
    const { player } = joinKeeper(world, {
        name: "ada",
        position: new Vector3(3, 0, 0),
    });
    const leader = readPlayerId(player);
    let home: Entity | null = null;
    let stranger: Entity | null = null;
    act(() => {
        stranger = spawnTestLantern(world, {
            position: [400, 0, 0],
            level: 9,
            leader: "ben",
        });
        if (isParty) spawnTestGroup(world, { members: [leader, "cy"], leader });
        if (level !== 0) home = spawnTestLantern(world, { level, leader });
        night.step(1 / 60);
        if (embers > 0) addToPurse(requireAuthority(world), player, embers);
        night.step(1 / 60);
        if (isPutIn && home)
            writeCommand(requireAuthority(world), player, {
                command: nightPlugin.commands.putIn,
                payload: {
                    lantern: home,
                    material: Material.Ember,
                    count: embers,
                    from: EmberSource.Any,
                },
            });
        night.step(1 / 60);
        drainEvents(world);
    });
    const stopKeys = trackMovementKeys(window, world);
    const view = render(
        <WorldProvider world={world}>
            <OpenCardFlag />
            <LadderScreen />
        </WorldProvider>,
    );
    onTestFinished(() => {
        view.unmount();
        stopKeys();
    });
    return {
        ...view,
        night,
        home: home as Entity | null,
        stranger: stranger as Entity | null,
    };
}

const hold = (code: string) =>
    act(() => {
        fireEvent.keyDown(document.body, { code, key: code });
    });

const release = (code: string) =>
    act(() => {
        fireEvent.keyUp(document.body, { code, key: code });
    });

function press(code: string, init: KeyboardEventInit = {}) {
    act(() => {
        fireEvent.keyDown(document.body, { code, key: code, ...init });
        fireEvent.keyUp(document.body, { code, key: code });
    });
}

const readTitle = () =>
    document.querySelector(".ll-ladder-title")?.textContent ?? null;

describe("the lantern's levels", () => {
    it("opens on the next level and closes on U", { timeout }, async () => {
        const view = await openPage({ level: 4, embers: 30, isPutIn: true });
        expect(readTitle()).toBeNull();
        press("KeyU");
        expect(readTitle()).toBe("To reach level 5");
        //  The counts are what her lantern's window shows put in.
        view.getByText("Put in / needed");
        expect(Object.keys(useOpenCards.getState().open)).toContain("ladder");
        const needed = readRiseCost(5).ember ?? 0;
        const [embers] = within(view.container).getAllByRole("listitem");
        expect(embers.getAttribute("aria-label")).toBe(
            `Embers, 30 put in of ${needed}, ${needed - 30} short`,
        );
        //  Its bar fills as far as the count goes.
        expect(
            embers.querySelector<HTMLElement>(".ll-cost-fill")?.style.width,
        ).toBe(`${(30 / needed) * 100}%`);
        //  Only her own home: the stranger's level 9 is nowhere "here".
        const here = view.getByText("You are here");
        expect(here.closest(".ll-rung")?.textContent).toContain("4");
        press("KeyU");
        expect(readTitle()).toBeNull();
    });

    it(
        "steps with A and D and the arrows, stops at the ends and goes back on Space",
        { timeout },
        async () => {
            await openPage({ level: 1 });
            press("KeyU");
            expect(readTitle()).toBe("To reach level 2");
            press("KeyD");
            press("ArrowRight");
            expect(readTitle()).toBe("To reach level 4");
            press("Space");
            expect(readTitle()).toBe("To reach level 2");
            press("KeyA");
            press("ArrowLeft");
            press("KeyA");
            expect(readTitle()).toBe("Level 1 reached");
            for (let n = 0; n < 20; n++) press("KeyD");
            expect(readTitle()).toBe("To reach level 12");
            //  A browser's shortcut is the browser's.
            press("KeyA", { ctrlKey: true });
            expect(readTitle()).toBe("To reach level 12");
        },
    );

    it("walks nobody while it stands", { timeout }, async () => {
        const { night } = await openPage();
        const readMove = () => {
            const { x, y } = readHeldInput(night.world, characterInputs.move);
            return [x, y];
        };
        hold("KeyD");
        expect(readMove()).not.toEqual([0, 0]);
        press("KeyU");
        expect(readMove()).toEqual([0, 0]);
        for (const code of ["KeyW", "KeyA", "KeyD", "ArrowUp"]) {
            hold(code);
            expect(readMove(), code).toEqual([0, 0]);
            release(code);
        }
        press("KeyU");
        hold("KeyD");
        expect(readMove()).not.toEqual([0, 0]);
        release("KeyD");
    });

    it(
        "leaves Space to a button the player tabbed to, and goes back on it from the open level's own",
        { timeout },
        async () => {
            const view = await openPage({ level: 4 });
            press("KeyU");
            const pressOn = (button: HTMLElement) => {
                button.focus();
                let isTaken = false;
                act(() => {
                    isTaken = !fireEvent.keyDown(button, { code: "Space" });
                    fireEvent.keyUp(button, { code: "Space" });
                });
                return isTaken;
            };
            press("KeyD");
            expect(readTitle()).toBe("To reach level 6");
            //  A button keeps its own Space, the open level's aside.
            expect(pressOn(view.getByRole("button", { name: /Close/ }))).toBe(
                false,
            );
            expect(readTitle()).toBe("To reach level 6");
            expect(
                pressOn(view.getByRole("button", { name: /^Level 9/ })),
            ).toBe(false);
            expect(readTitle()).toBe("To reach level 6");
            expect(
                pressOn(view.getByRole("button", { name: /^Level 6/ })),
            ).toBe(true);
            expect(readTitle()).toBe("To reach level 5");
        },
    );

    it(
        "names each level's place and the open one on its button",
        { timeout },
        async () => {
            const view = await openPage({ level: 4 });
            press("KeyU");
            const names = () =>
                view
                    .getAllByRole("button", { name: /^Level \d/ })
                    .map((button) => button.getAttribute("aria-label"));
            expect(names().slice(2, 7)).toEqual([
                "Level 3, reached",
                "Level 4, you are here",
                "Level 5, next, open",
                "Level 6, later",
                "Level 7, later",
            ]);
            fireEvent.click(view.getByRole("button", { name: /^Level 10/ }));
            expect(names()[9]).toBe("Level 10, later, open");
            expect(names()[4]).toBe("Level 5, next");
        },
    );

    it(
        "opens the level a click names, a later one with no put-in count",
        { timeout },
        async () => {
            const view = await openPage({ level: 4, embers: 30 });
            press("KeyU");
            fireEvent.click(view.getByRole("button", { name: /^Level 10/ }));
            expect(readTitle()).toBe("To reach level 10");
            expect(document.querySelector(".ll-cost-needed")).toBeNull();
            expect(document.querySelector(".ll-cost-short")).toBeNull();
            expect(view.queryByText("Put in / needed")).toBeNull();
            expect(document.querySelector(".ll-cost-bar")).toBeNull();
            expect(document.body.textContent).not.toContain("after level");
            const panel = () => document.querySelector(".ll-ladder-panel");
            expect(panel()?.classList).toContain("ll-ladder-locked");
            fireEvent.click(
                view.getByRole("button", { name: /Back to level 5/ }),
            );
            expect(readTitle()).toBe("To reach level 5");
            expect(panel()?.classList).not.toContain("ll-ladder-locked");
        },
    );

    it.each([false, true])(
        "shows a player with no home the track, and that a home starts with planting (in a party: %s)",
        { timeout },
        async (isParty) => {
            const view = await openPage({ level: 0, isParty, embers: 30 });
            press("KeyU");
            expect(readTitle()).toBe("To reach level 1");
            expect(
                view.getAllByRole("button", { name: /^Level \d/ }),
            ).toHaveLength(12);
            expect(view.queryByText("You are here")).toBeNull();
            expect(document.body.textContent).toContain(
                "A home starts with planting a lantern",
            );
            for (let n = 0; n < 11; n++) {
                expect(document.querySelector(".ll-cost-needed")).toBeNull();
                press("KeyD");
            }
        },
    );

    it(
        "takes the lantern out on L for a player with no home",
        { timeout },
        async () => {
            const view = await openPage({ level: 0 });
            render(
                <WorldProvider world={view.night.world}>
                    <PlantTool />
                </WorldProvider>,
            );
            press("KeyU");
            //  L is the open level's own action, so it waits for that one.
            press("KeyD");
            press("KeyL");
            expect(readTitle()).toBe("To reach level 2");
            expect(usePlantTool.getState().isHolding).toBe(false);
            press("Space");
            press("KeyL");
            expect(readTitle()).toBeNull();
            expect(usePlantTool.getState().isHolding).toBe(true);
            //  Out already, it stays out.
            press("KeyU");
            press("KeyL");
            expect(readTitle()).toBeNull();
            expect(usePlantTool.getState().isHolding).toBe(true);
            //  A heal keeps the hands.
            const heal = (isHealing: boolean) =>
                act(() => {
                    const character = readLocalCharacter(view.night.world) as
                        PredictedEntity | undefined;
                    const use = isHealing
                        ? {
                              ...readNoHealUse(),
                              item: HealItem.Bandage,
                              secondsLeft: 2,
                          }
                        : readNoHealUse();
                    const authority = requireAuthority(view.night.world);
                    if (character && hasTrait(character, HealUseTrait))
                        setTrait(authority, character, HealUseTrait, use);
                    else if (character)
                        addTrait(authority, character, HealUseTrait, use);
                    usePlantTool.setState({ isHolding: false });
                    view.night.step(1 / 60);
                    drainEvents(view.night.world);
                });
            const readRefusal = () => view.queryByText("Not while you heal");
            heal(true);
            press("KeyU");
            expect(readRefusal()).toBeNull();
            press("KeyL");
            expect(usePlantTool.getState().isHolding).toBe(false);
            //  The screen stays, and says why until the heal ends.
            expect(readTitle()).toBe("To reach level 1");
            expect(readRefusal()).not.toBeNull();
            heal(false);
            expect(readRefusal()).toBeNull();
            //  A click says it as L does.
            heal(true);
            fireEvent.click(
                view.getByRole("button", { name: /Take out the lantern/ }),
            );
            expect(readTitle()).toBe("To reach level 1");
            expect(usePlantTool.getState().isHolding).toBe(false);
            expect(readRefusal()).not.toBeNull();
        },
    );

    it(
        "opens a home at the top on level 12, reached, with no short line",
        { timeout },
        async () => {
            await openPage({ level: 12 });
            press("KeyU");
            expect(readTitle()).toBe("Level 12 reached");
            expect(document.querySelector(".ll-cost-short")).toBeNull();
            expect(document.body.textContent).not.toContain("Next");
        },
    );

    it(
        "covers the play: it shuts the map, the group's and the lantern's window, and gives way to one that opens",
        { timeout },
        async () => {
            const view = await openPage();
            act(() => {
                useMapScreen.setState({ isOpen: true });
                useGroupPanel.setState({ isOpen: true });
            });
            press("KeyU");
            expect(useMapScreen.getState().isOpen).toBe(false);
            expect(useGroupPanel.getState().isOpen).toBe(false);
            expect(readTitle()).not.toBeNull();
            press("KeyM");
            expect(useMapScreen.getState().isOpen).toBe(true);
            expect(readTitle()).toBeNull();
            //  The engine's cancel closes it, and the menu stays shut.
            act(() => useMapScreen.setState({ isOpen: false }));
            press("KeyU");
            act(() => pressCancelKey());
            expect(view.container.querySelector(".ll-ladder")).toBeNull();
            expect(useMenu.getState().open).toBe(false);
        },
    );

    it(
        "puts in at the lantern at home: its one action opens the lantern's window",
        { timeout },
        async () => {
            const view = await openPage();
            press("KeyU");
            //  Away from it, the map is the action, named once.
            expect(
                view.getAllByRole("button", { name: /Open the map/ }),
            ).toHaveLength(1);
            press("KeyE");
            expect(readTitle()).not.toBeNull();
            act(() => useLanternPanel.setState({ inReach: view.home }));
            //  The frame's words, on the interact key.
            const action = view.getByRole("button", {
                name: /Put in at the lantern/,
            });
            expect(action.textContent).toContain("E");
            //  On another level the lantern is no action, and E none.
            press("KeyD");
            press("KeyE");
            expect(readTitle()).not.toBeNull();
            press("Space");
            press("KeyE");
            expect(readTitle()).toBeNull();
            expect(useLanternPanel.getState().lantern).toBe(view.home);
        },
    );

    it(
        "keeps the map as its action at another home's lantern, as a helper there stands",
        { timeout },
        async () => {
            const view = await openPage();
            press("KeyU");
            act(() => useLanternPanel.setState({ inReach: view.stranger }));
            expect(
                view.queryByRole("button", { name: /Put in at the lantern/ }),
            ).toBeNull();
            view.getByRole("button", { name: /Open the map/ });
            press("KeyE");
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it("closes for a player knocked out", { timeout }, async () => {
        const view = await openPage();
        press("KeyU");
        const character = readLocalCharacter(view.night.world);
        act(() => {
            if (character)
                addTrait(
                    requireAuthority(view.night.world),
                    character,
                    DownedTrait,
                    {},
                );
            view.night.step(1 / 60);
            drainEvents(view.night.world);
        });
        expect(readTitle()).toBeNull();
    });
});

describe("the gifts' cards", () => {
    it("stands any level's gifts in one row of up to three, or two rows", () => {
        expect([1, 3, 4, 5, 8, 9, 10].map(countGiftColumns)).toEqual([
            3, 3, 2, 3, 4, 5, 5,
        ]);
    });
});

/** The engine's `cancel` on its key, Backspace. */
function pressCancelKey() {
    fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
}
