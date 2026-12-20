// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, type ModelViewProps } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import type { Vector3 } from "three";
import { WeaponId } from "../../src/weapons/arms";
import { HeldRevolver } from "../../src/weapons/HeldRevolver";
import type { GunParts } from "../../src/weapons/heldParts";
import { readPlaces } from "./modelPlaces";

//  Each revolver refit's parts swing with the break through a reload where
//  they ride on it, and stay with the frame where they are fixed to it,
//  read from what the view draws rather than the table it reads.

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  A marker off the model's origin, so a part that turns with the
        //  hinge moves however far the engine lifts its file.
        ModelView: ({ name }: ModelViewProps) => (
            <group name={`model:${name}`} position={[0, 0.05, -0.1]} />
        ),
    };
});

it("swings every break part of each tier with the hinge through a reload, and keeps the frame's parts still", async () => {
    await readyRendererForTest();
    const onBreak = {
        [WeaponId.Revolver]: ["revolver-break"],
        [WeaponId.DoubleActionRevolver]: [
            "revolver-break",
            "revolver-double-action-break",
        ],
        [WeaponId.BlackwoodRevolver]: [
            "revolver-break",
            "revolver-double-action-break",
            "revolver-blackwood-break",
        ],
        [WeaponId.HeartwoodRevolver]: [
            "revolver-break",
            "revolver-double-action-break",
            "revolver-blackwood-break",
            "revolver-heartwood-break",
        ],
    };
    const onFrame = {
        [WeaponId.Revolver]: ["revolver"],
        [WeaponId.DoubleActionRevolver]: ["revolver", "revolver-double-action"],
        [WeaponId.BlackwoodRevolver]: ["revolver", "revolver-double-action"],
        [WeaponId.HeartwoodRevolver]: ["revolver", "revolver-double-action"],
    };
    for (const gun of Object.keys(onBreak) as (keyof typeof onBreak)[]) {
        const parts: GunParts = {
            hinge: null,
            hammer: null,
            bolt: null,
            clip: null,
            round: null,
        };
        const renderer = await create(<HeldRevolver gun={gun} parts={parts} />);
        const root = renderer.scene.instance;
        const shut = readPlaces(root);
        expect([...shut.keys()].sort()).toEqual(
            [...onBreak[gun], ...onFrame[gun], "revolver-hammer"].sort(),
        );
        /** Where each part stands in the hinge's own axes. */
        const inHinge = (places: Map<string, Vector3>) =>
            new Map(
                [...places].map(([name, at]) => [
                    name,
                    parts.hinge!.worldToLocal(at.clone()),
                ]),
            );
        const shutInHinge = inHinge(shut);
        //  Break the gun open, as a reload turns the hinge down.
        parts.hinge!.rotation.x = -1.1;
        const open = readPlaces(root);
        const openInHinge = inHinge(open);
        for (const name of onBreak[gun]) {
            expect(
                open.get(name)!.distanceTo(shut.get(name)!),
                name,
            ).toBeGreaterThan(0.001);
            expect(
                openInHinge.get(name)!.distanceTo(shutInHinge.get(name)!),
                name,
            ).toBeLessThan(1e-9);
        }
        for (const name of onFrame[gun])
            expect(open.get(name)!.distanceTo(shut.get(name)!), name).toBe(0);
        await act(() => renderer.unmount());
    }
});
