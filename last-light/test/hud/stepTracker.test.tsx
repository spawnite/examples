// @vitest-environment jsdom
import { cleanup, render, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, onTestFinished, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import { WorldProvider } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { Material } from "../../src/gathering/kinds";
import type { KeyInput } from "../../src/hud/Card";
import { StarterObjectives } from "../../src/hud/StarterObjectives";
import type { StarterObjective } from "../../src/hud/objectiveParts";
import { StepPlace } from "../../src/hud/stepPlace";
import { stubPictures } from "../items/pictureStubs";

//  The tracker draws the leading card as its sections shown together:
//  each ticked once done, the one to do now with its line and the key the
//  line names, and no pips, count of steps or next line.

const cards = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    InputPrompt: ({ input }: { input: { name: string } }) => (
        <kbd>{input.name}</kbd>
    ),
}));
vi.mock("../../src/hud/starterChain", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/starterChain")>()),
    readStarterObjectives: () => cards.list,
}));

/** An input the stand-in key chip names. */
const nameInput = (name: string) => ({ name }) as unknown as KeyInput;
const plantInput = nameInput("L");
const startInput = nameInput("E");

/** The first night's card with its first `done` steps done. */
function firstNight(
    done: number,
    card: Partial<StarterObjective> = {},
): StarterObjective {
    return {
        key: "first-night",
        title: "First night",
        sections: [
            {
                key: "plant",
                title: "Plant your home lantern",
                steps: ["plant"],
            },
            {
                key: "ready",
                title: "Get ready for the night",
                steps: [Material.Wood, "bandage"],
            },
            {
                key: "start",
                title: "Start the night at your lantern",
                steps: ["start"],
            },
            {
                key: "night",
                title: "Hold the night",
                steps: ["dawn"],
                isNight: true,
            },
        ],
        steps: [
            {
                key: "plant",
                label: "Plant your home lantern",
                icon: "house",
                input: plantInput,
                line: { before: "Press ", after: " on open ground." },
                isComplete: done > 0,
            },
            {
                key: Material.Wood,
                label: "Gather Wood",
                icon: "timber",
                line: { before: "Chop a tree." },
                progress: { count: 2, target: 6 },
                isComplete: done > 1,
            },
            {
                key: "bandage",
                label: "Make 2 Bandages",
                icon: "bandage",
                progress: { count: 0, target: 2 },
                isComplete: done > 2,
            },
            {
                key: "start",
                label: "Start the night at your lantern",
                icon: "moon",
                input: startInput,
                line: {
                    before: "Open your lantern ",
                    after: " and hold Start.",
                },
                isComplete: done > 3,
            },
            {
                key: "dawn",
                label: "Hold the night",
                icon: "lantern",
                isComplete: done > 4,
            },
        ],
        ...card,
    };
}

