import { cosine, sine } from "@spawnite/engine/core";
import { Color, type BufferGeometry } from "three";
import {
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { createLimeGeometry, createOrangeGeometry } from "../cues/goods";

interface RipeFruit {
    fruit: BufferGeometry;
    rim: Color;
    glint: Color;
}

function createRipeFruit({ fruit, rim, glint }: RipeFruit) {
    const peel: Builder = {
        positions: Array.from(fruit.getAttribute("position").array),
        colours: Array.from(fruit.getAttribute("color").array),
    };
    fruit.dispose();
    // A dark rim and a catchlight separate the fruit from the leaves at phone size.
    const pitch = (40 * Math.PI) / 180;
    const point = ([x, y, depth]: Point): Point => [
        x,
        cosine(pitch) * y + sine(pitch) * depth,
        cosine(pitch) * depth - sine(pitch) * y,
    ];
    const ring = (angle: number) =>
        point([0.253 * cosine(angle), 0.253 * sine(angle), -0.025]);
    for (let side = 0; side < 12; side++)
        addTriangle(peel, {
            corners: [
                point([0, 0, -0.025]),
                ring((side * Math.PI) / 6),
                ring(((side + 1) * Math.PI) / 6),
            ],
            colour: rim,
        });
    addTriangle(peel, {
        corners: [
            point([-0.162, 0.05, 0.179]),
            point([-0.062, 0.147, 0.184]),
            point([-0.077, 0.043, 0.232]),
        ],
        colour: glint,
    });
    return finishGeometry(peel);
}

/** The fruit in the crowns and in the trays under them. */
export const ripeLime = createRipeFruit({
    fruit: createLimeGeometry(),
    rim: new Color("#184326"),
    glint: new Color("#fffac8"),
});
export const ripeOrange = createRipeFruit({
    fruit: createOrangeGeometry(),
    rim: new Color("#7c2a0c"),
    glint: new Color("#fff3c4"),
});
