// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    createQuery,
    dealDamage,
    HealthTrait,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import {
    SiegeStage,
    SiegeTrait,
    spawnSealedRoster,
} from "../../src/night/siege";
import { SiteSignalsTrait } from "../../src/map/signals.plugin";
import { StarterObjectives } from "../../src/hud/StarterObjectives";
import { siteCardSeconds } from "../../src/map/campApproach";
import { burntCamps, type BurntCampSite } from "../../src/landmarks/sites";
import { openDeepNight, type DeepNightScene } from "../deep/nightScene";

//  The tracker at a site a fight stands at: its card for the site leads,
//  with Signal for help, and goes once the player walks off. The card is
//  picked again each `siteCardSeconds`, so a case steps that long after a
//  change before it reads the card.
//  The HUD layer lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

//  The starter chain's cards, none unless a case sets them:
//  test/hud/starterChain.test.ts reads the real chain.
const cards = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../../src/hud/starterChain", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/starterChain")>()),
    readStarterObjectives: () => cards.list,
}));

beforeEach(() => {
    cards.list = [];
});

/** A camp on the meadow, 20 m east of its middle. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    id: "test-camp",
    name: "The test camp",
    middle: { x: 20, z: 0 },
};

/** Makes the page's main pointer a finger, as a phone's is, until the
 *  case ends. jsdom has no media queries, so a mouse is the default. */
function stubFinger() {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === "(pointer: coarse)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
}

it(
    "points a desktop player at the site to the map's signal, with no button the captured cursor cannot reach",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1 / 30));
        expect(screen.getByText("The test camp")).not.toBeNull();
        expect(screen.getByText("Need help?")).not.toBeNull();
        expect(screen.getByText(/Signal from the map/)).not.toBeNull();
        expect(
            screen.queryByRole("button", { name: "Signal for help" }),
        ).toBeNull();
    },
);

it(
    "leads with the site's card and its signal's button on a touch screen while the player stands at it",
    { timeout: 30_000 },
    async () => {
        stubFinger();
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        const ada = scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1 / 30));
        expect(screen.getByText("The test camp")).not.toBeNull();
        expect(
            screen.getByRole("button", { name: "Signal for help" }),
        ).toHaveProperty("disabled", false);
        //  While a signal at the site shows, the card says so.
        act(() => {
            spawn(requireAuthority(scene.world), {
                traits: [
                    SiteSignalsTrait({
                        signals: [
                            {
                                site: camp.id,
                                endsAtSeconds:
                                    readUnixSeconds(scene.world) + 100,
                            },
                        ],
                    }),
                ],
            });
            scene.step(siteCardSeconds);
        });
        expect(screen.getByText(/Help called, 1:\d\d left/)).not.toBeNull();
        act(() => {
            scene.moveTo(ada.character, -80, 0);
            scene.step(siteCardSeconds);
        });
        expect(screen.queryByText("The test camp")).toBeNull();
    },
);

/** A camp 40 m south of the meadow's middle, so a player on the meadow
 *  can stand in reach of its signal, on its approach, or past both. */
const southCamp: BurntCampSite = {
    ...burntCamps[0],
    id: "south-camp",
    name: "The south camp",
    middle: { x: 0, z: -40 },
    gateBearing: 0,
};

const guards = createQuery(LandmarkGuardTrait, HealthTrait);

/** Fells every guard standing at `southCamp`, to `by`'s credit. */
function clearSouthCamp(scene: DeepNightScene, by: Entity) {
    act(() => {
        for (const guard of scene.world.query(guards)) {
            if (guard.get(LandmarkGuardTrait)?.site !== southCamp.id) continue;
            dealDamage(requireAuthority(scene.world), guard, {
                amount: 100_000,
                source: by,
            });
        }
        scene.step(0.6);
    });
}

