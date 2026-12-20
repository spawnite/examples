// @vitest-environment node
import { expect, it } from "vitest";
import { Quaternion } from "three";
import type { InstancePlacement } from "@spawnite/engine";
import {
    packPlacements,
    unpackPlacements,
} from "../../src/forest/forestTransfer";

//  The packing the forest's worker hands its lists back in, on a few
//  copies; the valley's whole planting through it is forestPlanting.test.ts's.

it("carries every field the planting writes, copy for copy, through a structured clone", () => {
    const tree = {
        stand: [
            { position: [1, 2, 3], yawRadians: 0.5, scale: 1.25 },
            { position: [-0, 0.1, 1e-9], yawRadians: -2, scale: [1, 2, 3] },
        ],
        rocks: [
            [
                {
                    position: [4, 5, 6],
                    rotation: new Quaternion(0, 0.6, 0, 0.8),
                    scale: 2,
                },
            ],
            [],
        ],
        seated: [
            {
                position: [7, 8, 9],
                yawRadians: 1,
                scale: 1,
                rotation: new Quaternion(1, 0, 0, 0),
            },
            { position: [0, 0, 0] },
        ],
    };
    const packed = structuredClone(packPlacements(tree as never));
    const back = unpackPlacements(packed) as unknown as typeof tree;
    expect(back).toEqual(tree);
    expect(back.rocks[0][0].rotation).toBeInstanceOf(Quaternion);
    expect(Object.is(back.stand[1].position[0], -0)).toBe(true);
    expect(back.rocks[0][0]).not.toHaveProperty("yawRadians");
});

it("refuses a field it would drop, a rotation that is not a quaternion, and a copy that is no plain object", () => {
    const tinted: InstancePlacement = { position: [0, 0, 0], tint: "#ff0000" };
    expect(() => packPlacements([tinted])).toThrow(/no "tint"/);
    const turned = {
        position: [0, 0, 0],
        rotation: [0, 0, Math.PI],
    } as unknown as InstancePlacement;
    expect(() => packPlacements([turned])).toThrow(/only as a Quaternion/);
    class Painted {
        position = [0, 0, 0];
        get tint() {
            return "#ff0000";
        }
    }
    expect(() =>
        packPlacements([new Painted() as unknown as InstancePlacement]),
    ).toThrow(/plain copies alone/);
});
