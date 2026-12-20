// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import {
    addTrait,
    createGroundSurface,
    GroundTrait,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import {
    it,
    setUnixSeconds,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { drawPosesForTest } from "@spawnite/engine/testing/page";
import type { Object3D, Vector2, Vector4 } from "three";
import { expect, vi } from "vitest";
import { HomeFadeTrait, homeFadeSeconds } from "../../src/home/fade";
import { fadeKey } from "../../src/home/fadeLook";
import { SweepGrounds } from "../../src/home/HomeFadeDraw";
import { arrival, departure } from "../../src/night/arrival";
import { groundBeatKey } from "../../src/night/groundMaterial";
import { StandIn } from "../standIn";

//  A sweep's ground between the room's steps: its edge, its front and its
//  roots' glow read the page's drawn clock, so they move on every frame
//  rather than at the room's 20 steps a second, and hold on a frame that
//  draws no time.

/** A sweep's ground at unix 1000, out since `outAt` and back since
 *  `backAt`, or still out at -1: drawn in two frames a quarter of a 60th
 *  apart with no step of the room's between them, then once more with no
 *  time drawn. Each frame's edge and front, from its sweep, and its roots'
 *  glow, from its beat. */
async function readGroundFrames(
    world: WritableWorld,
    { outAt, backAt = -1 }: { outAt: number; backAt?: number },
) {
    const writer = requireAuthority(world);
    const floor = spawn(writer, { position: [0, 0, 0], traits: [] });
    addTrait(writer, floor, GroundTrait, { surface: createGroundSurface() });
    const lantern = spawn(writer, { traits: [] });
    setUnixSeconds(world, 1000);
    spawn(writer, {
        traits: [
            HomeFadeTrait({
                siege: null,
                lantern,
                radius: 10,
                outAtSeconds: outAt,
                backAtSeconds: backAt,
            }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <SweepGrounds />
            <StandIn entity={lantern} />
        </WorldProvider>,
    );
    await act(() => vi.waitFor(() => drawPosesForTest(world, { seconds: 0 })));
    const readFrame = async (seconds: number) => {
        await act(async () => {
            drawPosesForTest(world, { seconds });
            await renderer.advanceFrames(1, seconds);
        });
        let read = { edge: Number.NaN, front: Number.NaN, glow: Number.NaN };
        renderer.scene.instance.traverse((object: Object3D) => {
            if (object.name !== "home-sweep-ground") return;
            const sweep = object.userData[fadeKey] as Vector4;
            const beat = object.userData[groundBeatKey] as Vector2;
            read = { edge: sweep.z, front: sweep.w, glow: beat.x };
        });
        return read;
    };
    const first = await readFrame(1 / 240);
    const second = await readFrame(1 / 240);
    const held = await readFrame(0);
    await act(() => renderer.unmount());
    return { first, second, held };
}

it("spreads a sweep's ground and moves its front on every frame between the room's steps", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    //  A third into the ground's spread, where its front still grows.
    const { from, to } = arrival.ground;
    const { first, second, held } = await readGroundFrames(
        createTestWorld().world,
        { outAt: 1000 - (from + (to - from) / 3) },
    );
    expect(second.edge - first.edge).toBeGreaterThan(1e-4);
    expect(second.front - first.front).toBeGreaterThan(1e-5);
    //  A frame that draws no time holds the ground where it stood.
    expect(held).toEqual(second);
});

it("dims a sweep's roots on every frame between the room's steps", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    //  Halfway through the roots' settle to their rest.
    const { from, to } = arrival.groundSettle;
    const { first, second } = await readGroundFrames(createTestWorld().world, {
        outAt: 1000 - (from + to) / 2,
    });
    expect(first.glow - second.glow).toBeGreaterThan(1e-5);
});

it("draws a sweep's ground back on every frame between the room's steps at its dawn", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    //  A third into the ground's draw back, its front still burning.
    const { from, to } = departure.ground;
    const { first, second, held } = await readGroundFrames(
        createTestWorld().world,
        {
            outAt: 900,
            backAt: 1000 - (from + (to - from) / 3) * homeFadeSeconds,
        },
    );
    expect(first.edge - second.edge).toBeGreaterThan(1e-4);
    expect(second.front).not.toBe(first.front);
    expect(held).toEqual(second);
});
