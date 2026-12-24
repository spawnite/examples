import { cosine, sine } from "@spawnite/engine/core";
import { Color, IcosahedronGeometry, Vector3 } from "three";
import {
    addBox,
    addLathe,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { hashPoint } from "../../views/scatter";
import { addBough } from "./crown";

// The market camera looks north at 40° down. The crown keeps its leaves and
// blossom on the side it sees.
const pitch = (40 * Math.PI) / 180;
const towardCamera = new Vector3(0, sine(pitch), cosine(pitch));

interface Lobe {
    centre: Point;
    size: Point;
}

// A round, clipped dome reads apart from the lime's open fans. The middle
// lobes sit forward so the islander's face stays clear behind them.
const lobes: Lobe[] = [
    { centre: [0, 1.86, 1.42], size: [1.12, 0.84, 0.8] },
    { centre: [-0.78, 1.74, 1.42], size: [0.77, 0.68, 0.72] },
    { centre: [0.78, 1.74, 1.42], size: [0.77, 0.68, 0.72] },
    { centre: [-0.5, 2.18, 1.46], size: [0.74, 0.6, 0.62] },
    { centre: [0.52, 2.2, 1.48], size: [0.74, 0.58, 0.62] },
    { centre: [0, 1.55, 1.72], size: [0.86, 0.56, 0.62] },
    { centre: [-1.12, 1.52, 1.66], size: [0.5, 0.46, 0.5] },
    { centre: [1.12, 1.52, 1.66], size: [0.5, 0.46, 0.5] },
];

const deep = new Color("#0f4a2b");
const leafy = new Color("#2f8f2c");
const sunlit = new Color("#86c832");

/** How far a point sits inside the crown, below 1 where a lobe covers it. */
function readDepth({ x, y, z }: Vector3, skip: Lobe) {
    let nearest = Infinity;
    for (const lobe of lobes) {
        if (lobe === skip) continue;
        const { centre, size } = lobe;
        nearest = Math.min(
            nearest,
            Math.hypot(
                (x - centre[0]) / size[0],
                (y - centre[1]) / size[1],
                (z - centre[2]) / size[2],
            ),
        );
    }
    return nearest;
}

function shadeCrown(height: number, lift: number) {
    const share = Math.min(1, Math.max(0, (height - 1.15) / 1.5));
    const colour = deep.clone().lerp(leafy, 0.3 + share * 0.7);
    return colour.lerp(sunlit, Math.max(0, Math.min(1, lift)));
}

interface Leaf {
    at: Vector3;
    normal: Vector3;
    turn: number;
    length: number;
    lift: number;
}

function addLeaf(
    builder: Builder,
    { at, normal, turn, length, lift }: Leaf,
    settle: (point: Vector3) => Vector3,
) {
    // Leaves hang down the dome, with their tips off the surface.
    const down = new Vector3(0, -1, 0.25)
        .addScaledVector(normal, -new Vector3(0, -1, 0.25).dot(normal))
        .normalize()
        .applyAxisAngle(normal, turn);
    const across = new Vector3().crossVectors(normal, down);
    const place = (along: number, side: number, up: number): Point => {
        const { x, y, z } = settle(
            at
                .clone()
                .addScaledVector(down, along * length)
                .addScaledVector(across, side * length)
                .addScaledVector(normal, up * length),
        );
        return [x, y, z];
    };
    const stem = place(-0.42, 0, -0.04);
    const rib = place(0.08, 0, 0.17);
    const tip = place(0.62, 0, 0.02);
    for (const side of [-1, 1]) {
        const edge = place(0.04, side * 0.34, 0.03);
        const colour = shadeCrown(at.y, lift + (side > 0 ? 0.14 : -0.08));
        const corners: [Point, Point, Point][] =
            side > 0
                ? [
                      [stem, rib, edge],
                      [rib, tip, edge],
                  ]
                : [
                      [stem, edge, rib],
                      [rib, edge, tip],
                  ];
        for (const corner of corners)
            addTriangle(builder, { corners: corner, colour });
    }
}

function addBlossom(builder: Builder, at: Vector3, normal: Vector3) {
    const side = new Vector3(1, 0, 0)
        .addScaledVector(normal, -normal.x)
        .normalize();
    const up = new Vector3().crossVectors(normal, side);
    const place = (angle: number, radius: number, lift: number): Point => {
        const { x, y, z } = at
            .clone()
            .addScaledVector(side, cosine(angle) * radius)
            .addScaledVector(up, sine(angle) * radius)
            .addScaledVector(normal, lift);
        return [x, y, z];
    };
    for (let petal = 0; petal < 5; petal++) {
        const angle = (petal * Math.PI * 2) / 5;
        const [left, tip, right, heart] = [
            place(angle - 0.42, 0.105, 0.09),
            place(angle, 0.17, 0.07),
            place(angle + 0.42, 0.105, 0.09),
            place(0, 0, 0.06),
        ];
        const colour = new Color(petal % 2 ? "#fffdf0" : "#fff3dc");
        addTriangle(builder, { corners: [heart, left, tip], colour });
        addTriangle(builder, { corners: [heart, tip, right], colour });
        addTriangle(builder, {
            corners: [
                place(angle, 0.052, 0.1),
                place(angle + (Math.PI * 2) / 5, 0.052, 0.1),
                place(0, 0, 0.13),
            ],
            colour: new Color("#ffc53d"),
        });
    }
}

/** A cream box with coral posts, after the boxes orange trees winter in. */
function addPlanter(builder: Builder) {
    const [x, z] = [0, 0.77];
    const cream = new Color("#fff0cd");
    const pale = new Color("#f1d3a2");
    const coral = new Color("#e2532f");
    const brass = new Color("#ffc14d");
    addBox(builder, {
        foot: [x, -0.34, z],
        size: [1.3, 0.6, 1.3],
        turn: 0,
        colour: new Color("#a8643a"),
    });
    // Upright boards, a hair apart, on the faces the camera meets.
    for (let board = 0; board < 5; board++)
        for (const [across, along, turn] of [
            [(board - 2) * 0.24, 0.66, 0],
            [0.66, (board - 2) * 0.24, Math.PI / 2],
            [-0.66, (board - 2) * 0.24, Math.PI / 2],
        ])
            addBox(builder, {
                foot: [x + across, -0.32, z + along],
                size: [0.215, 0.54, 0.07],
                turn,
                colour: board % 2 ? cream : pale,
            });
    for (const side of [-1, 1]) {
        addBox(builder, {
            foot: [x, 0.2, z + side * 0.67],
            size: [1.36, 0.1, 0.13],
            turn: 0,
            colour: coral,
        });
        addBox(builder, {
            foot: [x + side * 0.67, 0.2, z],
            size: [0.13, 0.1, 1.36],
            turn: 0,
            colour: coral,
        });
        for (const end of [-1, 1]) {
            const post: Point = [x + side * 0.68, -0.36, z + end * 0.68];
            addBox(builder, {
                foot: post,
                size: [0.2, 0.74, 0.2],
                turn: 0,
                colour: coral,
            });
            addLathe(builder, {
                at: [post[0], 0.38, post[2]],
                segments: 7,
                outline: [
                    [0.05, 0],
                    [0.115, 0.07],
                    [0.1, 0.15],
                    [0, 0.2],
                ],
                colourAt: () => brass,
            });
        }
    }
    addLathe(builder, {
        at: [x, 0, z],
        segments: 10,
        outline: [
            [0.78, 0.2],
            [0.4, 0.27],
            [0, 0.31],
        ],
        colourAt: () => new Color("#633222"),
    });
}

interface OrangeTreeOptions {
    /** Turns the leaves so no two trees repeat. */
    variant: number;
    /** Where the fruit hangs, which the leaves leave room for. */
    spots: readonly Point[];
}

export function createOrangeTree({ variant, spots }: OrangeTreeOptions) {
    const builder: Builder = { positions: [], colours: [] };
    addPlanter(builder);
    const lean = (variant % 2 ? 0.1 : -0.1) * (variant > 1 ? 0.4 : 1);
    const fork: Point = [lean, 1.25, 1.12];
    addBough(builder, { root: [0, 0, 0.8], tip: fork, radius: 0.21 });
    for (const side of [-1, 1])
        addBough(builder, {
            root: [lean, 0.98, 1.05],
            tip: [side * 0.7, 1.62, 1.42],
            radius: 0.12,
        });

    const fruit = spots.map((spot) => new Vector3(...spot));
    const offset = new Vector3();
    // Each fruit rests in a dimple. A leaf that would cross it from the
    // camera's side moves back along the sightline.
    const settle = (point: Vector3) => {
        for (const spot of fruit) {
            offset.subVectors(point, spot);
            const ahead = offset.dot(towardCamera);
            const aside = Math.sqrt(
                Math.max(0, offset.lengthSq() - ahead * ahead),
            );
            const rest = -0.12 + Math.max(0, aside - 0.24) * 2.2;
            if (aside < 0.36 && ahead > rest)
                point.addScaledVector(towardCamera, rest - ahead);
        }
        return point;
    };

    const leaves = builder.positions.length;
    for (const [number, lobe] of lobes.entries()) {
        const { centre, size } = lobe;
        const ball = new IcosahedronGeometry(1, 1);
        const vertices = ball.getAttribute("position");
        const corners: Vector3[] = [];
        for (let vertex = 0; vertex < vertices.count; vertex++) {
            const point = new Vector3().fromBufferAttribute(vertices, vertex);
            const bump =
                0.9 +
                0.1 *
                    hashPoint(
                        Math.round(point.x * 50) + variant,
                        Math.round(point.z * 50) + number * 7,
                        Math.round(point.y * 50),
                    );
            point
                .multiplyScalar(bump)
                .multiply(offset.fromArray(size))
                .add(new Vector3(...centre));
            corners.push(settle(point));
        }
        for (let corner = 0; corner < corners.length; corner += 3) {
            const triangle = corners.slice(corner, corner + 3);
            // Drop the faces another lobe swallows whole.
            if (triangle.every((point) => readDepth(point, lobe) < 0.86))
                continue;
            const middle = triangle
                .reduce((sum, point) => sum.add(point), new Vector3())
                .divideScalar(3);
            const [a, b, c] = triangle.map(({ x, y, z }): Point => [x, y, z]);
            addTriangle(builder, {
                corners: [a, b, c],
                colour: shadeCrown(middle.y - 0.35, 0),
            });
        }
        ball.dispose();

        const count = Math.round(62 * size[0]);
        for (let leaf = 0; leaf < count; leaf++) {
            // An even spiral over the lobe.
            const up = 1 - (2 * (leaf + 0.5)) / count;
            const ring = Math.sqrt(1 - up * up);
            const angle = leaf * 2.39996 + variant * 1.3 + number;
            const normal = new Vector3(
                ring * cosine(angle),
                up,
                ring * sine(angle),
            );
            if (normal.dot(towardCamera) < -0.15) continue;
            const at = normal
                .clone()
                .multiply(new Vector3(...size))
                .multiplyScalar(0.97)
                .add(new Vector3(...centre));
            if (readDepth(at, lobe) < 0.98) continue;
            const chance = hashPoint(leaf + variant * 31, number, 5);
            addLeaf(
                builder,
                {
                    at,
                    normal,
                    turn: (chance - 0.5) * 1.5,
                    length: 0.36 + 0.14 * hashPoint(leaf, number + variant, 9),
                    lift: 0.05 + normal.y * 0.34 + (chance - 0.5) * 0.3,
                },
                settle,
            );
        }
    }

    const end = builder.positions.length;
    // Blossom fills the widest gaps between the fruit, on the leaves the
    // camera sees.
    const cameraUp = new Vector3(0, cosine(pitch), -sine(pitch));
    const taken = fruit.map((spot) => [spot.x, spot.dot(cameraUp)]);
    const covering = new Vector3();
    for (let blossom = 0; blossom < 7; blossom++) {
        let widest = 0.37;
        let best: Vector3 | undefined;
        for (let place = 0; place < 220; place++) {
            const across = (hashPoint(place, variant, 11) - 0.5) * 2.5;
            const up = -0.3 + hashPoint(place, variant, 12) * 1.25;
            const gap = Math.min(
                ...taken.map(([x, y]) => Math.hypot(across - x, up - y)),
            );
            if (gap <= widest) continue;
            let front = -Infinity;
            for (let vertex = leaves; vertex < end; vertex += 3) {
                covering.fromArray(builder.positions, vertex);
                if (
                    Math.hypot(
                        covering.x - across,
                        covering.dot(cameraUp) - up,
                    ) < 0.16
                )
                    front = Math.max(front, covering.dot(towardCamera));
            }
            if (front === -Infinity) continue;
            widest = gap;
            best = new Vector3(across, 0, 0)
                .addScaledVector(cameraUp, up)
                .addScaledVector(towardCamera, front - 0.03);
        }
        if (!best) break;
        taken.push([best.x, best.dot(cameraUp)]);
        addBlossom(builder, best, towardCamera);
    }
    return finishGeometry(builder);
}
