// @vitest-environment node
import { act } from "@react-three/test-renderer";
import { useWorld, useWorldRead } from "@spawnite/engine";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect, type ReactNode } from "react";
import { expect, vi } from "vitest";
import { isPressedNow } from "../../src/farm/guide";
import { GoalMarker } from "../../src/kits/diorama-village";
import {
    it,
    openFarm,
    readPlotSide,
    readPosition,
    ripen,
    standAt,
    type Farmyard,
} from "./farmyard";

//  The kit's marker shrinks its picture away while its caller says so,
//  here while the ripe plot's own prompt shows, and grows it back only
//  once the player has stayed away for a beat.

/** How many times the picture's plate has mounted, and whether it
 *  stands now. */
const plate = { mounts: 0, isShown: false };

//  A plate draws DOM, which the scene's renderer has no place for, so
//  its mount is counted rather than drawn.
const recordPlate = vi.hoisted(
    () =>
        function PlateRecord(_props: { children: ReactNode }) {
            useLayoutEffect(() => {
                plate.mounts += 1;
                plate.isShown = true;
                return () => {
                    plate.isShown = false;
                };
            }, []);
            return null;
        },
);

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: recordPlate,
}));

//  The farm mounted headless takes some seconds on a cold worker.
const timeout = 120_000;
const tick = 1 / 60;

/** The marker over the yard's ripe plot, hidden while the player's press
 *  goes to the plot, as the guide's callers pass it, and a step that
 *  stands the player and draws `seconds` of frames. */
async function markRipePlot(yard: Farmyard) {
    const { x, y, z } = readPosition(yard.plot);
    const { plot } = yard;
    plate.mounts = 0;
    function PlotMarker() {
        const world = useWorld();
        const isAtPlot = useWorldRead(() => isPressedNow(world, plot));
        return (
            <GoalMarker
                position={[x, y, z]}
                image={undefined}
                label="Wheat"
                size={10}
                hidden={isAtPlot}
            />
        );
    }
    const view = await renderViewForTest(yard.farm.world, plot, PlotMarker);
    return async (position: Parameters<typeof standAt>[1], seconds: number) => {
        await standAt(yard, position);
        await act(() => view.advanceFrames(Math.round(seconds / tick), tick));
    };
}

/** A step east of `plot`'s side, out of every press's reach. */
function readAway(plot: Farmyard["plot"]): Parameters<typeof standAt>[1] {
    const [x, y, z] = readPlotSide(plot);
    return [x + 3, y, z];
}

it(
    "shrinks the picture away while its caller hides it",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        const standFor = await markRipePlot(yard);

        await standFor(readPlotSide(yard.plot), 0.5);

        expect(plate.isShown).toBe(false);
    },
);

it(
    "grows the picture back a beat after the player steps away",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        const standFor = await markRipePlot(yard);
        await standFor(readPlotSide(yard.plot), 0.5);

        await standFor(readAway(yard.plot), 0.05);
        expect(plate.isShown).toBe(false);

        await standFor(readAway(yard.plot), 1);
        expect(plate.isShown).toBe(true);
    },
);

it(
    "keeps the picture away through a quick step off and back",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        const standFor = await markRipePlot(yard);
        await standFor(readPlotSide(yard.plot), 0.5);
        const mounts = plate.mounts;

        await standFor(readAway(yard.plot), 0.2);
        await standFor(readPlotSide(yard.plot), 0.5);

        expect(plate.mounts).toBe(mounts);
        expect(plate.isShown).toBe(false);
    },
);

it(
    "draws no picture for a marker that mounts at its own press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        await standAt(yard, readPlotSide(yard.plot));

        const standFor = await markRipePlot(yard);
        await standFor(readPlotSide(yard.plot), 0.5);

        expect(plate.mounts).toBe(0);
    },
);