it(
    "shows a cleared camp's state on its approach, beside the signal in its reach, and none past its guards' wake reach",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({ second: 600, sites: [southCamp] });
        const ada = scene.join("ada", 0, -5);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        expect(screen.queryByText(/Guards back/)).toBeNull();
        clearSouthCamp(scene, ada.character);
        expect(screen.getByText(/Guards back/)).not.toBeNull();
        expect(screen.getByText(/Need help/)).not.toBeNull();
        //  Past the signal's 60 m, inside the guards' 80 m.
        act(() => {
            scene.moveTo(ada.character, 0, 28);
            scene.step(siteCardSeconds);
        });
        expect(screen.getByText("The south camp to the north")).not.toBeNull();
        expect(screen.getByText(/Guards back/)).not.toBeNull();
        expect(screen.queryByText(/Need help/)).toBeNull();
        //  Past the guards' 80 m.
        act(() => {
            scene.moveTo(ada.character, 0, 49);
            scene.step(siteCardSeconds);
        });
        expect(screen.queryByText(/^The south camp/)).toBeNull();
    },
);

it(
    "keeps a cleared camp's state on the card of another site the player stands at",
    { timeout: 30_000 },
    async () => {
        const eastCamp: BurntCampSite = {
            ...burntCamps[1],
            id: "east-camp",
            name: "The east camp",
            middle: { x: 45, z: 25 },
            gateBearing: 0,
        };
        const scene = await openDeepNight({
            second: 600,
            sites: [eastCamp, southCamp],
        });
        const ada = scene.join("ada", 0, -5);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        clearSouthCamp(scene, ada.character);
        //  In the east camp's signal reach, on the south camp's approach.
        act(() => {
            scene.moveTo(ada.character, 0, 28);
            scene.step(siteCardSeconds);
        });
        expect(screen.getByText("The east camp")).not.toBeNull();
        expect(screen.getByText(/Need help/)).not.toBeNull();
        expect(
            screen.getByText(/^The south camp to the north: Guards back/),
        ).not.toBeNull();
    },
);

it(
    "drops a camp's signal card inside a home's ring during its night, and gives it back at the night's end",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({
            second: 600,
            sites: [southCamp],
            lanterns: [[0, 10]],
        });
        const ada = scene.join("ada", 0, 10);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        expect(screen.getByText("The south camp")).not.toBeNull();
        expect(screen.getByText(/Need help/)).not.toBeNull();
        const [lantern] = scene.world.query(createQuery(LanternTrait));
        const authority = requireAuthority(scene.world);
        let siege: Entity | undefined;
        act(() => {
            const sealedRoster = spawnSealedRoster(authority, [
                readPlayerId(ada.player),
            ]);
            siege = spawn(authority, {
                position: [0, 0, 10],
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        lantern,
                        sealedRoster,
                    }),
                ],
            });
            scene.step(siteCardSeconds);
        });
        expect(screen.queryByText(/^The south camp/)).toBeNull();
        act(() => {
            const record = siege?.get(SiegeTrait);
            if (siege && record)
                setTrait(authority, siege, SiegeTrait, {
                    ...record,
                    stage: SiegeStage.Held,
                });
            scene.step(siteCardSeconds);
        });
        expect(screen.getByText("The south camp")).not.toBeNull();
    },
);

it(
    "holds a camp's card back on a page that has its night but not yet its lantern",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({ second: 600, sites: [southCamp] });
        scene.join("ada", 0, 10);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        expect(screen.getByText("The south camp")).not.toBeNull();
        act(() => {
            spawn(requireAuthority(scene.world), {
                position: [0, 0, 10],
                traits: [SiegeTrait({ stage: SiegeStage.Wave, lantern: null })],
            });
            scene.step(siteCardSeconds);
        });
        expect(screen.queryByText(/^The south camp/)).toBeNull();
    },
);

it(
    "names the direction on the card where two camps of one name are in reach",
    { timeout: 30_000 },
    async () => {
        const named = { name: "Burnt camp", gateBearing: 0 };
        const scene = await openDeepNight({
            second: 600,
            sites: [
                { ...southCamp, ...named },
                {
                    ...burntCamps[1],
                    ...named,
                    id: "east-camp",
                    middle: { x: 45, z: 25 },
                },
            ],
        });
        scene.join("ada", 20, -5);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        //  The south camp, 40 m north-west of her, is first in reach.
        expect(screen.getByText("Burnt camp to the north-west")).not.toBeNull();
    },
);

