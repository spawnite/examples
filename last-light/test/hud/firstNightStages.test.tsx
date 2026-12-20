// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    readPlayerId,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, readItem, removeItem } from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/resources";
import { BenchItem } from "../../src/lantern/bench";
import { LanternTrait } from "../../src/lantern/lantern";
import { setGroupRecord } from "../../src/group/group";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { StarterObjectives } from "../../src/hud/StarterObjectives";
import { spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The first night's tracker: its three sections shown together from the
//  player's load, each ticked as it is done, the one to do now marked with
//  at most one line of help, and nothing of a later group before the night
//  is held. No pips, no step count and no next line.

//  The HUD layer lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

const timeout = 30_000;

/** The plain wood's check line, and the bandages', by the items' own
 *  names as the bag reads them. */
const wood = `Gather ${readItem(Material.Wood).displayName}`;
const bandageName = `${readItem(BenchItem.Bandage).displayName}s`;
const bandagesLine = `Make 2 ${bandageName}`;

/** A newcomer in a night scene, with the tracker drawn over it. */
async function openTracker() {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { player, character } = joinKeeper(night.world, { name: "ada" });
    night.step(1 / 60);
    const view = render(
        <WorldProvider world={night.world}>
            <StarterObjectives />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    act(() => night.step(1 / 60));
    return {
        night,
        character,
        playerId: readPlayerId(player),
        authority: requireAuthority(night.world),
    };
}

type Scene = Awaited<ReturnType<typeof openTracker>>;

/** One section as the tracker draws it. */
interface ShownSection {
    title: string | undefined;
    /** Where it stands: done, now or ahead. */
    state: string | null;
    count?: string;
    help?: string;
    /** Each check line's words, count and whether it is ticked. */
    checks: (string | boolean | undefined)[][];
}

/** What the tracker shows: its sections, and whether it draws pips or a
 *  next line; null where it shows nothing. */
function readShown() {
    const region = screen.queryByRole("region");
    if (!region) return null;
    const sections = [...region.querySelectorAll("[data-section]")].map(
        (section): ShownSection => {
            const head = section.querySelector(".ll-tracker-head");
            const count = head?.querySelector(".ll-tracker-count")?.textContent;
            const help = section.querySelector(".ll-tracker-line")?.textContent;
            return {
                title: head?.querySelector(".ll-tracker-title")?.textContent,
                state: section.getAttribute("data-section"),
                ...(count && { count }),
                ...(help && { help }),
                checks: [...section.querySelectorAll("[role=listitem]")].map(
                    (item) => [
                        item.querySelector(".ll-tracker-check")?.textContent,
                        item.querySelector(".ll-tracker-count")?.textContent ??
                            "",
                        item.hasAttribute("data-done"),
                    ],
                ),
            };
        },
    );
    return {
        sections,
        current: region.querySelectorAll("[data-section][aria-current=step]")
            .length,
        hasPips: region.querySelector(".ll-tracker-pips") !== null,
        hasNext: /\bNext\b/.test(region.textContent ?? ""),
    };
}

/** Steps the scene a frame, so the tracker reads the world again. */
function stepFrame(scene: Scene) {
    act(() => scene.night.step(1 / 60));
}

/** Plants the newcomer's home, unrung. */
function plant(scene: Scene) {
    return spawnTestLantern(scene.night.world, {
        leader: scene.playerId,
        hasRung: false,
    });
}

/** The group of `home`, or a throw. */
function readGroup(home: Entity) {
    const group = home.get(LanternTrait)?.group;
    if (!group) throw new Error("The home has no group.");
    return group;
}

/** The first night's three sections, standing as `states` say. */
function firstNight(
    states: [string, string, string],
    {
        help,
        wood: woodLine = [wood, "0/24", false],
        bandages = [bandagesLine, "0/2", false],
        start = "Call the Long Night",
    }: {
        help: unknown;
        wood?: (string | boolean)[];
        bandages?: (string | boolean)[];
        start?: string;
    },
) {
    const at = states.indexOf("now");
    const sections: ShownSection[] = [
        {
            title: "Plant your home lantern",
            state: states[0],
            checks: [],
        },
        {
            title: "Get ready for the night",
            state: states[1],
            checks: [woodLine, bandages],
        },
        { title: start, state: states[2], checks: [] },
    ];
    if (at >= 0) sections[at] = { ...sections[at], help } as ShownSection;
    return {
        sections,
        current: at >= 0 ? 1 : 0,
        hasPips: false,
        hasNext: false,
    };
}

describe("the first night's tracker", () => {
    it(
        "walks a new player's first night with its three sections shown together, the current one marked, until the night starts",
        { timeout },
        async () => {
            const scene = await openTracker();
            let home: Entity | null = null;
            const moments: {
                moment: string;
                act: () => void;
                shown: unknown;
            }[] = [
                {
                    moment: "a new player",
                    act: () => undefined,
                    shown: firstNight(["now", "ahead", "ahead"], {
                        help: expect.stringMatching(
                            /^Press .+ on open ground\.$/,
                        ),
                    }),
                },
                {
                    moment: "the home planted",
                    act: () => {
                        home = plant(scene);
                    },
                    shown: firstNight(["done", "now", "ahead"], {
                        help: expect.stringMatching(/chop a tree\.$/),
                    }),
                },
                {
                    moment: "the wood gathered",
                    act: () => {
                        addItem(scene.authority, scene.character, {
                            item: Material.Wood,
                            count: 24,
                        });
                    },
                    shown: firstNight(["done", "now", "ahead"], {
                        help: expect.stringMatching(
                            /^Press .+ and craft them\. They heal you in the night\.$/,
                        ),
                        wood: [wood, "24/24", true],
                    }),
                },
                {
                    moment: "both bandages made of it",
                    act: () => {
                        removeItem(scene.authority, scene.character, {
                            item: Material.Wood,
                            count: 24,
                        });
                        addItem(scene.authority, scene.character, {
                            item: BenchItem.Bandage,
                            count: 2,
                        });
                    },
                    shown: firstNight(["done", "done", "now"], {
                        help: expect.stringMatching(
                            /^Open your lantern .+ and hold Start\.$/,
                        ),
                        wood: [wood, "24/24", true],
                        bandages: [bandagesLine, "2/2", true],
                    }),
                },
                {
                    moment: "the night started: the night's own display carries it",
                    act: () => {
                        spawn(scene.authority, {
                            traits: [
                                SiegeTrait({
                                    lantern: home,
                                    level: 2,
                                    stage: SiegeStage.Wave,
                                }),
                            ],
                        });
                    },
                    shown: null,
                },
            ];
            for (const { moment, act: change, shown } of moments) {
                change();
                stepFrame(scene);
                expect(readShown(), moment).toEqual(shown);
            }
        },
    );

    it(
        "lands a part-way save on the section its records map to",
        { timeout },
        async () => {
            const scene = await openTracker();
            const home = plant(scene);
            addItem(scene.authority, scene.character, {
                item: Material.Wood,
                count: 16,
            });
            addItem(scene.authority, scene.character, {
                item: BenchItem.Bandage,
                count: 1,
            });
            stepFrame(scene);
            //  16 wood and a bandage's 12 count 28 of 24.
            expect(readShown()).toEqual(
                firstNight(["done", "now", "ahead"], {
                    help: expect.stringMatching(
                        /^Press .+ and craft them\. They heal you in the night\.$/,
                    ),
                    wood: [wood, "24/24", true],
                    bandages: [bandagesLine, "1/2", false],
                }),
            );

            //  A group that rang once and stands at level 1 lost its night,
            //  whatever its bag holds now.
            setGroupRecord(scene.authority, readGroup(home), {
                hasRung: true,
            });
            stepFrame(scene);
            expect(readShown()).toEqual(
                firstNight(["done", "done", "now"], {
                    help: expect.stringMatching(
                        /^Open your lantern .+ and hold Start again\.$/,
                    ),
                    wood: [wood, "24/24", true],
                    //  Waived by the ring, so no count short of its target.
                    bandages: [bandagesLine, "", true],
                    start: "Call the Long Night again",
                }),
            );
        },
    );

    it(
        "shows the next group in the same shape once the first night is held",
        { timeout },
        async () => {
            const scene = await openTracker();
            const home = plant(scene);
            setGroupRecord(scene.authority, readGroup(home), {
                level: 2,
                hasRung: true,
            });
            stepFrame(scene);
            expect(readShown()).toEqual({
                //  The card to level 3 shows Part 1 ("A roof of your own") first,
                //  its first section led by the wood the chest and the kiln
                //  take, its count beside the title.
                sections: [
                    {
                        title: "Build a chest",
                        state: "now",
                        count: "0/64",
                        help: expect.stringMatching(
                            /chop trees\. A chest and a small kiln take 64 wood\.$/,
                        ),
                        checks: [],
                    },
                    { title: "Build a small kiln", state: "ahead", checks: [] },
                    {
                        title: "Make charcoal",
                        state: "ahead",
                        count: "0/4",
                        checks: [],
                    },
                    {
                        title: "Build a shelter",
                        state: "ahead",
                        checks: [],
                    },
                    {
                        title: "Place a crafting table under your roof",
                        state: "ahead",
                        checks: [],
                    },
                    {
                        title: "Make charcoal rounds",
                        state: "ahead",
                        count: "0/24",
                        checks: [],
                    },
                ],
                current: 1,
                hasPips: false,
                hasNext: false,
            });
        },
    );
});
