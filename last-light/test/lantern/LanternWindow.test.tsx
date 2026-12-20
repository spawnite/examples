// @vitest-environment jsdom
import { EmberSource } from "../../src/gathering/materials";
import { BoostStep } from "../../src/night/boost";
import { act, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import { Vector3 } from "three";
import { CommandStatus, sendCommand, WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    createQuery,
    findCharacter,
    HealthTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Material, readRiseCost } from "../../src/gathering/resources";
import { readPurse } from "../../src/gathering/purse";
import { LanternPanel, useLanternPanel } from "../../src/lantern/LanternPanel";
import { LanternTrait } from "../../src/lantern/lantern";
import { HomeReturnTrait, ReturnWait } from "../../src/home/traits";
import {
    curtainLiftSeconds,
    startHoldSeconds,
    startSeenSeconds,
    windowLeaveSeconds,
} from "../../src/lantern/LanternWindow";
import { BenchItem } from "../../src/lantern/bench";
import { needCardSources } from "../../src/lantern/needSources";
import { BellWaitTrait } from "../../src/night/admission";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { setNightKnobs } from "../../src/night/knobs";
import { aliveBound } from "../../src/night/table";
import { NightDifficulty } from "../../src/night/difficulty";
import { night as nightPlugin } from "../../src/night/night.plugin";
import {
    LanternDepositTrait,
    NightBillTrait,
    readPuts,
} from "../../src/night/setup";
import { askToJoin, setNightOpen } from "../../src/night/list";
import { readLanternLights } from "../../src/night/lanterns";
import { helperStartNeed } from "../../src/lantern/windowState";
import { readLadderRows } from "../../src/lantern/ladderRows";
import { useLadderScreen } from "../../src/hud/LadderScreen";
import { useMapScreen } from "../../src/map/MapScreen";
import {
    readSealedAccounts,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { setTestGroup } from "../group/fixtures";
import { openNight, type NightScene } from "../night/scene";
import { giveMaterials } from "../night/saveFixture";

//  The home lantern's window on a member's page. The dialog and the drag
//  live in a browser; here they draw in place.
//  The reach watch steps on the canvas's frames, which jsdom has none of:
//  each test sets what is in reach itself.
vi.mock("@react-three/fiber", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/fiber")>()),
    useFrame: () => undefined,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  Watched, so a test reads which commands a press sent.
        sendCommand: vi.fn(engine.sendCommand),
        Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        Panel: ({ children }: { children?: ReactNode }) => (
            <div>{children}</div>
        ),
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
        Modal: ({ open, children }: { open: boolean; children?: ReactNode }) =>
            open ? <div>{children}</div> : null,
        Draggable: ({ children }: { children?: ReactNode }) => (
            <div>{children}</div>
        ),
        //  A drop carries banked embers, a drag off the bank's cell, and
        //  lands only where the target takes it, so the bank's own target,
        //  which takes a carried stack alone, refuses it.
        DropTarget: ({
            children,
            accepts,
            onDrop,
        }: {
            children?: ReactNode;
            accepts?: (data: unknown) => boolean;
            onDrop: (data: unknown) => void;
        }) => {
            const data = {
                kind: "lantern-material",
                material: "ember",
                from: "banked",
            };
            return (
                <div
                    data-testid={accepts && !accepts(data) ? "no-drop" : "drop"}
                    onDrop={() => {
                        if (!accepts || accepts(data)) onDrop(data);
                    }}
                >
                    {children}
                </div>
            );
        },
    };
});

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

const nightStart = cycleSeconds - nightSeconds;
const lanterns = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);
const waits = createQuery(BellWaitTrait);

/** A player whose character stands at `x`, as a room joins one: the first
 *  is the page's own. */