it(
    "shows no camp's state to a player inside a home's ring during its night",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({
            second: 600,
            sites: [southCamp],
            lanterns: [[0, 28]],
        });
        const ada = scene.join("ada", 0, -5);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1));
        clearSouthCamp(scene, ada.character);
        act(() => {
            scene.moveTo(ada.character, 0, 28);
            scene.step(siteCardSeconds);
        });
        expect(screen.getByText("The south camp to the north")).not.toBeNull();
        const [lantern] = scene.world.query(createQuery(LanternTrait));
        act(() => {
            //  On its roster, or the night's wall would stand ada outside.
            const authority = requireAuthority(scene.world);
            const sealedRoster = spawnSealedRoster(authority, [
                readPlayerId(ada.player),
            ]);
            spawn(authority, {
                position: [0, 0, 28],
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        lantern,
                        sealedRoster,
                    }),
                ],
            });
            scene.step(siteCardSeconds);
        });
        expect(screen.queryByText(/^The south camp/)).toBeNull();
    },
);

it(
    "offers the signal's button only while the player stands in its reach, between two picks of the card",
    { timeout: 30_000 },
    async () => {
        stubFinger();
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        const ada = scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        //  Picked at 59 m from the camp's middle, inside the signal's 60 m.
        act(() => {
            scene.moveTo(ada.character, -39, 0);
            scene.step(siteCardSeconds);
        });
        expect(
            screen.getByRole("button", { name: "Signal for help" }),
        ).not.toBeNull();
        //  At 61 m before the next pick, which the room would refuse.
        act(() => {
            scene.moveTo(ada.character, -41, 0);
            scene.step(1 / 30);
        });
        expect(
            screen.queryByRole("button", { name: "Signal for help" }),
        ).toBeNull();
    },
);

it(
    "picks the card again each half second of the world's ticks, not on every change",
    { timeout: 30_000 },
    async () => {
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        const ada = scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1 / 30));
        expect(screen.getByText("The test camp")).not.toBeNull();
        //  Walked off, the card holds its last pick for under the wait.
        act(() => {
            scene.moveTo(ada.character, -80, 0);
            scene.step(siteCardSeconds / 4);
        });
        expect(screen.getByText("The test camp")).not.toBeNull();
        act(() => scene.step(siteCardSeconds));
        expect(screen.queryByText("The test camp")).toBeNull();
    },
);

it(
    "keeps the starter chain's step at a site, with the site's signal a quiet line under it",
    { timeout: 30_000 },
    async () => {
        cards.list = [
            {
                key: "second",
                title: "Second",
                steps: [
                    { key: "chest", label: "Build a chest", isComplete: false },
                ],
            },
        ];
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1 / 30));
        expect(screen.getByText("Build a chest")).not.toBeNull();
        expect(screen.getByText("The test camp: Need help?")).not.toBeNull();
        expect(screen.getByText(/Signal from the map/)).not.toBeNull();
    },
);

it(
    "keeps the signal's button on the quiet line on a touch screen",
    { timeout: 30_000 },
    async () => {
        stubFinger();
        cards.list = [
            {
                key: "second",
                title: "Second",
                steps: [
                    { key: "chest", label: "Build a chest", isComplete: false },
                ],
            },
        ];
        const scene = await openDeepNight({ second: 600, sites: [camp] });
        scene.join("ada", 0, 0);
        const view = render(
            <WorldProvider world={scene.world}>
                <StarterObjectives />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => scene.step(1 / 30));
        expect(screen.getByText("Build a chest")).not.toBeNull();
        expect(
            screen.getByRole("button", { name: "Signal for help" }),
        ).toHaveProperty("disabled", false);
    },
);
