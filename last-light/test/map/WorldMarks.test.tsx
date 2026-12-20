// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, onTestFinished, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import { WorldProvider } from "@spawnite/engine";
import { MarkViews } from "../../src/map/WorldMarks";
import { useObjectivePlace } from "../../src/hud/objectivePlaces";
import { StepPlace } from "../../src/hud/stepPlace";
import { useMapMarks } from "../../src/map/mapMarks";
import { useHammer } from "../../src/home/toolStore";

//  The world's marks against the hammer's panels: an objective or a
//  waypoint off the screen holds the screen's edge with the hammer out as
//  without it, since the engine keeps a mark off the hammer's Panels. The
//  engine's marker draws in a canvas; here it draws its props.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    WorldMarker: ({
        label,
        clampToEdge = true,
    }: {
        label?: string;
        clampToEdge?: boolean;
        children?: ReactNode;
    }) => <div data-label={label} data-clamps={String(clampToEdge)} />,
}));

afterEach(() => {
    useObjectivePlace.setState({ shown: null, stand: null });
    useMapMarks.setState({ waypoint: null });
    useHammer.setState({ isHolding: false });
});

/** Whether each mark drawn holds at the screen's edge, by its label. */
function readClamps(view: ReturnType<typeof render>) {
    return [...view.container.querySelectorAll("[data-clamps]")].map((mark) => [
        mark.getAttribute("data-label"),
        mark.getAttribute("data-clamps"),
    ]);
}

describe("the world's marks", () => {
    it("hold the objective and the waypoint at the screen's edge with the hammer out too", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({});
        useObjectivePlace.setState({
            shown: { place: StepPlace.Home, x: 10, y: 0, z: 0 },
        });
        useMapMarks.setState({ waypoint: { x: 20, z: 0 } });
        const view = render(
            <WorldProvider world={world}>
                <MarkViews />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        expect(readClamps(view).map(([, clamps]) => clamps)).toEqual([
            "true",
            "true",
        ]);
        act(() => useHammer.setState({ isHolding: true }));
        expect(readClamps(view).map(([, clamps]) => clamps)).toEqual([
            "true",
            "true",
        ]);
        act(() => useHammer.setState({ isHolding: false }));
        expect(readClamps(view).map(([, clamps]) => clamps)).toEqual([
            "true",
            "true",
        ]);
    });
});
