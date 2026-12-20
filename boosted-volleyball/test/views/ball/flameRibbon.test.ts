// @vitest-environment node
import {
    BufferAttribute,
    DoubleSide,
    FrontSide,
    Texture,
    Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createBallRim } from "../../../src/views/ball/ballRim";
import { createHitRingCard } from "../../../src/views/ball/hitRing";
import {
    createFlameRibbon,
    writeFlameRibbon,
} from "../../../src/views/ball/flameRibbon";

//  The lit flight's tail and rim draw with one material each, which the
//  loading screen's copy builds, and each keeps its own look on its mesh
//  for that material's uniforms to read as it draws. The tail starts at the
//  ball's leading side and lies over the ball.

//  Node paints no canvas, so the ring's sprite is blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});

/** A ball flying along +x, its newest point at x 10 and one every half
 *  metre back from it, 2 m up. */
const flight = Array.from(
    { length: 12 },
    (_, index) => new Vector3(10 - index * 0.5, 2, 0),
);

/** The ribbon's laid vertices: each pair's middle, and the `flame`
 *  attribute's along, edge and squareness. */
function readLaid(ribbon: ReturnType<typeof createFlameRibbon>) {
    const { geometry } = ribbon.mesh;
    const position = geometry.getAttribute("position") as BufferAttribute;
    const flame = geometry.getAttribute("flame") as BufferAttribute;
    const pairs = geometry.drawRange.count / 6 + 1;
    return Array.from({ length: pairs }, (_, pair) => ({
        middle: new Vector3(
            (position.getX(pair * 2) + position.getX(pair * 2 + 1)) / 2,
            (position.getY(pair * 2) + position.getY(pair * 2 + 1)) / 2,
            (position.getZ(pair * 2) + position.getZ(pair * 2 + 1)) / 2,
        ),
        width: new Vector3(
            position.getX(pair * 2),
            position.getY(pair * 2),
            position.getZ(pair * 2),
        ).distanceTo(
            new Vector3(
                position.getX(pair * 2 + 1),
                position.getY(pair * 2 + 1),
                position.getZ(pair * 2 + 1),
            ),
        ),
        along: flame.getX(pair * 2),
        square: flame.getZ(pair * 2),
    }));
}

describe("the lit flight's tail and rim", () => {
    it("share one material each, whatever the quality", () => {
        expect(createFlameRibbon().mesh.material).toBe(
            createFlameRibbon().mesh.material,
        );
        expect(createBallRim({ isLow: true }).mesh.material).toBe(
            createBallRim({ isLow: false }).mesh.material,
        );
    });

    it("draw in one pass each, the tail's two faces included", () => {
        const tail = createFlameRibbon().mesh.material;
        expect(tail.side === DoubleSide ? tail.forceSinglePass : true).toBe(
            true,
        );
        expect(createBallRim({ isLow: false }).mesh.material.side).toBe(
            FrontSide,
        );
    });

    it("share the heavy ring's shader with its loading screen copy", () => {
        //  A node material's program follows its nodes, so a copy with
        //  nodes of its own would warm a program play never draws.
        const [warm, live] = [createHitRingCard(), createHitRingCard()];
        expect(live.material.colorNode).toBe(warm.material.colorNode);
        expect(live.material.opacityNode).toBe(warm.material.opacityNode);
        //  Each keeps its own colour and opacity.
        expect(live.material).not.toBe(warm.material);
    });

    it("keep each one's look on its own mesh", () => {
        const [hot, cool] = [createFlameRibbon(), createFlameRibbon()];
        hot.look.opacity.value = 1;
        cool.look.opacity.value = 0.2;
        expect(hot.mesh.userData.flameLook).toBe(hot.look);
        expect(cool.mesh.userData.flameLook).toBe(cool.look);
        const rim = createBallRim({ isLow: false });
        expect(rim.mesh.userData.rimLook).toBe(rim.look);
    });

    it("rounds the rim with fewer faces at Low", () => {
        const faces = (isLow: boolean) =>
            createBallRim({ isLow }).mesh.geometry.index?.count ?? 0;
        expect(faces(true)).toBeLessThan(faces(false) / 2);
    });
});

describe("writeFlameRibbon", () => {
    it("starts a radius ahead of the ball, lies over it on the eye's side, and thins to nothing at its tail", () => {
        const ribbon = createFlameRibbon();
        const eye = new Vector3(5, 2, 20);
        const ballShare = writeFlameRibbon(ribbon, flight, 12, eye, {
            radius: 1,
            halfWidth: 1,
        });
        const laid = readLaid(ribbon);
        expect(laid).toHaveLength(13);
        const [head, centre] = [laid[0], laid[1]];
        //  Ahead of the newest point along the flight, a radius nearer the
        //  eye.
        expect(head?.middle.x).toBeCloseTo(11 - 1 * (6 / Math.hypot(6, 20)), 1);
        expect(head?.middle.z).toBeGreaterThan(0.9);
        expect(head?.width).toBeLessThan(centre?.width ?? 0);
        expect(centre?.width).toBeCloseTo(2);
        expect(laid.at(-1)?.width).toBeCloseTo(0);
        expect(head?.along).toBe(0);
        expect(laid.at(-1)?.along).toBeCloseTo(1);
        //  The ball's two radii of a 6.5 m ribbon.
        expect(ballShare).toBeCloseTo(2 / 6.5, 2);
    });

    it("marks itself end on where the eye looks along the flight", () => {
        const ribbon = createFlameRibbon();
        writeFlameRibbon(ribbon, flight, 12, new Vector3(-30, 2.2, 0), {
            radius: 1,
            halfWidth: 1,
        });
        for (const { square } of readLaid(ribbon))
            expect(square).toBeLessThan(0.01);
        //  Square on to the sixth point, at x 7.5.
        writeFlameRibbon(ribbon, flight, 12, new Vector3(7.5, 2, 20), {
            radius: 1,
            halfWidth: 1,
        });
        expect(readLaid(ribbon)[6]?.square).toBeGreaterThan(0.99);
    });

    it("draws nothing under two points", () => {
        const ribbon = createFlameRibbon();
        writeFlameRibbon(ribbon, flight, 1, new Vector3(0, 0, 10), {
            radius: 1,
            halfWidth: 1,
        });
        expect(ribbon.mesh.geometry.drawRange.count).toBe(0);
    });
});