function joinPlayer(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** Steps `night` and hands its events to the page's views. */
function step(night: NightScene, seconds = 0.6) {
    act(() => {
        night.step(seconds);
        drainEvents(night.world);
    });
}

/** Ada's home at `level` with her window open, she holding `held`, and
 *  `members` beside her at each distance. */
async function openWindow({
    level = 4,
    held = {},
    members = {},
    group = {},
    strangers = {},
    isBillIn = true,
}: {
    level?: 1 | 3 | 4 | 6 | 11 | 12;
    held?: Readonly<Partial<Record<string, number>>>;
    members?: Readonly<Record<string, number>>;
    group?: Parameters<typeof setTestGroup>[2];
    strangers?: Readonly<Record<string, number>>;
    /** Whether the room has written the window's bill yet. */
    isBillIn?: boolean;
} = {}) {
    const night = await openNight({ second: nightStart - 600 });
    const home = night.world.queryFirst(lanterns);
    if (!home?.has(LanternTrait)) throw new Error("No lantern.");
    setTrait(requireAuthority(night.world), home, LanternTrait, {
        planter: "ada",
    });
    setTestGroup(night.world, home, {
        level,
        leader: "ada",
        members: ["ada", ...Object.keys(members)],
        hasRung: true,
        ...group,
    });
    const ada = joinPlayer(night, "ada", 1);
    const others: Record<string, Entity> = {};
    for (const [name, x] of Object.entries({ ...members, ...strangers }))
        others[name] = joinPlayer(night, name, x);
    giveMaterials(night.world, ada, held);
    onTestFinished(() =>
        useLanternPanel.setState({ lantern: null, inReach: null }),
    );
    const view = render(
        <WorldProvider world={night.world}>
            <LanternPanel />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    act(() => useLanternPanel.setState({ lantern: home }));
    if (isBillIn) step(night);
    const read = () => readPuts(home.get(LanternTrait)?.group);
    return { night, home, view, ada, others, read };
}

const startButton = /start the night$/i;

/** Holds Space on the page for `seconds`, aimed at what has focus. */
function holdSpace(seconds: number) {
    act(() => {
        fireEvent.keyDown(document.activeElement ?? window, {
            code: "Space",
        });
    });
    act(() => {
        vi.advanceTimersByTime(seconds * 1_000);
    });
    act(() => {
        fireEvent.keyUp(window, { code: "Space" });
    });
}

describe("what the window shows", () => {
    it(
        "names the replay on the last level and shows its hard and extreme holds",
        { timeout },
        async () => {
            const { view } = await openWindow({
                level: 12,
                group: {
                    heldDifficulties: {
                        11: NightDifficulty.Extreme,
                        12: NightDifficulty.Extreme,
                    },
                },
            });
            expect(
                view.getByRole("heading", { name: "Replay level 12" }),
            ).toBeTruthy();
            expect(view.getByText("Held on hard and extreme")).toBeTruthy();
        },
    );

    it(
        "each need with what is in and what is short, and the locked start",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 12 } });
            const cost = readRiseCost(5);
            const ember = view.getByRole("listitem", {
                name: `Ember, 0 of ${cost[Material.Ember]}, ${cost[Material.Ember]} short`,
            });
            //  12 of 120 leaves the player to gather: the source stays.
            expect(ember.textContent).not.toContain("You have");
            expect(ember.textContent).toContain(needCardSources.ember);

            //  Start says what the player is short of, past the 12.
            const start = view.getByRole("group", {
                name: "Start the night, locked",
            });
            expect(start.textContent).toContain(
                String((cost[Material.Ember] ?? 0) - 12),
            );
            expect(start.textContent).toContain("short");
            expect(
                view.queryByRole("button", { name: startButton }),
            ).toBeNull();
        },
    );

    it(
        "leads the locked start with the act that unlocks it where the player holds all that is due",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: readRiseCost(5) });
            const start = view.getByRole("group", {
                name: "Start the night, locked",
            });
            expect(start.textContent).toContain("Put in");
            expect(start.textContent).not.toContain("short");
        },
    );

    it(
        "names the reader's carried and banked embers apart for a short need they cover, in place of its source",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 200 } });
            const cost = readRiseCost(5);
            expect(
                view.getByRole("listitem", {
                    name: `Ember, 0 of ${cost[Material.Ember]}, ${cost[Material.Ember]} short`,
                }).textContent,
            ).toContain("You have 200 banked");
        },
    );
    it(
        "counts the bag toward a boost only past what the stake still needs",
        { timeout },
        async () => {
            const cost = readRiseCost(5);
            const stake = cost[Material.Ember] ?? 0;
            const { night, view } = await openWindow({
                held: { ember: stake },
            });
            fireEvent.click(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(night);
            expect(
                view.getByRole("listitem", {
                    name: `Ember, 0 of ${stake}, ${stake} short`,
                }).textContent,
            ).toContain(`You have ${stake} banked`);
            //  The same embers fill the stake first: none left for the boost.
            const boost = view.getByRole("listitem", {
                name: /^Bigger flame, 0 of \d+, \d+ short$/,
            });
            expect(boost.textContent).not.toContain("You have enough");
        },
    );

    it(
        "says on a replay that it needs nothing put in, and that what is in stays for the rise",
        { timeout },
        async () => {
            const { night, view } = await openWindow({ held: { ember: 6 } });
            expect(
                view.getByRole("heading", { name: "Level 4 to 5" }),
            ).toBeTruthy();
            fireEvent.click(
                view.getByRole("button", { name: "Replay level 4" }),
            );
            step(night);
            //  The head names tonight's level alone.
            expect(view.getByRole("heading", { name: "Level 4" })).toBeTruthy();
            expect(
                view.getByRole("note", { name: "Replay" }),
            ).toHaveTextContent(
                "A replay needs nothing put in. What is in the lantern stays there for the rise to level 5.",
            );
            //  The rise's needs stay to put in, named as the rise's.
            expect(view.getByText("Level 5 needs, for the rise")).toBeTruthy();
            const win = view.getByText("If you win").parentElement;
            expect(win?.textContent).toContain(
                "What is in the lantern stays for the rise",
            );
        },
    );

    it(
        "says on a replay with a boost that the boost alone is paid, from what is put in, and the rest stays for the rise",
        { timeout },
        async () => {
            const { night, view } = await openWindow({
                members: { ben: 2 },
                held: { ember: 6 },
            });
            fireEvent.click(
                view.getByRole("button", { name: "Replay level 4" }),
            );
            step(night);
            fireEvent.click(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(night);
            expect(
                view.getByRole("note", { name: "Replay" }),
            ).toHaveTextContent(
                "A replay pays its boost's 6 embers from what is put in. The rest stays in the lantern for the rise to level 5.",
            );
            //  The boost is tonight's, apart from the rise's needs.
            const tonight = view.getByRole("list", { name: "Tonight needs" });
            expect(
                within(tonight).getByRole("listitem", {
                    name: /^Bigger flame, /,
                }),
            ).toBeTruthy();
            const rise = view.getByRole("list", {
                name: "Level 5 needs, shared, for the rise",
            });
            expect(
                within(rise).queryByRole("listitem", {
                    name: /^Bigger flame, /,
                }),
            ).toBeNull();
            const win = view.getByText("If you win").parentElement;
            expect(win?.textContent).toContain(
                "The rest of what is put in stays for the rise",
            );
            expect(win?.textContent).toContain("The boost is spent");
            expect(win?.textContent).not.toContain("What you put in is spent");
        },
    );

    it(
        "counts the whole bag toward a replay's boost, which stakes nothing",
        { timeout },
        async () => {
            const { night, view } = await openWindow({
                members: { ben: 2 },
                held: { ember: 6 },
            });
            fireEvent.click(
                view.getByRole("button", { name: "Replay level 4" }),
            );
            step(night);
            fireEvent.click(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(night);
            expect(
                view.getByRole("listitem", {
                    name: "Bigger flame, 0 of 6, 6 short",
                }).textContent,
            ).toContain("You have enough");
        },
    );

    it(
        "lays a rise that can show four costs in two rows of three, before a boost is picked",
        { timeout },
        async () => {
            //  The rise to level 4: a spark, embers and sulfur, and the
            //  boost's card once one is picked.
            const dense = await openWindow({ level: 3 });
            const costs = () =>
                dense.view.getByRole("listitem", { name: /^Spark, / })
                    .parentElement?.className ?? "";
            expect(costs()).toContain("ll-lw-needs-dense");
            fireEvent.click(
                dense.view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(dense.night);
            expect(costs()).toContain("ll-lw-needs-dense");
            //  The gifts leave their details to the levels screen, so the
            //  plate holds both.
            const cache = readLadderRows(3)[3]?.gives.find(
                ({ name }) => name === "Pine cache",
            );
            const tile = dense.view.getByRole("listitem", {
                name: /^Pine cache/,
            });
            expect(tile.textContent).toBe(`Pine cache${cache?.figure}`);
        },
    );

    it(
        "keeps a rise of three costs at most in one row",
        { timeout },
        async () => {
            const { view } = await openWindow();
            const costs = view.getByRole("listitem", {
                name: /^Ember, /,
            }).parentElement;
            expect(costs?.className).toContain("ll-lw-needs");
            expect(costs?.className).not.toContain("ll-lw-needs-dense");
        },
    );

    it(
        "each need's count keeps room for its total's digits",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 12 } });
            const cost = readRiseCost(5);
            const need = view.getByRole("listitem", {
                name: `Ember, 0 of ${cost[Material.Ember]}, ${cost[Material.Ember]} short`,
            });
            const have = need.querySelector<HTMLElement>(".ll-lw-have");
            expect([have?.textContent, have?.style.minWidth]).toEqual([
                "0",
                `${String(cost[Material.Ember]).length}ch`,
            ]);
        },
    );

    it(
        "one spot a member, the reader's first, and one outside the ring greyed with its distance",
        { timeout },
        async () => {
            const { view } = await openWindow({
                members: { ben: 2, cal: 200 },
            });
            expect(
                view
                    .getAllByRole("listitem")
                    .map((each) => each.getAttribute("aria-label"))
                    .filter((label) => label?.includes("spot")),
            ).toEqual(["Your spot", "ben's spot", "cal's spot"]);
            const initial = (name: string) =>
                view
                    .getByRole("listitem", { name })
                    .querySelector(".ll-lw-initial")?.textContent;
            expect([initial("Your spot"), initial("ben's spot")]).toEqual([
                "Y",
                "B",
            ]);
            expect(
                view.getByRole("listitem", { name: "cal's spot" }).textContent,
            ).toContain("Outside");
        },
    );

    it(
        "a spot for each of eight members, with Start beside them",
        { timeout },
        async () => {
            const names = ["ben", "cal", "dee", "eve", "fay", "gus", "hal"];
            const { view } = await openWindow({
                members: Object.fromEntries(
                    names.map((name, index) => [name, 2 + index * 0.5]),
                ),
            });
            expect(
                view
                    .getAllByRole("listitem")
                    .map((each) => each.getAttribute("aria-label"))
                    .filter((label) => label?.includes("spot")),
            ).toEqual(["Your spot", ...names.map((name) => `${name}'s spot`)]);
            //  Start stands locked, naming what the lantern still needs.
            expect(view.getByText(/start the night/i)).toBeTruthy();
        },
    );

    it.each([
        [6, 3],
        [11, 4],
    ] as const)(
        "gives each spot a cell for each of the rise from level %i's %i materials",
        { timeout },
        async (level, cells) => {
            const names = ["ben", "cal", "dee", "eve", "fay", "gus", "hal"];
            const { view } = await openWindow({
                level,
                members: Object.fromEntries(
                    names.map((name, index) => [name, 2 + index * 0.5]),
                ),
            });
            const spots = view.container.querySelectorAll(".ll-lw-spot");
            expect(spots).toHaveLength(8);
            for (const spot of spots)
                expect(spot.querySelectorAll(".ll-lw-put")).toHaveLength(cells);
        },
    );

    it(
        "draws a count of four digits, from 1,000, smaller, on your cell and a teammate's",
        { timeout },
        async () => {
            //  Eight inside the ring with More of both: the rise to level 12
            //  asks 600 embers and 54 a head, 1,032 in all.
            const names = ["ben", "cal", "dee", "eve", "fay", "gus", "hal"];
            const { night, home, view } = await openWindow({
                level: 11,
                members: Object.fromEntries(
                    names.map((name, index) => [name, 2 + index * 0.5]),
                ),
            });
            fireEvent.click(
                view.getByRole("button", { name: /^More of both,/ }),
            );
            step(night);
            const group = home.get(LanternTrait)?.group;
            if (!group) throw new Error("No group.");
            const isLong = (ada: number, ben: number) => {
                addOrSetTrait(
                    requireAuthority(night.world),
                    group,
                    LanternDepositTrait,
                    {
                        puts: [
                            {
                                account: "ada",
                                material: Material.Ember,
                                count: ada,
                            },
                            {
                                account: "ben",
                                material: Material.Ember,
                                count: ben,
                            },
                        ],
                    },
                );
                step(night);
                step(night);
                return ["Your spot", "ben's spot"].map((spot) => {
                    //  The ember cell's newest count: your cell's button
                    //  fades the old one out beside it.
                    const counts = view
                        .getByRole("listitem", { name: spot })
                        .querySelector(".ll-lw-put")
                        ?.querySelectorAll(".ll-number");
                    const count = counts?.[counts.length - 1];
                    return [
                        count?.textContent,
                        count?.classList.contains("ll-long"),
                    ];
                });
            };
            expect(isLong(1000, 32)).toEqual([
                ["1000", true],
                ["32", false],
            ]);
            expect(isLong(999, 20)).toEqual([
                ["999", false],
                ["20", false],
            ]);
            expect(isLong(20, 1000)).toEqual([
                ["20", false],
                ["1000", true],
            ]);
            expect(isLong(21, 999)).toEqual([
                ["21", false],
                ["999", false],
            ]);
        },
    );

    it(
        "keeps every part of the plate as it was while the group grows to eight and a member steps out",
        { timeout },
        async () => {
            const { night, home, view } = await openWindow({ level: 6 });
            const plate = () => {
                const root = view.container.querySelector(".ll-lw-plate-level");
                if (!root) throw new Error("No plate.");
                //  Each part's classes and inline style, which set its box:
                //  the spots' grid, the reader's spot and the sections.
                return [
                    ...root.querySelectorAll(
                        ":scope > *, .ll-lw-spots, .ll-lw-spot.ll-you, .ll-lw-spot.ll-you > *",
                    ),
                ].map(
                    (element) =>
                        `${element.className} ${element.getAttribute("style") ?? ""}`,
                );
            };
            const alone = plate();
            const names = ["ben", "cal", "dee", "eve", "fay", "gus", "hal"];
            setTestGroup(night.world, home, {
                members: ["ada", ...names],
            });
            const [ben] = names.map((name, index) =>
                joinPlayer(night, name, 2 + index * 0.5),
            );
            step(night);
            expect(view.container.querySelectorAll(".ll-lw-spot")).toHaveLength(
                8,
            );
            expect(plate()).toEqual(alone);
            //  Ben steps out: his away line takes his cells' place.
            expect(
                view
                    .getByRole("listitem", { name: "ben's spot" })
                    .querySelector(".ll-lw-puts"),
            ).toBeTruthy();
            act(() => {
                const character = findCharacter(night.world, ben);
                if (!character) throw new Error("No character for ben.");
                teleport(requireAuthority(night.world), character, {
                    position: { x: 200, y: 0, z: 0 },
                    keepVelocity: false,
                });
            });
            step(night);
            const out = view.getByRole("listitem", { name: "ben's spot" });
            expect(out.textContent).toContain("Outside");
            expect(out.querySelector(".ll-lw-puts")).toBeNull();
            expect(plate()).toEqual(alone);
            //  Ben keeps his slot outside, and leaving leaves it empty, so
            //  nobody behind him moves up.
            const order = () =>
                [...view.container.querySelectorAll(".ll-lw-spots > *")].map(
                    (each) =>
                        each
                            .querySelector(".ll-lw-spot")
                            ?.getAttribute("aria-label") ??
                        each.getAttribute("aria-label") ??
                        "gap",
                );
            const seated = [
                "Your spot",
                ...names.map((name) => `${name}'s spot`),
            ];
            expect(order()).toEqual(seated);
            setTestGroup(night.world, home, {
                members: ["ada", ...names.slice(1)],
            });
            step(night);
            expect(order()).toEqual(["Your spot", "gap", ...seated.slice(2)]);
        },
    );

    it(
        "names a member outside the ring under a ready start, as one it leaves out",
        { timeout },
        async () => {
            const { view } = await openWindow({
                level: 1,
                group: { hasRung: false },
                held: { [BenchItem.Bandage]: 2 },
                members: { ben: 40 },
            });
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
            expect(
                view.container.querySelector(".ll-lw-start-line")?.textContent,
            ).toBe("1 outside won't fight");
            expect(view.getByLabelText("ben, outside")).toBeTruthy();
        },
    );

    it(
        "a level-1 home's first rise alone: nothing to put in and no difficulty",
        { timeout },
        async () => {
            const { view } = await openWindow({
                level: 1,
                group: { hasRung: false },
                held: { [BenchItem.Bandage]: 2 },
            });
            expect(view.getByText("Rise to level 2")).toBeTruthy();
            expect(view.getByText(/Nothing to put in/)).toBeTruthy();
            expect(view.queryByText("Difficulty")).toBeNull();
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
        },
    );

    it.each([0, 1, 2])(
        "a first start only with its 2 bandages: %i held",
        { timeout },
        async (bandages) => {
            const { view } = await openWindow({
                level: 1,
                group: { hasRung: false },
                held: { [BenchItem.Bandage]: bandages },
            });
            const start = view.queryByRole("button", { name: startButton });
            if (bandages < 2) {
                expect(start).toBeNull();
                expect(
                    view.getByText("Close, then make 2 bandages in Crafting"),
                ).toBeTruthy();
            } else expect(start).toBeTruthy();
        },
    );

    it.each([
        ["the bell resting", "The bell rests 2:00"],
        [
            "the day's rise held",
            "The bell answers again at nightfall: one night a day from level 4",
        ],
        ["the lantern dry", "Feed the lantern"],
    ] as const)(
        "what a start waits on with %s",
        { timeout },
        async (when, line) => {
            const { view, night, home } = await openWindow({ held: {} });
            const now = readUnixSeconds(night.world);
            act(() => {
                if (when === "the lantern dry")
                    setTrait(
                        requireAuthority(night.world),
                        home,
                        LanternTrait,
                        {
                            emptyAtSeconds: now - 1,
                        },
                    );
                else
                    setTestGroup(
                        night.world,
                        home,
                        when === "the bell resting"
                            ? { restEndsAtSeconds: now + 120.4 }
                            : { riseHeldAtSeconds: now - 60 },
                    );
            });
            //  The home's own pick moves to the replay once its rise is held, so
            //  the rise is picked by hand.
            if (when === "the day's rise held")
                fireEvent.click(
                    view.getByRole("button", { name: "Rise to level 5" }),
                );
            step(night, 0.4);
            expect(view.getByText(line)).toBeTruthy();
        },
    );

    it(
        "the place in line while the home waits, and the turn's seconds once it is offered",
        { timeout },
        async () => {
            const { view, night, home } = await openWindow();
            let wait: Entity | undefined;
            act(() => {
                wait = spawn(requireAuthority(night.world), {
                    traits: [BellWaitTrait({ lantern: home })],
                });
            });
            step(night);
            expect(
                view.getByText("1st in line. Then 60 s to start."),
            ).toBeTruthy();
            expect(
                view.getByRole("button", { name: "Stop waiting" }),
            ).toBeTruthy();
            if (!wait) throw new Error("No wait.");
            const held = wait;
            act(() => {
                setTrait(requireAuthority(night.world), held, BellWaitTrait, {
                    offeredUntilSeconds: readUnixSeconds(night.world) + 47,
                });
            });
            step(night, 0.1);
            expect(
                view.queryByRole("button", { name: "Stop waiting" }),
            ).toBeNull();
            expect(
                view.getByRole("group", { name: "Start the night, locked" }),
            ).toBeTruthy();
            expect(view.getByText(/Your turn: 0:47/)).toBeTruthy();
        },
    );

    it("a fought night in the start's place", { timeout }, async () => {
        const { view, night, home } = await openWindow();
        act(() => useLanternPanel.setState({ lantern: null }));
        act(() => {
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        lantern: home,
                        night: 3,
                        stage: SiegeStage.Wave,
                        level: 4,
                        wave: 1,
                        waves: 3,
                    }),
                ],
            });
            useLanternPanel.setState({ lantern: home });
        });
        step(night, 0.1);
        expect(view.getByText("The night is fought")).toBeTruthy();
    });

    it(
        "how many pieces of a home that stands again still wait, and why",
        { timeout },
        async () => {
            const { view, night, home } = await openWindow();
            expect(view.queryByText(/wait to return/)).toBeNull();
            act(() => {
                addOrSetTrait(
                    requireAuthority(night.world),
                    home,
                    HomeReturnTrait,
                    { waiting: 12, reason: ReturnWait.Room },
                );
            });
            expect(
                view.getByText(
                    "12 pieces wait to return: the valley has no room yet",
                ),
            ).toBeTruthy();
        },
    );
});

