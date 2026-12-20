// @vitest-environment node
import { Mesh, PlaneGeometry, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { readCarBox } from "../../../src/ball/contact";
import { readColumnLight } from "../../../src/views/effects/effectSprites";
import { placeColumn, writeSetterRoof } from "../../../src/views/set/setColumn";
import { readLiftShape, setLift } from "../../../src/views/set/setCues";

//  A set's column of light as its card stands: from where the set caught
//  the ball up to the drawn ball's underside, whenever the page heard the set, its foot
//  rising after the ball, turned to face the camera round its own line.

//  A plain card: the column's sprite paints on a page's canvas.
const made: Mesh<PlaneGeometry>[] = [];
afterEach(() => {
    for (const card of made.splice(0)) card.geometry.dispose();
});

/** The ball's radius the rows draw under. */
const radius = 1;

/** Places a column `seconds` into its life from `start` up to `head`, the
 *  underside of a ball `radius` metres round. */
function place(start: Vector3, head: Vector3, seconds: number) {
    const card = new Mesh(new PlaneGeometry());
    made.push(card);
    const shape = readLiftShape(seconds);
    if (!shape) throw new Error("no column");
    const isPlaced = placeColumn(
        card,
        {
            start,
            ball: head.clone().setY(head.y + radius),
            radius,
            eye: new Vector3(0, 2, 10),
        },
        shape,
    );
    return { card, isPlaced, shape };
}

describe("a set's column", () => {
    it("stands from the set's own spot to the ball for a set heard after the ball rose", () => {
        //  The ball already 3 m up when the page heard the set.
        const start = new Vector3(1, 0.5, 0);
        const head = new Vector3(1, 3.5, 0);
        const { card, isPlaced } = place(start, head, 0);
        expect(isPlaced).toBe(true);
        expect(card.scale.y).toBeCloseTo(3);
        expect(card.scale.x).toBe(setLift.width);
        expect(card.position.toArray()).toEqual([1, 2, 0]);
    });

    it("lifts its foot after the ball and keeps its head on it", () => {
        const start = new Vector3(0, 0.5, 0);
        const head = new Vector3(0, 2.5, 0);
        const { card, shape } = place(start, head, setLift.seconds / 2);
        const foot = 0.5 + 2 * shape.foot;
        expect(card.scale.y).toBeCloseTo(2.5 - foot);
        expect(card.position.y).toBeCloseTo((foot + 2.5) / 2);
    });

    it("ends at the ball's underside, so the ball hides none of it", () => {
        const card = new Mesh(new PlaneGeometry());
        made.push(card);
        placeColumn(
            card,
            {
                start: new Vector3(0, 0.5, 0),
                ball: new Vector3(0, 4, 0),
                radius: 1.15,
                eye: new Vector3(0, 2, 10),
            },
            { foot: 0 },
        );
        expect(card.position.y + card.scale.y / 2).toBeCloseTo(4 - 1.15);
    });

    it("faces the camera round its own line", () => {
        const { card } = place(new Vector3(), new Vector3(0, 2, 0), 0);
        const normal = new Vector3(0, 0, 1).applyQuaternion(card.quaternion);
        const up = new Vector3(0, 1, 0).applyQuaternion(card.quaternion);
        expect(up.y).toBeCloseTo(1);
        expect(normal.z).toBeCloseTo(1);
    });

    it("draws nothing with no length", () => {
        const at = new Vector3(0, 1, 0);
        expect(place(at, at.clone(), 0).isPlaced).toBe(false);
    });
});

describe("a set's column's foot on the setter's roof", () => {
    const box = readCarBox();
    const roofOf = (position: Vector3, rotation: Quaternion) =>
        writeSetterRoof(new Vector3(), { position, rotation }, undefined, box);

    it("stands on the roof of the setter's box, wherever the car is drawn", () => {
        const level = new Quaternion();
        const roof = roofOf(new Vector3(2, 0.17, 1), level);
        expect(roof.y).toBeCloseTo(0.17 + box.centre.y + box.halves[1]);
        const moved = roofOf(new Vector3(5, 0.17, -3), level);
        expect(moved.x - roof.x).toBeCloseTo(3);
        expect(moved.z - roof.z).toBeCloseTo(-4);
    });

    it("turns with the car, so a car on its roof sets from under it", () => {
        const upsideDown = new Quaternion().setFromAxisAngle(
            new Vector3(0, 0, 1),
            Math.PI,
        );
        const roof = roofOf(new Vector3(0, 2, 0), upsideDown);
        expect(roof.y).toBeCloseTo(2 - box.centre.y - box.halves[1]);
    });

    it("turns by the car's own attitude, as the car is drawn, where the eased body still turns", () => {
        const upright = new Quaternion();
        //  Landing from a flip: the body eases toward upright between
        //  ticks while the car shows its attitude already.
        const easing = new Quaternion().setFromAxisAngle(
            new Vector3(0, 0, 1),
            Math.PI,
        );
        const roof = writeSetterRoof(
            new Vector3(),
            { position: new Vector3(0, 2, 0), rotation: easing },
            upright,
            box,
        );
        expect(roof.y).toBeCloseTo(2 + box.centre.y + box.halves[1]);
    });
});

describe("a set's column's light along it", () => {
    it("lights the foot on the roof and brightens to the ball", () => {
        //  The lift's shape, not the card, fades the column off the bottom.
        expect(readColumnLight(0)).toBeGreaterThanOrEqual(0.35);
        expect(readColumnLight(1)).toBe(1);
        const along = Array.from({ length: 11 }, (_, step) =>
            readColumnLight(step / 10),
        );
        for (const [index, light] of along.entries())
            if (index > 0) expect(light).toBeGreaterThan(along[index - 1] ?? 1);
    });
});
