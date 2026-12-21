// @vitest-environment jsdom
import { render, renderHook } from "@testing-library/react";
import { gameTime } from "@spawnite/engine/nodes";
import { createElement, Suspense } from "react";
import { BufferGeometry } from "three";
import type { Node } from "three/webgpu";
import { expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { composeSeaside } from "../../../src/views/venue/seasideAssembly";
import {
    FlightLoader,
    useVenueResources,
} from "../../../src/views/venue/Venue";
import {
    createBeamMaterial,
    createHaloMaterial,
    createStreakMaterial,
    createTurningMaterials,
    createTrainMaterials,
} from "../../../src/views/venue/venueMaterials";

function readsClock(root: Node | null) {
    const seen = new Set<Node>();
    function visit(node: Node): boolean {
        if (Object.is(node, gameTime)) return true;
        if (seen.has(node)) return false;
        seen.add(node);
        return Array.from(node.getChildren()).some(visit);
    }
    return root !== null && visit(root);
}

it("holds the fair, beams and lights still with reduced motion on every screen", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    for (const options of [undefined, { reducedMotion: true }]) {
        const rides = createTurningMaterials(numbers, options);
        const train = createTrainMaterials(
            numbers,
            { x: 104, z: 114, yaw: 0 },
            options,
        );
        for (const material of [
            train.matte,
            train.glow,
            rides.matte,
            rides.glow,
            createBeamMaterial(0.6, 1, options),
            createHaloMaterial(0.6, options),
            createStreakMaterial(options),
        ]) {
            expect(
                readsClock(material.positionNode) ||
                    readsClock(material.colorNode),
                material.name,
            ).toBe(!options);
            material.dispose();
        }
        train.track.dispose();
    }
});

it("keeps the court, home and flight uploads when switching screens", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const play = composeSeaside([], new Map(), numbers, true);
    const home = composeSeaside([], new Map(), numbers, true);
    const course = composeSeaside([], new Map(), numbers, true);
    play.coaster = { x: 1, z: 1, yaw: 0 };
    course.coaster = { ...play.coaster };
    course.parts.matte = new BufferGeometry();
    const disposeCourse = vi.spyOn(course.parts.matte, "dispose");
    const court = new BufferGeometry();
    const beach = new BufferGeometry();
    play.parts.matte = court;
    home.parts.matte = beach;
    const disposeCourt = vi.spyOn(court, "dispose");
    const disposeBeach = vi.spyOn(beach, "dispose");
    const { result, rerender, unmount } = renderHook(
        ({ menu, training }) =>
            useVenueResources(
                play,
                menu ? home : undefined,
                numbers,
                true,
                false,
                training ? course : undefined,
            ),
        { initialProps: { menu: true, training: false } },
    );
    const kit = result.current.kit;
    const train = result.current.train;
    expect(train).not.toBeNull();
    rerender({ menu: true, training: true });
    for (const menu of [false, false, true]) {
        rerender({ menu, training: true });
        expect(result.current.kit).toBe(kit);
        expect(result.current.train).toBe(train);
        expect(disposeBeach).not.toHaveBeenCalled();
        expect(disposeCourt).not.toHaveBeenCalled();
        expect(disposeCourse).not.toHaveBeenCalled();
    }
    unmount();
    expect(disposeCourse).toHaveBeenCalledOnce();
    expect(disposeCourt).toHaveBeenCalledOnce();
    expect(disposeBeach).toHaveBeenCalledOnce();
});

const pending = vi.hoisted(() => new Promise<never>(() => undefined));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    useModel: () => {
        throw pending;
    },
}));

it("keeps the court and a return home visible while the flight is loading", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const play = composeSeaside([], new Map(), numbers, true);
    const publish = vi.fn();
    const scene = (screen: string) =>
        createElement(
            Suspense,
            { fallback: "no venue" },
            screen,
            createElement(FlightLoader, { numbers, low: true, play, publish }),
        );
    const { container, rerender } = render(scene("court"));
    expect(container.textContent).toBe("court");
    rerender(scene("home"));
    expect(container.textContent).toBe("home");
    expect(publish).not.toHaveBeenCalled();
});
