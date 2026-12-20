// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type WindowProps } from "@spawnite/engine";
import {
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { forgetChapterEnds, showChapterEnd } from "../../src/farm/bookStore";
import { GuideStep, GuideTrait, villageCheer } from "../../src/farm/guide";
import { JobTrait } from "../../src/farm/jobs";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { RouteEnd } from "../../src/farm/RouteEnd";
import { routeMapNames } from "../../src/farm/RouteCards";
import { routeMaps } from "../../src/farm/route";
import { findHand, openWorkingFarm } from "./farmJobYard";
import { it, openFarm, openMap } from "./farmyard";

//  A window lives in the HUD layer, in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Window: ({ open, title, children }: WindowProps) =>
            open ? (
                <section role="dialog" aria-label={title}>
                    {children}
                </section>
            ) : null,
    };
});

//  jsdom lays nothing out, so the cards' scroll fade has no size to watch.
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe = vi.fn();
        disconnect = vi.fn();
    },
);
afterAll(() => vi.unstubAllGlobals());

/** The farm's chapter end, or null where none shows. */
const findChapterEnd = () =>
    screen.queryByRole("dialog", { name: "Farm complete" });

it(
    "closes the chapter end once the player leaves the map it showed on",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openWorkingFarm(scene);
        onTestFinished(forgetChapterEnds);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <RouteEnd />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => stepSeconds(yard.farm, villageCheer.leadSeconds + 0.2));
        expect(findChapterEnd()).not.toBeNull();

        //  A road moves the map on before the page switches scenes.
        act(() => {
            setTrait(
                requireAuthority(yard.farm.world),
                yard.farm.world,
                FarmMapTrait,
                { map: FarmMap.Village },
            );
            stepSeconds(yard.farm, 0.1);
        });

        expect(findChapterEnd()).toBeNull();
    },
);

it(
    "opens no chapter end once the hand's job ended before it",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openWorkingFarm(scene);
        onTestFinished(forgetChapterEnds);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <RouteEnd />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const hand = findHand(yard);
        if (!hand) throw new Error("no hand on the farm");
        removeTrait(requireAuthority(yard.farm.world), hand, JobTrait);

        act(() => stepSeconds(yard.farm, villageCheer.leadSeconds + 0.2));

        expect(findChapterEnd()).toBeNull();
    },
);

it.for([
    {
        ended: FarmMap.Farm,
        next: FarmMap.Village,
        at: GuideStep.MeetElder,
        title: "Farm complete",
        line: "Next: the village. The road is open.",
    },
    {
        ended: FarmMap.Village,
        next: FarmMap.Harbour,
        at: GuideStep.MeetHarbour,
        title: "Village complete",
        line: "Next: the harbour. The road is open.",
    },
    {
        ended: FarmMap.Harbour,
        next: FarmMap.Mine,
        at: GuideStep.TravelMine,
        title: "Harbour complete",
        line: "Next: the mine. The road is open.",
    },
])(
    "hands $ended over to $next: its words, its card complete, the next now",
    { timeout: 60_000 },
    async ({ ended, next, at, title, line }, { scene }) => {
        const yard = await openFarm(scene);
        onTestFinished(forgetChapterEnds);
        for (const map of routeMaps.slice(1, routeMaps.indexOf(next) + 1))
            openMap(yard, map);
        setTrait(
            requireAuthority(yard.farm.world),
            yard.farm.world,
            GuideTrait,
            {
                step: at,
            },
        );
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <RouteEnd />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => {
            showChapterEnd(ended, 0);
            stepSeconds(yard.farm, 0.1);
        });

        const end = within(screen.getByRole("dialog", { name: title }));
        expect(end.getByText(line)).toBeTruthy();
        const card = (map: FarmMap) =>
            end.getByRole("listitem", { name: routeMapNames[map] });
        expect(within(card(ended)).getByText("Complete")).toBeTruthy();
        expect(within(card(next)).getByText("Now")).toBeTruthy();
        expect(end.getAllByText("Now")).toHaveLength(1);
        expect(end.getByRole("button", { name: "Continue" })).toBeTruthy();
    },
);