function draw(world: World, list: readonly StarterObjective[]) {
    cards.list = [...list];
    const view = render(
        <WorldProvider world={world}>
            <StarterObjectives />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const tracker = view.container.querySelector<HTMLElement>("[role=region]");
    const sections = [
        ...(tracker?.querySelectorAll<HTMLElement>("[data-section]") ?? []),
    ].map((section) => [
        section.querySelector(".ll-tracker-title")?.textContent,
        section.dataset.section,
    ]);
    return { view, tracker, sections };
}

beforeEach(() => {
    cards.list = [];
});

describe("the tracker's sections", () => {
    it("shows every section of the card, the one to do now with its line and key, the others with none", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const { tracker, sections } = draw(world, [firstNight(0)]);
        expect(sections).toEqual([
            ["Plant your home lantern", "now"],
            ["Get ready for the night", "ahead"],
            ["Start the night at your lantern", "ahead"],
        ]);
        expect(tracker?.querySelectorAll(".ll-tracker-line")).toHaveLength(1);
        expect(tracker?.textContent).toContain("Press L on open ground.");
        //  No other key: Start's is its own section's, not yet the one.
        expect(tracker?.querySelectorAll("kbd")).toHaveLength(1);
        expect(tracker?.querySelector("[data-pip]")).toBeNull();
        expect(tracker?.textContent).not.toMatch(/\bstep\b|\bNext\b/);
    });

    it("draws a step's tip as a quieter line with its own key under the help, only while the step is the one to do now", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const mapInput = nameInput("M");
        const withTip = (done: number) => {
            const card = firstNight(done);
            return {
                ...card,
                steps: card.steps.map((step) =>
                    step.key === "plant"
                        ? {
                              ...step,
                              tip: {
                                  line: {
                                      before: "",
                                      after: " shows the map: pick your spot.",
                                  },
                                  input: mapInput,
                              },
                          }
                        : step,
                ),
            };
        };
        const { tracker, view } = draw(world, [withTip(0)]);
        const tip = tracker?.querySelector(".ll-tracker-tip");
        expect(tip?.textContent).toBe("M shows the map: pick your spot.");
        //  Under the help line, in the plant's own section.
        const plant = tracker?.querySelector("[data-section=now]");
        expect(plant?.contains(tip ?? null)).toBe(true);
        expect(tracker?.querySelectorAll("kbd")).toHaveLength(2);
        //  A tip is no step: no tick, no check line.
        expect(plant?.querySelectorAll(".ll-tracker-item")).toHaveLength(0);
        view.unmount();
        const planted = draw(world, [withTip(1)]);
        expect(planted.tracker?.querySelector(".ll-tracker-tip")).toBeNull();
    });

    it.for([
        { pointer: "fine", words: "Press LMB to chop a tree." },
        { pointer: "coarse", words: "Tap Fire to chop a tree." },
    ])(
        "names the swing's own button in a line on a $pointer pointer",
        ({ pointer, words }, { createTestWorld }) => {
            vi.stubGlobal("matchMedia", (media: string) => ({
                media,
                matches: media === `(pointer: ${pointer})`,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            }));
            onTestFinished(() => {
                vi.unstubAllGlobals();
            });
            const { world } = createTestWorld({});
            const card = firstNight(1);
            const { tracker } = draw(world, [
                {
                    ...card,
                    steps: card.steps.map((step) =>
                        step.key === Material.Wood
                            ? {
                                  ...step,
                                  line: {
                                      before: "Press ",
                                      mouse: "LMB" as const,
                                      then: " to chop a tree.",
                                      touch: {
                                          before: "Tap ",
                                          input: nameInput("Fire"),
                                          after: " to chop a tree.",
                                      },
                                  },
                              }
                            : step,
                    ),
                },
            ]);
            expect(
                tracker?.querySelector(".ll-tracker-line")?.textContent,
            ).toBe(words);
        },
    );

    it("draws a line's touch form on a touch screen, with its button in place of the mouse's", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const card = firstNight(0);
        const withMouse = {
            ...card,
            steps: card.steps.map((step) =>
                step.key === "plant"
                    ? {
                          ...step,
                          input: undefined,
                          line: {
                              before: "Hold ",
                              mouse: "RMB" as const,
                              then: " and pick the chest.",
                              touch: {
                                  before: "Tap ",
                                  input: nameInput("Pieces"),
                                  after: " and pick the chest.",
                              },
                          },
                      }
                    : step,
            ),
        };
        const mouse = draw(world, [withMouse]);
        expect(
            mouse.tracker?.querySelector(".ll-tracker-line")?.textContent,
        ).toBe("Hold RMB and pick the chest.");
        mouse.view.unmount();
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: query === "(pointer: coarse)",
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        }));
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const finger = draw(world, [withMouse]);
        expect(
            finger.tracker?.querySelector(".ll-tracker-line")?.textContent,
        ).toBe("Tap Pieces and pick the chest.");
    });

    it("ticks a section done once every step in it is, and counts each check line", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const { tracker, sections } = draw(world, [firstNight(2)]);
        expect(sections).toEqual([
            ["Plant your home lantern", "done"],
            ["Get ready for the night", "now"],
            ["Start the night at your lantern", "ahead"],
        ]);
        const checks = within(tracker as HTMLElement)
            .getAllByRole("listitem")
            .map((item) => [
                item.textContent,
                item.hasAttribute("data-done"),
                item.getAttribute("aria-current"),
            ]);
        expect(checks).toEqual([
            //  Done another way short of its count: no count, and a done
            //  mark a screen reader names.
            ["Done:Gather Wood", true, null],
            //  The first line not done is the one the help is about, and
            //  reads strongest.
            ["Make 2 Bandages0/2", false, "step"],
        ]);
        //  The help is the first step not done's: the bandages', which
        //  have no line of their own.
        expect(tracker?.querySelector(".ll-tracker-line")).toBeNull();
    });

    it("draws nothing while the night leads, which the night's own display carries", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        expect(draw(world, [firstNight(4)]).tracker).toBeNull();
    });

    it("shows nothing of a later card before the first night is held, then its steps a section each", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const stash: StarterObjective = {
            key: "pine-stash",
            title: "Keep what you carry",
            steps: [
                {
                    key: "open",
                    label: "Open the Pine's stash",
                    icon: "lock",
                    isComplete: false,
                },
            ],
        };
        expect(draw(world, [firstNight(1), stash]).sections).not.toContainEqual(
            ["Open the Pine's stash", "ahead"],
        );
        cleanup();
        expect(draw(world, [firstNight(5), stash]).sections).toEqual([
            ["Open the Pine's stash", "now"],
        ]);
    });
    it("draws a step that leads another inside that step's section, with its line, so a group keeps four lines", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const step = (key: string, label: string, isComplete: boolean) => ({
            key,
            label,
            isComplete,
        });
        const { tracker, sections } = draw(world, [
            {
                key: "level-4",
                title: "Lantern level 4",
                steps: [
                    step("spark", "Take a guardian's spark", true),
                    step("ember", "Earn Embers", true),
                    {
                        ...step("pick", "Make a pick", false),
                        line: {
                            before: "Make a pick at your lantern, on ",
                            after: ".",
                        },
                        input: nameInput("Tab"),
                        isLead: true,
                    },
                    {
                        ...step("sulfur", "Mine Sulfur", false),
                        progress: { count: 3, target: 12 },
                    },
                    step("bell", "Start and hold the night", false),
                ],
            },
        ]);
        expect(sections).toEqual([
            ["Take a guardian's spark", "done"],
            ["Earn Embers", "done"],
            ["Mine Sulfur", "now"],
            ["Start and hold the night", "ahead"],
        ]);
        expect(tracker?.textContent).toContain(
            "Mine Sulfur3/12Make a pick at your lantern, on Tab.",
        );
    });

    it("keeps each last step that would lead another in a section of its own, with its count, so it still shows", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const { tracker, sections } = draw(world, [
            {
                key: "level-4",
                title: "Lantern level 4",
                steps: [
                    { key: "ember", label: "Earn Embers", isComplete: true },
                    {
                        key: "pick",
                        label: "Make a pick",
                        isComplete: false,
                        isLead: true,
                        progress: { count: 1, target: 2 },
                    },
                    {
                        key: "axe",
                        label: "Repair the axe",
                        isComplete: true,
                        isLead: true,
                    },
                ],
            },
        ]);
        expect(sections).toEqual([
            ["Earn Embers", "done"],
            ["Make a pick", "now"],
            ["Repair the axe", "done"],
        ]);
        expect(tracker?.textContent).toContain("Make a pick1/2");
    });

    it("names no distance to the step's place, which the compass's mark carries", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const trip: StarterObjective = {
            key: "first-trip",
            title: "First trip",
            steps: [
                {
                    key: "ember",
                    label: "Earn Embers at a camp",
                    line: { before: "Clear a burnt camp and open its chest." },
                    place: StepPlace.Camp,
                    at: { x: 120, z: 50 },
                    progress: { count: 0, target: 5 },
                    isComplete: false,
                },
                { key: "bank", label: "Carry them home", isComplete: false },
            ],
        };
        const line = draw(world, [trip]).tracker?.querySelector(
            ".ll-tracker-line",
        );
        expect(line?.textContent).toBe(
            "Clear a burnt camp and open its chest.",
        );
    });

    it("shows one part of a multi-part card at a time under the part's name, then moves to part two", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const makeCard = (roundsDone: boolean): StarterObjective => ({
            key: "level-3",
            title: "Lantern level 3",
            parts: [
                {
                    key: "better-rounds",
                    title: "Better rounds",
                    line: "Stronger rounds for the burnt camp.",
                    sections: [
                        {
                            key: "chest",
                            title: "Build a chest",
                            steps: ["chest"],
                        },
                        {
                            key: "rounds",
                            title: "Make charcoal rounds",
                            steps: ["rounds"],
                        },
                    ],
                },
                {
                    key: "burnt-camp",
                    title: "The burnt camp",
                    line: "Opens the rifle, window walls and stairs at level 3.",
                    sections: [
                        {
                            key: "camp",
                            title: "Clear the burnt camp",
                            steps: ["camp"],
                        },
                        {
                            key: "camp-chest",
                            title: "Open its chest",
                            steps: ["camp-chest"],
                        },
                        {
                            key: "bell",
                            title: "Call the Long Night",
                            steps: ["bell"],
                        },
                    ],
                },
            ],
            steps: [
                { key: "chest", label: "Build a chest", isComplete: true },
                {
                    key: "rounds",
                    label: "Make charcoal rounds",
                    isComplete: roundsDone,
                },
                {
                    key: "camp",
                    label: "Clear the burnt camp",
                    isComplete: false,
                },
                {
                    key: "camp-chest",
                    label: "Open its chest",
                    isComplete: false,
                },
                {
                    key: "bell",
                    label: "Call the Long Night",
                    isComplete: false,
                },
            ],
        });
        const partOne = draw(world, [makeCard(false)]);
        expect(
            partOne.tracker?.querySelector(".ll-tracker-goal-title")
                ?.textContent,
        ).toBe("Better rounds");
        expect(partOne.sections).toEqual([
            ["Build a chest", "done"],
            ["Make charcoal rounds", "now"],
        ]);
        expect(partOne.tracker?.textContent).not.toContain(
            "Clear the burnt camp",
        );
        cleanup();
        const partTwo = draw(world, [makeCard(true)]);
        expect(
            partTwo.tracker?.querySelector(".ll-tracker-goal-title")
                ?.textContent,
        ).toBe("The burnt camp");
        expect(
            partTwo.tracker?.querySelector(".ll-tracker-goal-line")
                ?.textContent,
        ).toBe("Opens the rifle, window walls and stairs at level 3.");
        expect(partTwo.sections).toEqual([
            ["Clear the burnt camp", "now"],
            ["Open its chest", "ahead"],
            ["Call the Long Night", "ahead"],
        ]);
        expect(partTwo.tracker?.textContent).not.toContain("Build a chest");
    });

    it("does not remount the help line when a countdown ticks on the same step", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        const makeBellCard = (countdown: string): StarterObjective => ({
            key: "level-3",
            title: "Lantern level 3",
            steps: [
                {
                    key: "bell",
                    label: "Call the Long Night",
                    line: {
                        before: `One night can be held each day: the next can start in ${countdown}`,
                    },
                    isComplete: false,
                },
            ],
        });
        cards.list = [makeBellCard("09:30")];
        const view = render(
            <WorldProvider world={world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const beforeNode = view.container.querySelector(".ll-tracker-line");
        expect(beforeNode?.textContent).toContain("09:30");
        cards.list = [makeBellCard("09:29")];
        view.rerender(
            <WorldProvider world={world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        const afterNode = view.container.querySelector(".ll-tracker-line");
        expect(afterNode?.textContent).toContain("09:29");
        expect(afterNode).toBe(beforeNode);
    });

    it("shows each named item's Tab picture beside its section and check row", async ({
        createTestWorld,
    }) => {
        stubPictures();
        const { world } = createTestWorld({});
        const card: StarterObjective = {
            key: "level-4",
            title: "Lantern level 4",
            sections: [
                {
                    key: Material.Sulfur,
                    title: "Mine Sulfur",
                    steps: [Material.Sulfur],
                },
                {
                    key: "ready",
                    title: "Get ready",
                    steps: [Material.Wood, Material.Ember],
                },
            ],
            steps: [
                {
                    key: Material.Sulfur,
                    label: "Mine Sulfur",
                    item: Material.Sulfur,
                    icon: "gem",
                    progress: { count: 1, target: 4 },
                    isComplete: false,
                },
                {
                    key: Material.Wood,
                    label: "Gather Wood",
                    item: Material.Wood,
                    icon: "timber",
                    progress: { count: 2, target: 10 },
                    isComplete: false,
                },
                {
                    key: Material.Ember,
                    label: "Earn Embers",
                    item: Material.Ember,
                    icon: "flame-kindling",
                    progress: { count: 0, target: 20 },
                    isComplete: false,
                },
            ],
        };
        const { tracker } = draw(world, [card]);
        await waitFor(() => {
            const sources = [...(tracker?.querySelectorAll("img") ?? [])].map(
                (image) => image.getAttribute("src"),
            );
            expect(sources).toEqual([
                "blob:assets/ui/items/sulfur.webp",
                "blob:assets/ui/items/wood.webp",
                "blob:assets/ui/items/ember.webp",
            ]);
        });
    });
});
