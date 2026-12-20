// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useEffect, useRef, type ReactNode } from "react";
import { afterEach, describe, expect, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    destroy,
    HealthTrait,
    readGameSeconds,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { it as worldIt, setTraitForTest } from "@spawnite/engine/testing";
import { CreatureMarks, lastMarkSeconds } from "../../src/hud/NightStrip";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";

//  Creature marks over play: held creatures read their smoothed drawn pose
//  every frame rather than stepping at tick rate or rounding to 0.1 m,
//  unsubscribing on unmount, while an unheld last creature falls back to the
//  record's coordinates.

const harness = vi.hoisted(() => ({
    frames: new Set<() => void>(),
    poses: new Map<Entity, { x: number; y: number; z: number }>(),
    markers: new Map<
        string,
        { x: number; y: number; z: number; entity?: Entity }
    >(),
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InCanvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
    useUnscaledFrame: (callback: () => void) => {
        const ref = useRef(callback);
        ref.current = callback;
        useEffect(() => {
            const run = () => ref.current();
            harness.frames.add(run);
            return () => {
                harness.frames.delete(run);
            };
        }, []);
    },
    readDrawnPose: (
        _world: unknown,
        entity: Entity,
        out: { position: { set: (x: number, y: number, z: number) => void } },
    ) => {
        const pose = harness.poses.get(entity);
        if (!pose) return null;
        out.position.set(pose.x, pose.y, pose.z);
        return out;
    },
    WorldMarker: ({
        x,
        y,
        z,
        occlusionIgnore,
    }: {
        x: number;
        y: number;
        z: number;
        occlusionIgnore?: readonly Entity[];
    }) => {
        const entity = occlusionIgnore?.[0];
        const key = entity ? String(entity) : "last";
        harness.markers.set(key, { x, y, z, entity });
        return null;
    },
}));

afterEach(() => {
    harness.frames.clear();
    harness.poses.clear();
    harness.markers.clear();
});

const runFrame = () =>
    act(() => {
        for (const frame of [...harness.frames]) frame();
    });

describe("creature world markers", () => {
    worldIt(
        "update two held creatures independently every frame from readDrawnPose and unsubscribe on unmount",
        ({ createTestWorld }) => {
            const { world } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, wave: 2, waves: 3 }),
                ],
            });
            const runnerA = spawn(authority, {
                position: [12, 0, 0],
                traits: [
                    SiegeShadeTrait({ siege, isRunner: true }),
                    HealthTrait({ current: 10, maximum: 10 }),
                ],
            });
            const runnerB = spawn(authority, {
                position: [-6, 0, 4],
                traits: [
                    SiegeShadeTrait({ siege, isRunner: true }),
                    HealthTrait({ current: 10, maximum: 10 }),
                ],
            });
            harness.poses.set(runnerA, { x: 12.02, y: 0.5, z: -1.03 });
            harness.poses.set(runnerB, { x: -5.94, y: 0.2, z: 4.07 });
            const view = render(
                <WorldProvider world={world}>
                    <CreatureMarks siege={siege} />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);

            expect(harness.frames.size).toBe(2);
            runFrame();
            expect(harness.markers.get(String(runnerA))).toMatchObject({
                entity: runnerA,
                x: 12.02,
                y: 2.9,
                z: -1.03,
            });
            expect(harness.markers.get(String(runnerB))).toMatchObject({
                entity: runnerB,
                x: -5.94,
                y: 2.6,
                z: 4.07,
            });

            //  Advance drawn poses between simulation ticks without calling step().
            harness.poses.set(runnerA, { x: 12.045, y: 0.5, z: -1.06 });
            harness.poses.set(runnerB, { x: -5.91, y: 0.2, z: 4.11 });
            runFrame();
            expect(harness.markers.get(String(runnerA))).toMatchObject({
                entity: runnerA,
                x: 12.045,
                y: 2.9,
                z: -1.06,
            });
            expect(harness.markers.get(String(runnerB))).toMatchObject({
                entity: runnerB,
                x: -5.91,
                y: 2.6,
                z: 4.11,
            });
            expect(harness.frames.size).toBe(2);

            view.unmount();
            expect(harness.frames.size).toBe(0);
        },
    );

    worldIt(
        "transitions from a held last creature to static record coordinates when it leaves the page",
        ({ createTestWorld }) => {
            const { world, step } = createTestWorld({ plugins: [] });
            const authority = requireAuthority(world);
            const start = readGameSeconds(world);
            const siege = spawn(authority, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        lastAtSeconds: start,
                        lastX: 39,
                        lastY: 1,
                        lastZ: -2,
                    }),
                ],
            });
            const last = spawn(authority, {
                position: [10, 0, 0],
                traits: [
                    SiegeShadeTrait({ siege }),
                    HealthTrait({ current: 10, maximum: 10 }),
                ],
            });
            setTraitForTest(siege, SiegeTrait, {
                lastAtSeconds: start,
                last,
            });
            harness.poses.set(last, { x: 10.04, y: 0.25, z: -0.55 });
            const view = render(
                <WorldProvider world={world}>
                    <CreatureMarks siege={siege} />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);

            act(() => {
                while (readGameSeconds(world) - start < lastMarkSeconds) step();
            });
            expect(harness.frames.size).toBe(1);
            runFrame();
            expect(harness.markers.get(String(last))).toMatchObject({
                entity: last,
                x: 10.04,
                y: 2.65,
                z: -0.55,
            });

            //  Creature leaves the page's interest: frame hook unsubscribes
            //  and the marker falls back to the record's coordinates.
            harness.markers.clear();
            act(() => {
                destroy(authority, last);
                step();
            });
            expect(harness.frames.size).toBe(0);
            expect(harness.markers.get("last")).toMatchObject({
                entity: undefined,
                x: 39,
                y: 3.4,
                z: -2,
            });
        },
    );
});