describe("what the next level gives", () => {
    it(
        "each gift with its figure, as the levels screen draws it",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 12 } });
            const gives = readLadderRows(4)[4]?.gives ?? [];
            expect(gives.some(({ figure }) => figure !== undefined)).toBe(true);
            for (const { name, figure } of gives)
                expect(
                    view.getByRole("listitem", {
                        name:
                            figure === undefined ? name : `${name}, ${figure}`,
                    }),
                ).toBeTruthy();
        },
    );
});

describe("the window's few words", () => {
    const tonight = (view: { container: HTMLElement }) =>
        view.container.querySelector(".ll-lw-plate-tonight")?.textContent ?? "";

    it(
        "says each beside a pay and a price only with more than one on the list",
        { timeout },
        async () => {
            const alone = await openWindow();
            expect(tonight(alone.view)).not.toContain("each");
            alone.view.unmount();
            const { view } = await openWindow({ members: { ben: 2 } });
            expect(tonight(view)).toContain("each");
        },
    );

    it(
        "leaves a rise's locked difficulties to their lock, and names the hold that opens a replay's",
        { timeout },
        async () => {
            const { night, view } = await openWindow();
            const extreme = () =>
                view.getByRole("button", { name: /^Extreme, / });
            expect(extreme().textContent).toMatch(/^Extreme\+\d+ creatures/);
            expect(extreme().getAttribute("aria-label")).toBe(
                "Extreme, On a repeat only",
            );
            fireEvent.click(view.getByRole("button", { name: /^Replay/ }));
            step(night);
            expect(extreme().textContent).toContain("Hold Hard first");
        },
    );

    it("counts eight members inside as one chip", { timeout }, async () => {
        const names = ["ben", "cal", "dee", "eve", "fay", "gus", "hal"];
        const { view } = await openWindow({
            members: Object.fromEntries(
                names.map((name, index) => [name, 2 + index * 0.3]),
            ),
        });
        expect(
            [...view.container.querySelectorAll(".ll-lw-chip")].map(
                ({ textContent }) => textContent,
            ),
        ).toEqual(["8 inside"]);
    });

    it(
        "keeps every helper's name where the members' names would pass two rows",
        { timeout },
        async () => {
            const helpers = ["fay", "gus", "hal", "ivy", "jon"];
            const { night, home, view } = await openWindow({
                members: { ben: 2, cal: 2.3, dee: 60 },
                strangers: Object.fromEntries(
                    helpers.map((name, index) => [name, 3 + index * 0.3]),
                ),
            });
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (authority) => {
                    const light = readLanternLights(night.world).find(
                        ({ entity }) => entity === home,
                    );
                    if (!light) throw new Error("No light.");
                    setNightOpen(authority, light, true);
                    for (const name of helpers)
                        expect(askToJoin(authority, light, name)).toBeNull();
                },
            );
            step(night);
            expect(
                [...view.container.querySelectorAll(".ll-lw-chip")].map(
                    ({ textContent }) => textContent,
                ),
            ).toEqual(["3 inside", "1 outside", ...helpers]);
        },
    );

    it(
        "folds the members' counts into one chip where seven helpers would pass two rows",
        { timeout },
        async () => {
            const helpers = ["fay", "gus", "hal", "ivy", "jon", "kit", "lou"];
            const { night, home, view } = await openWindow({
                members: { dee: 60 },
                strangers: Object.fromEntries(
                    helpers.map((name, index) => [name, 3 + index * 0.3]),
                ),
            });
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (authority) => {
                    const light = readLanternLights(night.world).find(
                        ({ entity }) => entity === home,
                    );
                    if (!light) throw new Error("No light.");
                    setNightOpen(authority, light, true);
                    for (const name of helpers)
                        expect(askToJoin(authority, light, name)).toBeNull();
                },
            );
            step(night);
            expect(
                [...view.container.querySelectorAll(".ll-lw-chip")].map(
                    ({ textContent }) => textContent,
                ),
            ).toEqual(["1 in, 1 out", ...helpers]);
        },
    );

    it(
        "says whom the rest of a lost stake goes back to in a party: its givers until all is in, then the reader's own share",
        { timeout },
        async () => {
            const { night, home, view } = await openWindow({
                level: 4,
                members: { ben: 2 },
            });
            const lost = () =>
                view.container.querySelector(".ll-lw-stake.ll-lose")
                    ?.textContent;
            expect(lost()).toContain("Each gets the rest back");
            const group = home.get(LanternTrait)?.group;
            if (!group) throw new Error("No group.");
            const cost = Object.entries(readRiseCost(5)) as [
                Material,
                number,
            ][];
            for (const [account, line] of [
                ["ben", "Back to you 0"],
                ["ada", "You get the rest back"],
            ]) {
                addOrSetTrait(
                    requireAuthority(night.world),
                    group,
                    LanternDepositTrait,
                    {
                        puts: cost.map(([material, count]) => ({
                            account,
                            material,
                            count,
                        })),
                    },
                );
                step(night);
                step(night);
                expect(lost()).toContain(line);
            }
        },
    );

    it(
        "gives a dark home's pack the place of the next level's gifts",
        { timeout },
        async () => {
            const { night, home, view } = await openWindow();
            expect(view.queryByText("Level 5 gives")).toBeTruthy();
            act(() =>
                setTrait(requireAuthority(night.world), home, LanternTrait, {
                    emptyAtSeconds: readUnixSeconds(night.world) - 5,
                }),
            );
            step(night);
            expect(view.queryByText("Level 5 gives")).toBeNull();
            expect(view.getByText("Pack the home")).toBeTruthy();
            expect(view.getByText("No ward, no healing")).toBeTruthy();
        },
    );
});

