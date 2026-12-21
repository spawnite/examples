// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { Vector3 } from "three";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { useObjectivePlace } from "../../src/hud/objectivePlaces";
import { StepPlace } from "../../src/hud/stepPlace";
import { bandOneFort } from "../../src/landmarks/sites";
import { SiteSignalsTrait } from "../../src/map/signals.plugin";
import { CompassStrip } from "../../src/map/CompassStrip";
import { gameValley } from "../../src/lantern/valley";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { useMapScreen } from "../../src/map/MapScreen";
import { useMapMarks } from "../../src/map/mapMarks";
import { spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The compass on the HUD: the waypoint and the Pine's event ride on it,
//  and the strip gives way while the map, which shows every bearing itself,
//  is open.
//  The HUD layer lives in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

afterEach(() => {
    useMapScreen.setState({ isOpen: false, showsClaims: false });
    useMapMarks.getState().clearWaypoint();
    useObjectivePlace.setState({ shown: null });
});

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

it(
    "carries the waypoint, and gives way while the map is open",
    { timeout },
    async () => {
        const night = await openNight({ second: 300 });
        act(() => useMapMarks.getState().setWaypoint(40, -60));
        const view = render(
            <WorldProvider world={night.world}>
                <CompassStrip />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        expect(
            document.querySelector("[data-compass-marker='waypoint']"),
        ).not.toBeNull();
        act(() => useMapScreen.setState({ isOpen: true }));
        expect(document.querySelector("[data-compass]")).toBeNull();
        act(() => useMapScreen.setState({ isOpen: false }));
        expect(document.querySelector("[data-compass]")).not.toBeNull();
    },
);

it(
    "carries the Pine's event from its ring to its end",
    { timeout },
    async () => {
        const night = await openNight({ second: 300 });
        const writer = requireAuthority(night.world);
        const siege = spawn(writer, {
            position: [gameValley.pine.x, 0, gameValley.pine.z],
            traits: [
                SiegeTrait({
                    stage: SiegeStage.Ready,
                    stageEndAtSeconds: 480,
                    waves: 3,
                }),
                PineEventTrait({}),
            ],
        });
        const view = render(
            <WorldProvider world={night.world}>
                <CompassStrip />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => night.step(1 / 60));
        const marker = "[data-compass-marker='pine-event']";
        //  The gather's countdown rides beside the mark (B-12).
        expect(document.querySelector(marker)?.textContent).toMatch(/\d:\d\d/);
        act(() => {
            const record = siege.get(SiegeTrait);
            if (record)
                setTrait(writer, siege, SiegeTrait, {
                    ...record,
                    stage: SiegeStage.Held,
                });
            night.step(1 / 60);
        });
        expect(document.querySelector(marker)).toBeNull();
    },
);

it(
    "carries a signalled site from anywhere, in the flare's ring with its countdown",
    { timeout },
    async () => {
        const night = await openNight({ second: 300 });
        const writer = requireAuthority(night.world);
        spawn(writer, {
            traits: [
                SiteSignalsTrait({
                    signals: [
                        {
                            site: bandOneFort.id,
                            endsAtSeconds: readUnixSeconds(night.world) + 100,
                        },
                    ],
                }),
            ],
        });
        const view = render(
            <WorldProvider world={night.world}>
                <CompassStrip />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const mark = document.querySelector(
            `[data-compass-marker='signal-${bandOneFort.id}']`,
        );
        expect(mark).not.toBeNull();
        expect(mark?.textContent).toContain("1:40");
        //  Its plain landmark mark gives way to it.
        expect(
            document.querySelector(
                `[data-compass-marker='landmark-${bandOneFort.id}']`,
            ),
        ).toBeNull();
    },
);

it(
    "carries the home and the objective with no error from React",
    { timeout },
    async () => {
        const night = await openNight({ second: 300, lanterns: [] });
        joinKeeper(night.world, { name: "ada", position: new Vector3() });
        spawnTestLantern(night.world, {
            position: [60, 0, 0],
            planter: "ada",
        });
        useObjectivePlace.setState({
            shown: { place: StepPlace.Pine, x: 0, y: 0, z: -80 },
        });
        const reported = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        onTestFinished(() => reported.mockRestore());
        const view = render(
            <WorldProvider world={night.world}>
                <CompassStrip />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        for (const id of ["home", "objective"])
            expect(
                document.querySelector(`[data-compass-marker='${id}'] g path`),
            ).not.toBeNull();
        expect(reported.mock.calls).toEqual([]);
    },
);