describe("closing", () => {
    it("names the interact key on Close", { timeout }, async () => {
        const { view } = await openWindow({ held: { ember: 12 } });
        expect(view.getByRole("button", { name: /Close/ }).textContent).toMatch(
            /^E\s*Close$/,
        );
    });

    it(
        "opens every level on Levels, in the window's place",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 12 } });
            onTestFinished(() => useLadderScreen.setState({ isOpen: false }));
            act(() => {
                fireEvent.click(view.getByRole("button", { name: /Levels$/ }));
            });
            expect(useLadderScreen.getState().isOpen).toBe(true);
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it.each([
        ["KeyU", () => useLadderScreen.getState().isOpen],
        ["KeyM", () => useMapScreen.getState().isOpen],
    ])(
        "opens what its %s chip names, in the window's place",
        { timeout },
        async (code, isOpen) => {
            await openWindow({ held: { ember: 12 } });
            onTestFinished(() => {
                useLadderScreen.setState({ isOpen: false });
                useMapScreen.setState({ isOpen: false });
            });
            act(() => {
                fireEvent.keyDown(window, { code });
            });
            expect(isOpen()).toBe(true);
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it(
        "leaves Space on a focused button to the button",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 12 } });
            const button = view.getByRole("button", { name: /Levels$/ });
            button.focus();
            const event = new KeyboardEvent("keydown", {
                code: "Space",
                bubbles: true,
                cancelable: true,
            });
            act(() => {
                button.dispatchEvent(event);
            });
            expect(event.defaultPrevented).toBe(false);
        },
    );

    it(
        "marks a pointer's press so no game key rings the control it pressed, until a key works the focus",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 30 } });
            const root = view.container.querySelector<HTMLElement>(".ll-lw");
            if (!root) throw new Error("No window.");
            //  Opened on a key, the window rings keyboard focus.
            expect(root.hasAttribute("data-pointer")).toBe(false);
            const standard = view.getByRole("button", { name: "Standard" });
            act(() => {
                fireEvent.pointerDown(standard);
                standard.focus();
            });
            expect(root.hasAttribute("data-pointer")).toBe(true);
            //  The picker a press opens keeps the pointer's mark.
            fireEvent.click(
                view.getByRole("group", { name: "30 embers banked" }),
            );
            const picker = view.getByRole("group", {
                name: "How many embers",
            });
            expect(picker.hasAttribute("data-pointer")).toBe(true);
            //  A game key after a press does not bring the ring back.
            act(() => {
                fireEvent.keyDown(window, { code: "KeyW" });
            });
            expect(picker.hasAttribute("data-pointer")).toBe(true);
            //  An arrow that works the focused slider does.
            const slider = view.getByRole("slider", {
                name: "How many embers",
            });
            act(() => {
                fireEvent.keyDown(slider, { code: "ArrowLeft" });
            });
            expect(picker.hasAttribute("data-pointer")).toBe(false);
            expect(root.hasAttribute("data-pointer")).toBe(false);
            //  An arrow on a button, which it does not work, leaves Space
            //  where the pointer left it.
            act(() => pressCancelKey());
            act(() => {
                fireEvent.pointerDown(standard);
                standard.focus();
                fireEvent.keyDown(standard, { code: "ArrowLeft" });
            });
            expect(root.hasAttribute("data-pointer")).toBe(true);
        },
    );

    it(
        "keeps Close and the interact key while it waits for its bill",
        { timeout },
        async () => {
            const { view } = await openWindow({ isBillIn: false });
            expect(view.queryByText("Who fights")).toBeNull();
            expect(
                view.getByRole("button", { name: /Close/ }).textContent,
            ).toMatch(/^E\s*Close$/);
            act(() => {
                fireEvent.keyDown(window, { code: "KeyE" });
            });
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it("closes on the interact key that opened it", { timeout }, async () => {
        const { view } = await openWindow({ held: { ember: 12 } });
        expect(view.queryByText("Who fights")).not.toBeNull();
        act(() => {
            fireEvent.keyDown(window, { code: "KeyE" });
        });
        expect(view.queryByText("Who fights")).toBeNull();
    });

    it(
        "closes as its player leaves the home, which stands on",
        { timeout },
        async () => {
            const { view, night, home } = await openWindow({
                members: { ben: 2 },
            });
            expect(view.queryByText("Who fights")).not.toBeNull();
            setTestGroup(night.world, home, {
                leader: "ben",
                members: ["ben"],
            });
            step(night);
            expect(view.queryByText("Who fights")).toBeNull();
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );
});

describe("putting in and taking back", () => {
    it(
        "asks to confirm all the lantern needs on a click, puts it in on Put in, and gives it back on a right click",
        { timeout },
        async () => {
            const { view, night, ada, read } = await openWindow({
                held: { ember: 150 },
            });
            const need = readRiseCost(5)[Material.Ember] ?? 0;
            fireEvent.click(
                view.getByRole("group", { name: "150 embers banked" }),
            );
            step(night);
            //  Nothing leaves the bag before the player confirms the amount.
            expect(read()).toEqual([]);
            const picker = view.getByRole("group", {
                name: "How many embers",
            });
            expect(picker.textContent).toContain(String(need));
            expect(picker.textContent).toContain("Ember");
            expect(picker.textContent).toContain("All it takes");
            fireEvent.click(view.getByRole("button", { name: "Put in" }));
            step(night);
            expect(read()).toEqual([
                { account: "ada", material: Material.Ember, count: need },
            ]);
            expect(readPurse(ada)).toBe(150 - need);
            fireEvent.contextMenu(
                view.getByRole("group", {
                    name: `${150 - need} embers banked`,
                }),
            );
            step(night);
            expect(read()).toEqual([]);
            expect(readPurse(ada)).toBe(150);
        },
    );

    it(
        "asks how many a drag puts in, the need and the purse its bounds",
        { timeout },
        async () => {
            const { view, night, read } = await openWindow({
                held: { ember: 30 },
            });
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            const slider = view.getByRole("slider", {
                name: "How many embers",
            });
            expect(slider.getAttribute("max")).toBe("30");
            fireEvent.click(view.getByRole("button", { name: "10" }));
            fireEvent.click(view.getByRole("button", { name: "Put in" }));
            step(night);
            expect(read()).toEqual([
                { account: "ada", material: Material.Ember, count: 10 },
            ]);
            expect(
                view.queryByRole("slider", { name: "How many embers" }),
            ).toBeNull();
        },
    );

    it(
        "drops the picker once another member fills its need, for good",
        { timeout },
        async () => {
            const { view, night, home, others } = await openWindow({
                held: { ember: 30 },
                members: { ben: 2 },
            });
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            const picker = () =>
                view.queryByRole("slider", { name: "How many embers" });
            expect(picker()).toBeTruthy();
            giveMaterials(night.world, others.ben, readRiseCost(5));
            const embers = readRiseCost(5)[Material.Ember] ?? 0;
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.putIn,
                payload: {
                    lantern: home,
                    material: Material.Ember,
                    count: embers,
                    from: EmberSource.Any,
                },
            });
            step(night);
            expect(picker()).toBeNull();
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.takeBack,
                payload: {
                    lantern: home,
                    material: Material.Ember,
                    count: embers,
                },
            });
            step(night);
            expect(picker()).toBeNull();
        },
    );

    it(
        "leaves Space to the picker's buttons after a click on its slider",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 30 } });
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            const slider = view.getByRole("slider", {
                name: "How many embers",
            });
            act(() => {
                fireEvent.pointerDown(slider);
                slider.focus();
            });
            //  Tab from the slider to a step button, then Space on it and
            //  on Put in: each is the button's own press.
            fireEvent.keyDown(slider, { code: "Tab" });
            for (const name of ["1", "Put in"]) {
                const button = view.getByRole("button", { name });
                button.focus();
                expect(fireEvent.keyDown(button, { code: "Space" })).toBe(true);
                fireEvent.keyUp(button, { code: "Space" });
            }
        },
    );

    it(
        "takes focus into the picker and holds the window behind it until it closes",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 30 } });
            const root = view.container.querySelector<HTMLElement>(".ll-lw");
            if (!root) throw new Error("No window.");
            expect(root.hasAttribute("inert")).toBe(false);
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            const slider = view.getByRole("slider", {
                name: "How many embers",
            });
            //  No Tab or click reaches a bag slot behind the picker.
            expect(document.activeElement).toBe(slider);
            expect(root.hasAttribute("inert")).toBe(true);
            fireEvent.click(
                view.container.querySelector(".ll-lw-picker-back") ?? root,
            );
            expect(
                view.queryByRole("slider", { name: "How many embers" }),
            ).toBeNull();
            expect(root.hasAttribute("inert")).toBe(false);
        },
    );

    it(
        "asks to confirm a put from an empty spot of the player's own",
        { timeout },
        async () => {
            const { view, night, read } = await openWindow({
                held: { ember: 30 },
            });
            fireEvent.click(view.getByRole("button", { name: "Put in ember" }));
            step(night);
            expect(read()).toEqual([]);
            fireEvent.click(view.getByRole("button", { name: "Put in" }));
            step(night);
            expect(read()).toEqual([
                { account: "ada", material: Material.Ember, count: 30 },
            ]);
        },
    );

    it(
        "cancels the picker on the engine's cancel and leaves the bag, the stake and the window as they were",
        { timeout },
        async () => {
            const { view, night, ada, read } = await openWindow({
                held: { ember: 30 },
            });
            fireEvent.click(
                view.getByRole("group", { name: "30 embers banked" }),
            );
            expect(
                view.getByRole("slider", { name: "How many embers" }),
            ).toBeTruthy();
            act(() => pressCancelKey());
            step(night);
            expect(
                view.queryByRole("slider", { name: "How many embers" }),
            ).toBeNull();
            expect(useLanternPanel.getState().lantern).not.toBeNull();
            expect(read()).toEqual([]);
            expect(readPurse(ada)).toBe(30);
        },
    );

    it(
        "says why nothing goes in with none to put, and sends no put",
        { timeout },
        async () => {
            const { view, night, read } = await openWindow({ held: {} });
            vi.mocked(sendCommand).mockClear();
            fireEvent.click(
                view.getByRole("group", { name: "0 embers banked" }),
            );
            //  Said at once, with no step of the room.
            expect(view.getByText("You have none to put in")).toBeTruthy();
            step(night);
            expect(vi.mocked(sendCommand)).not.toHaveBeenCalled();
            expect(read()).toEqual([]);
        },
    );

    it(
        "gives the focus back to the control that opened the picker as it closes",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 30 } });
            const spot = view.getByRole("button", { name: "Put in ember" });
            act(() => spot.focus());
            fireEvent.click(spot);
            const slider = view.getByRole("slider", {
                name: "How many embers",
            });
            expect(document.activeElement).toBe(slider);
            act(() => pressCancelKey());
            expect(document.activeElement).toBe(spot);
        },
    );

    it(
        "gives the focus to the window where the picker opened with nothing in it focused",
        { timeout },
        async () => {
            const { view } = await openWindow({ held: { ember: 30 } });
            const root = view.container.querySelector<HTMLElement>(".ll-lw");
            if (!root) throw new Error("No window.");
            //  A drag, or a click that takes no focus, leaves the page's
            //  body focused as the picker opens.
            act(() => (document.activeElement as HTMLElement | null)?.blur());
            expect(document.activeElement).toBe(document.body);
            fireEvent.click(view.getByRole("button", { name: "Put in ember" }));
            view.getByRole("slider", { name: "How many embers" });
            act(() => pressCancelKey());
            expect(document.activeElement).toBe(root);
        },
    );
});

describe("the start", () => {
    beforeEach(() => {
        vi.useFakeTimers({
            toFake: [
                "setTimeout",
                "clearTimeout",
                "performance",
                "requestAnimationFrame",
                "cancelAnimationFrame",
            ],
        });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** Fills the room's bound, or frees it, so a ring queues or starts. */
    function setRoomFull(night: NightScene, isFull: boolean) {
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                setNightKnobs(step, { boundFill: isFull ? aliveBound.max : 0 }),
        );
    }

    /** The window's plates, its root. */
    function readPlates(view: ReturnType<typeof render>) {
        const root = view.container.querySelector<HTMLElement>(".ll-lw");
        if (!root) throw new Error("No window.");
        return root;
    }

    /** Whether the plates are leaving, and take no input meanwhile. */
    function isLeaving(view: ReturnType<typeof render>) {
        const root = readPlates(view);
        const leaving = root.classList.contains("ll-lw-leaving");
        expect(root.hasAttribute("inert")).toBe(leaving);
        return leaving;
    }

    /** Ends the plates' fade, as the browser's transition does. */
    function endFade(view: ReturnType<typeof render>) {
        act(() => {
            fireEvent.transitionEnd(readPlates(view), {
                propertyName: "opacity",
            });
        });
    }

    /** Lets the room's answers reach the window. */
    async function answer() {
        await act(async () => {
            await Promise.resolve();
        });
    }

    /** Ada's home started on her own hold, its window closed into the
     *  curtain. */
    async function startIntoCurtain() {
        const opened = await openReady();
        readPlates(opened.view).focus();
        holdSpace(startHoldSeconds + 0.1);
        step(opened.night);
        await answer();
        endFade(opened.view);
        const curtain = opened.view.getByTestId("lantern-curtain");
        return { ...opened, curtain };
    }

    /** Ada's home with its whole stake in. */
    async function openReady() {
        const opened = await openWindow({
            held: readRiseCost(5),
            group: { sparks: [] },
        });
        const cost = readRiseCost(5);
        for (const [material, count] of Object.entries(cost) as [
            Material,
            number,
        ][])
            writeCommand(requireAuthority(opened.night.world), opened.ada, {
                command: nightPlugin.commands.putIn,
                payload: {
                    lantern: opened.home,
                    material,
                    count,
                    from: EmberSource.Any,
                },
            });
        step(opened.night);
        return opened;
    }

    it(
        "starts nothing on a press, and the night at the end of the hold",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
            fireEvent.click(view.getByRole("button", { name: startButton }));
            //  The press leaves Start focused, and Space still holds it.
            view.getByRole("button", { name: startButton }).focus();
            holdSpace(startHoldSeconds - 0.2);
            step(night);
            expect(night.world.query(sieges)).toHaveLength(0);
            const root = view.container.querySelector(".ll-lw");
            expect(root?.classList.contains("ll-lw-leaving")).toBe(false);
            holdSpace(startHoldSeconds + 0.1);
            //  The plates leave as the hold ends, before the room answers.
            expect(isLeaving(view)).toBe(true);
            expect(view.queryByTestId("lantern-curtain")).toBeNull();
            step(night);
            await answer();
            const siege = night.world.queryFirst(sieges)?.get(SiegeTrait);
            expect(siege?.level).toBe(5);
            //  A quick answer waits for the plates' fade to end.
            expect(useLanternPanel.getState().lantern).toBe(
                night.world.queryFirst(lanterns),
            );
            endFade(view);
            //  The window gives way to the dusk, its dimming standing on as
            //  the curtain until it has lifted.
            expect(useLanternPanel.getState().lantern).toBeNull();
            expect(view.getByTestId("lantern-curtain")).toBeTruthy();
        },
    );

    it(
        "keeps the window up over a stalled frame until the plates have faded",
        { timeout },
        async () => {
            //  A page that draws no frame after the hold starts no fade.
            const frames: FrameRequestCallback[] = [];
            const held = vi
                .spyOn(window, "requestAnimationFrame")
                .mockImplementation((callback) => frames.push(callback));
            onTestFinished(() => held.mockRestore());
            const { night, view } = await openReady();
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            act(() => {
                vi.advanceTimersByTime(300);
            });
            step(night);
            await answer();
            expect(night.world.query(sieges)).toHaveLength(1);
            act(() => {
                vi.advanceTimersByTime(2_000);
            });
            expect(useLanternPanel.getState().lantern).not.toBeNull();
            endFade(view);
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it(
        "lets the fade run out from the hold's end when the room answers late",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            act(() => {
                vi.advanceTimersByTime(windowLeaveSeconds * 1_000 + 200);
            });
            expect(useLanternPanel.getState().lantern).not.toBeNull();
            step(night);
            await answer();
            //  The fade had run out, so the window closes as the night
            //  starts on the page.
            act(() => {
                vi.advanceTimersByTime(0);
            });
            expect(useLanternPanel.getState().lantern).toBeNull();
            expect(view.getByTestId("lantern-curtain")).toBeTruthy();
        },
    );

    it("takes the curtain down as its lift ends", { timeout }, async () => {
        const { view, curtain } = await startIntoCurtain();
        act(() => {
            vi.advanceTimersByTime(40);
        });
        expect(curtain.classList.contains("ll-lw-curtain-lift")).toBe(true);
        fireEvent.transitionEnd(curtain, { propertyName: "opacity" });
        expect(view.queryByTestId("lantern-curtain")).toBeNull();
    });

    it(
        "lifts the curtain only once frames come, and takes it down with no transition's end",
        { timeout },
        async () => {
            const frames: FrameRequestCallback[] = [];
            const held = vi
                .spyOn(window, "requestAnimationFrame")
                .mockImplementation((callback) => frames.push(callback));
            onTestFinished(() => held.mockRestore());
            const { view, curtain } = await startIntoCurtain();
            //  A page that draws no frames, such as a hidden tab, keeps the
            //  curtain whole.
            act(() => {
                vi.advanceTimersByTime(5_000);
            });
            expect(curtain.classList.contains("ll-lw-curtain-lift")).toBe(
                false,
            );
            expect(view.getByTestId("lantern-curtain")).toBe(curtain);
            const run = () =>
                act(() => {
                    for (const frame of frames.splice(0)) frame(0);
                });
            run();
            run();
            expect(curtain.classList.contains("ll-lw-curtain-lift")).toBe(true);
            act(() => {
                vi.advanceTimersByTime(curtainLiftSeconds * 1_000);
            });
            expect(view.getByTestId("lantern-curtain")).toBe(curtain);
            act(() => {
                vi.advanceTimersByTime(250);
            });
            expect(view.queryByTestId("lantern-curtain")).toBeNull();
        },
    );

    it(
        "brings its plates back while the room queues the ring, and starts the night its turn offers",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            setRoomFull(night, true);
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            expect(isLeaving(view)).toBe(true);
            step(night);
            await answer();
            expect(night.world.query(sieges)).toHaveLength(0);
            expect(night.world.query(waits)).toHaveLength(1);
            //  Back, to show the place in line and Stop waiting.
            expect(isLeaving(view)).toBe(false);
            expect(
                view.getByRole("button", { name: "Stop waiting" }),
            ).toBeTruthy();
            expect(document.activeElement).toBe(readPlates(view));
            //  The plates' return ends no fade of a later exit.
            endFade(view);
            const wait = night.world.queryFirst(waits);
            if (!wait) throw new Error("No wait.");
            setRoomFull(night, false);
            act(() => {
                setTrait(requireAuthority(night.world), wait, BellWaitTrait, {
                    offeredUntilSeconds: readUnixSeconds(night.world) + 47,
                });
            });
            step(night, 0.1);
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
            holdSpace(startHoldSeconds + 0.1);
            expect(isLeaving(view)).toBe(true);
            step(night);
            await answer();
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(useLanternPanel.getState().lantern).not.toBeNull();
            endFade(view);
            expect(useLanternPanel.getState().lantern).toBeNull();
            expect(view.getByTestId("lantern-curtain")).toBeTruthy();
        },
    );

    it(
        "brings its plates back when the offer it rang on lapses before the room answers",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            setRoomFull(night, true);
            let wait: Entity | undefined;
            act(() => {
                wait = spawn(requireAuthority(night.world), {
                    traits: [
                        BellWaitTrait({
                            lantern: night.world.queryFirst(lanterns),
                            offeredUntilSeconds:
                                readUnixSeconds(night.world) + 47,
                        }),
                    ],
                });
            });
            step(night, 0.1);
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
            //  The ring is still on its way as the offer lapses, and the page
            //  draws the wait back in line before the room answers.
            vi.mocked(sendCommand).mockImplementationOnce(
                () => new Promise(() => undefined),
            );
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            expect(isLeaving(view)).toBe(true);
            const held = wait;
            if (!held) throw new Error("No wait.");
            act(() => {
                setTrait(requireAuthority(night.world), held, BellWaitTrait, {
                    offeredUntilSeconds: -1,
                });
            });
            step(night, 0.1);
            expect(isLeaving(view)).toBe(false);
            expect(
                view.getByRole("button", { name: "Stop waiting" }),
            ).toBeTruthy();
        },
    );

    it(
        "brings its plates back for a ring the room queues and offers before the page draws it",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            setRoomFull(night, true);
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            //  The home ahead stops waiting in the same step, so the page
            //  first draws the ring already offered.
            act(() => {
                night.step(0.6);
                const wait = night.world.queryFirst(waits);
                if (!wait) throw new Error("No wait.");
                setTrait(requireAuthority(night.world), wait, BellWaitTrait, {
                    offeredUntilSeconds: readUnixSeconds(night.world) + 47,
                });
                drainEvents(night.world);
            });
            await answer();
            expect(isLeaving(view)).toBe(false);
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
        },
    );

    it(
        "brings its plates back when the room took a start the page never sees begin",
        { timeout },
        async () => {
            const { night, view, ada } = await openReady();
            setRoomFull(night, true);
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            //  The ring queues and its wait goes again before the page
            //  draws it.
            act(() => {
                night.step(0.6);
                const wait = night.world.queryFirst(waits);
                if (!wait) throw new Error("No wait.");
                writeCommand(requireAuthority(night.world), ada, {
                    command: nightPlugin.commands.stopWaiting,
                    payload: { wait },
                });
                night.step(0.6);
                drainEvents(night.world);
            });
            await answer();
            expect(night.world.query(waits)).toHaveLength(0);
            expect(isLeaving(view)).toBe(true);
            act(() => {
                vi.advanceTimersByTime(startSeenSeconds * 1_000);
            });
            expect(isLeaving(view)).toBe(false);
        },
    );

    it(
        "keeps leaving when another member's start lands before its own ring's refusal",
        { timeout },
        async () => {
            const { night, view, home, ada, others } = await openWindow({
                held: readRiseCost(5),
                members: { ben: 2 },
                group: { sparks: [] },
            });
            for (const [material, count] of Object.entries(readRiseCost(5)) as [
                Material,
                number,
            ][])
                writeCommand(requireAuthority(night.world), ada, {
                    command: nightPlugin.commands.putIn,
                    payload: {
                        lantern: home,
                        material,
                        count,
                        from: EmberSource.Any,
                    },
                });
            step(night);
            //  Ada's ring is still on its way when Ben's starts the night,
            //  and the room refuses hers after.
            const send = vi.mocked(sendCommand).getMockImplementation();
            if (!send) throw new Error("No send.");
            let open: () => void = () => undefined;
            const gate = new Promise<void>((resolve) => {
                open = () => resolve();
            });
            let answered: { status: CommandStatus } | undefined;
            vi.mocked(sendCommand).mockImplementationOnce(
                async (world, handle, payload) => {
                    await gate;
                    const result = await send(world, handle, payload);
                    answered = result;
                    return result;
                },
            );
            readPlates(view).focus();
            holdSpace(startHoldSeconds + 0.1);
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.start,
                payload: {
                    lantern: home,
                    isRise: true,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(1);
            open();
            await answer();
            step(night);
            await answer();
            expect(answered?.status).toBe(CommandStatus.Refused);
            //  The started night stands over the refusal.
            expect(isLeaving(view)).toBe(true);
            endFade(view);
            expect(useLanternPanel.getState().lantern).toBeNull();
            expect(view.getByTestId("lantern-curtain")).toBeTruthy();
        },
    );

    it(
        "keeps a hold going through another member's change, and says why it starts nothing",
        { timeout },
        async () => {
            const { night, view, home, ada } = await openReady();
            act(() => {
                fireEvent.keyDown(window, { code: "Space" });
            });
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.takeBack,
                payload: { lantern: home, material: Material.Ember, count: 1 },
            });
            step(night);
            act(() => {
                vi.advanceTimersByTime(startHoldSeconds * 1_000);
            });
            step(night);
            await act(async () => {
                await Promise.resolve();
            });
            expect(night.world.query(sieges)).toHaveLength(0);
            expect(
                view.getByText("The lantern holds too little to start"),
            ).toBeTruthy();
            //  A refused start brings the plates back to say why.
            expect(isLeaving(view)).toBe(false);
        },
    );

    it(
        "opens on its own surface, so a held Space starts the night with no other press",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            const root = view.container.querySelector<HTMLElement>(".ll-lw");
            if (!root) throw new Error("No window.");
            //  The native dialog focuses its autofocus element as it opens.
            expect(root.hasAttribute("autofocus")).toBe(true);
            root.focus();
            expect(document.activeElement).toBe(root);
            holdSpace(startHoldSeconds + 0.1);
            step(night);
            expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.level).toBe(
                5,
            );
        },
    );

    it(
        "holds Start on Space after a click focused a button, as putting in does",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            const button = view.getByRole("button", { name: /Levels$/ });
            //  A browser focuses a button its click lands on.
            act(() => {
                fireEvent.pointerDown(button);
                button.focus();
            });
            holdSpace(startHoldSeconds + 0.1);
            step(night);
            expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.level).toBe(
                5,
            );
        },
    );

    it(
        "lets go of a hold when the amount picker opens, so only a fresh hold starts",
        { timeout },
        async () => {
            const { night, view, home, ada } = await openWindow({
                held: { ember: 30 },
                group: { sparks: [] },
            });
            //  A repeat starts with the rise's embers still due.
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.pickNight,
                payload: {
                    lantern: home,
                    isRise: false,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            expect(
                view.getByRole("button", { name: startButton }),
            ).toBeTruthy();
            act(() => {
                fireEvent.keyDown(window, { code: "Space" });
            });
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            expect(
                view.getByRole("slider", { name: "How many embers" }),
            ).toBeTruthy();
            act(() => {
                vi.advanceTimersByTime((startHoldSeconds + 0.5) * 1_000);
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(0);
            //  Closed, the picker leaves Start waiting for a new hold.
            fireEvent.click(
                view.container.querySelector(".ll-lw-picker-back") ?? window,
            );
            act(() => {
                vi.advanceTimersByTime((startHoldSeconds + 0.5) * 1_000);
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(0);
            act(() => {
                fireEvent.keyUp(window, { code: "Space" });
            });
        },
    );

    it(
        "lets go of a hold on a blur, as the platform's menu opening sends, so only a fresh hold starts",
        { timeout },
        async () => {
            const { night, view } = await openReady();
            view.getByRole("button", { name: startButton }).focus();
            act(() => {
                fireEvent.keyDown(window, { code: "Space" });
            });
            act(() => {
                vi.advanceTimersByTime((startHoldSeconds - 0.5) * 1_000);
            });
            act(() => void fireEvent.blur(window));
            act(() => {
                vi.advanceTimersByTime(startHoldSeconds * 1_000);
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(0);
            expect(isLeaving(view)).toBe(false);

            //  Space still down starts nothing on its repeats.
            act(() => {
                fireEvent.keyDown(window, { code: "Space", repeat: true });
            });
            act(() => {
                vi.advanceTimersByTime((startHoldSeconds + 0.5) * 1_000);
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(0);
            act(() => {
                fireEvent.keyUp(window, { code: "Space" });
            });
            holdSpace(startHoldSeconds + 0.1);
            expect(isLeaving(view)).toBe(true);
        },
    );

    it(
        "starts only the night shown as the hold began, and says so when it was changed",
        { timeout },
        async () => {
            const { night, view, home, ada } = await openReady();
            act(() => {
                fireEvent.keyDown(window, { code: "Space" });
            });
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.pickNight,
                payload: {
                    lantern: home,
                    isRise: false,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            expect(
                view.getByRole("button", { name: "Replay level 4" }).className,
            ).toContain("ll-chosen");
            act(() => {
                vi.advanceTimersByTime(startHoldSeconds * 1_000);
            });
            step(night);
            await act(async () => {
                await Promise.resolve();
            });
            expect(night.world.query(sieges)).toHaveLength(0);
            expect(
                view.getByText(
                    "The night was changed: look again before you start it",
                ),
            ).toBeTruthy();
        },
    );

    it(
        "fades its plates for a member whose night another member started, then hands over to the curtain",
        { timeout },
        async () => {
            const { night, view, home, ada, others } = await openWindow({
                held: readRiseCost(5),
                members: { ben: 2 },
                group: { sparks: [] },
            });
            const cost = readRiseCost(5);
            for (const [material, count] of Object.entries(cost) as [
                Material,
                number,
            ][])
                writeCommand(requireAuthority(night.world), ada, {
                    command: nightPlugin.commands.putIn,
                    payload: {
                        lantern: home,
                        material,
                        count,
                        from: EmberSource.Any,
                    },
                });
            step(night);
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.start,
                payload: {
                    lantern: home,
                    isRise: true,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(isLeaving(view)).toBe(true);
            expect(useLanternPanel.getState().lantern).toBe(home);
            endFade(view);
            expect(useLanternPanel.getState().lantern).toBeNull();
            expect(view.getByTestId("lantern-curtain")).toBeTruthy();
        },
    );

    it(
        "closes the amount picker when another member starts the night, and the engine's cancel still closes the window",
        { timeout },
        async () => {
            const { night, view, home, others } = await openWindow({
                held: { ember: 30 },
                members: { ben: 2 },
                group: { sparks: [] },
            });
            const repeat = {
                lantern: home,
                isRise: false,
                difficulty: NightDifficulty.Standard,
                boost: BoostStep.None,
            };
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.pickNight,
                payload: repeat,
            });
            step(night);
            fireEvent.drop(view.getAllByTestId("drop")[0]);
            expect(
                view.getByRole("slider", { name: "How many embers" }),
            ).toBeTruthy();
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.start,
                payload: repeat,
            });
            step(night);
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(
                view.queryByRole("slider", { name: "How many embers" }),
            ).toBeNull();
            act(() => pressCancelKey());
            expect(useLanternPanel.getState().lantern).toBeNull();
        },
    );

    it("holds nothing while it is locked", { timeout }, async () => {
        const { night } = await openWindow({ held: {} });
        holdSpace(startHoldSeconds + 0.1);
        step(night);
        expect(night.world.query(sieges)).toHaveLength(0);
    });
});

describe("the night set up", () => {
    it(
        "shows every member the pick one of them made",
        { timeout },
        async () => {
            const { night, view, home, others } = await openWindow({
                members: { ben: 2 },
                group: { heldDifficulties: {} },
            });
            writeCommand(requireAuthority(night.world), others.ben, {
                command: nightPlugin.commands.pickNight,
                payload: {
                    lantern: home,
                    isRise: false,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            expect(
                view.getByRole("button", { name: "Replay level 4" }).className,
            ).toContain("ll-chosen");
            expect(view.getByText("Nothing lost")).toBeTruthy();
            //  A replay stakes nothing, and its boost's embers are spent,
            //  win or lose.
            fireEvent.click(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(night);
            expect(view.queryByText("Nothing lost")).toBeNull();
            expect(view.getByLabelText("−6 ember")).toBeTruthy();
        },
    );

    it(
        "picks a boost from its card for every member, priced for the two inside",
        { timeout },
        async () => {
            const { night, view, others } = await openWindow({
                members: { ben: 2 },
            });
            fireEvent.click(
                view.getByRole("button", { name: "Replay level 4" }),
            );
            step(night);
            fireEvent.click(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            );
            step(night);
            expect(others.ben.get(NightBillTrait)?.boost).toBe(BoostStep.Flame);
            expect(
                view.getByRole("button", { name: /^Bigger flame,/ }).className,
            ).toContain("ll-chosen");
            //  Each card says what it adds and costs, to the eye and to a
            //  screen reader alike.
            expect(
                view.getByRole("button", { name: /^Flame and damage,/ })
                    .textContent,
            ).toMatch(/\+20% flame\+15% damage/);
            expect(
                view.getByRole("button", {
                    name: "Flame and damage, +20% flame, +15% damage, 6 embers each",
                }),
            ).toBeTruthy();
            expect(
                view.getByRole("button", { name: "No boost, free" }),
            ).toBeTruthy();
            expect(
                view.getByText("Boost").parentElement?.textContent,
            ).not.toMatch(/fewer|gun/i);
            //  Its embers are a need of their own, none in yet.
            expect(
                view.getByRole("listitem", {
                    name: "Bigger flame, 0 of 6, 6 short",
                }),
            ).toBeTruthy();
        },
    );

    it(
        "keeps the boost's rule and the section after its cards the same on every pick",
        { timeout },
        async () => {
            const { night, view } = await openWindow();
            const below = () => {
                const rule = view.getByText("Spent win or lose");
                return {
                    rule: rule.outerHTML,
                    after: rule.parentElement?.parentElement?.nextElementSibling
                        ?.outerHTML,
                };
            };
            const before = below();
            for (const name of [
                /^Bigger flame,/,
                /^Flame and damage,/,
                /^More of both,/,
                /^No boost,/,
            ]) {
                fireEvent.click(view.getByRole("button", { name }));
                step(night);
                expect(view.getByRole("button", { name }).className).toContain(
                    "ll-chosen",
                );
                expect(below()).toEqual(before);
            }
        },
    );

    it(
        "shows the boost from the night to level 4, and no card of it before",
        {
            timeout,
        },
        async () => {
            const { night, view } = await openWindow({ level: 3 });
            expect(
                view.getByRole("button", { name: /^Bigger flame,/ }),
            ).toBeTruthy();
            fireEvent.click(
                view.getByRole("button", { name: "Replay level 3" }),
            );
            step(night);
            expect(
                view.queryByRole("button", { name: /^Bigger flame,/ }),
            ).toBeNull();
            expect(view.queryByText("Boost")).toBeNull();
        },
    );

    it(
        "lists a helper who asked, whose press takes them off before the start",
        { timeout },
        async () => {
            const { night, view, home, ada, others } = await openWindow({
                level: 1,
                members: { ben: 1.5 },
                strangers: { cal: 2 },
                held: { [BenchItem.Bandage]: 2 },
            });
            fireEvent.click(view.getByRole("button", { name: /^Helpers off/ }));
            step(night);
            writeCommand(requireAuthority(night.world), others.cal, {
                command: nightPlugin.commands.enrol,
                payload: {},
            });
            step(night);
            fireEvent.click(
                view.getByRole("button", { name: "Take cal off the night" }),
            );
            step(night);
            expect(
                view.queryByRole("button", { name: "Take cal off the night" }),
            ).toBeNull();
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.start,
                payload: {
                    lantern: home,
                    isRise: true,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            const siege = night.world.queryFirst(sieges);
            if (!siege) throw new Error("No siege.");
            expect(readSealedAccounts(siege)).toEqual(["ada", "ben"]);
        },
    );
});

describe("the fuel", () => {
    it(
        "asks to confirm a feed up to the pressed cell, feeds on Feed, and takes no press once the night is called",
        { timeout },
        async () => {
            const { night, view, home, ada } = await openWindow({
                level: 1,
                held: { ember: 4, [BenchItem.Bandage]: 2 },
            });
            act(() => {
                setTrait(requireAuthority(night.world), home, LanternTrait, {
                    emptyAtSeconds: readUnixSeconds(night.world) + 600,
                });
            });
            step(night);
            fireEvent.click(
                view.getByRole("button", { name: "Feed 2 embers" }),
            );
            step(night);
            //  Nothing burns before the player confirms the amount.
            expect(readPurse(ada)).toBe(4);
            const picker = view.getByRole("group", {
                name: "How many embers",
            });
            expect(picker.textContent).toContain("2");
            fireEvent.click(view.getByRole("button", { name: "Feed" }));
            step(night);
            expect(readPurse(ada)).toBe(2);
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.start,
                payload: {
                    lantern: home,
                    isRise: true,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                },
            });
            step(night);
            act(() => useLanternPanel.setState({ lantern: home }));
            step(night, 0.1);
            expect(view.queryByRole("button", { name: /^Feed / })).toBeNull();
        },
    );
});

describe("the fuel's picker", () => {
    it(
        "says what a feed adds, and fills the tank only when it will",
        { timeout },
        async () => {
            const { night, view, home } = await openWindow({
                level: 1,
                held: { ember: 1, [BenchItem.Bandage]: 2 },
            });
            act(() => {
                setTrait(requireAuthority(night.world), home, LanternTrait, {
                    emptyAtSeconds: readUnixSeconds(night.world) + 600,
                });
            });
            step(night);
            fireEvent.click(view.getByRole("button", { name: "Feed 1 ember" }));
            const picker = view.getByRole("group", {
                name: "How many embers",
            });
            //  The purse holds one ember of the several the tank takes.
            expect(picker.textContent).toContain("Adds 12 h");
            expect(picker.textContent).not.toContain("filling the tank");
        },
    );
});

describe("the prompt at the post", () => {
    it.each([
        ["ready", "The lantern: ready for level 2"],
        ["short", "The lantern"],
        ["waiting", "The lantern"],
    ] as const)(
        "names what its night waits on: %s",
        { timeout },
        async (when, label) => {
            const { night, view, home } = await openWindow(
                when === "short"
                    ? {}
                    : { level: 1, held: { [BenchItem.Bandage]: 2 } },
            );
            act(() =>
                useLanternPanel.setState({ lantern: null, inReach: home }),
            );
            if (when === "waiting")
                act(() => {
                    spawn(requireAuthority(night.world), {
                        traits: [BellWaitTrait({ lantern: home })],
                    });
                });
            step(night, 0.1);
            //  The lantern's words, after its key cap.
            expect(
                view.getByRole("note", { name: "Prompt" }),
            ).toHaveTextContent(new RegExp(`^E${label}( Tab|$)`));
        },
    );
});

describe("a helper's window", () => {
    it(
        "opens the host's night on the helper's own spot, read and not set, with no start",
        { timeout },
        async () => {
            const night = await openNight({ second: nightStart - 600 });
            const home = night.world.queryFirst(lanterns);
            if (!home?.has(LanternTrait)) throw new Error("No lantern.");
            setTrait(requireAuthority(night.world), home, LanternTrait, {
                planter: "ada",
            });
            setTestGroup(night.world, home, {
                level: 4,
                leader: "ada",
                members: ["ada"],
                hasRung: true,
            });
            //  The page's own player is the first to join: Dee, a helper.
            const dee = joinPlayer(night, "dee", 1);
            joinPlayer(night, "ada", 2);
            giveMaterials(night.world, dee, { ember: 40 });
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (authority) => {
                    const light = readLanternLights(night.world).find(
                        ({ entity }) => entity === home,
                    );
                    if (!light) throw new Error("No light.");
                    setNightOpen(authority, light, true);
                    expect(askToJoin(authority, light, "dee")).toBeNull();
                },
            );
            onTestFinished(() =>
                useLanternPanel.setState({ lantern: null, inReach: null }),
            );
            const view = render(
                <WorldProvider world={night.world}>
                    <LanternPanel />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            step(night);
            act(() => useLanternPanel.setState({ lantern: home }));
            step(night);
            expect(view.getByText(helperStartNeed)).toBeTruthy();
            //  A rule the helper cannot clear, so no lock and no red.
            expect(
                view.queryByRole("group", { name: "Start the night, locked" }),
            ).toBeNull();
            expect(
                view.getByRole("listitem", { name: "Your spot" }),
            ).toBeTruthy();
            for (const name of [/^Rise to level 5/, /^Standard/, /^No boost/])
                expect(
                    view.getByRole("button", { name }).hasAttribute("disabled"),
                ).toBe(true);
            expect(view.queryByText("Helpers on")).toBeNull();
            expect(
                view.queryByRole("button", { name: /off the night/ }),
            ).toBeNull();
            //  The hold quotes the helper's own pay, not a member's.
            const hold =
                view.container.querySelector(".ll-lw-stake.ll-hold")
                    ?.textContent ?? "";
            expect(hold).toContain("+14");
            expect(hold).toContain("Members +57");
            expect(hold).not.toContain("Level 5");
            //  The difficulties quote the helper's pay too.
            expect(
                view.getByRole("button", { name: /^Standard/ }).textContent,
            ).toContain("+14");
        },
    );
});

/** The engine's `cancel` on its key, Backspace. */
function pressCancelKey() {
    fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
}
