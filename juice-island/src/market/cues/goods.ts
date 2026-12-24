import { Color } from "three";
import {
    addLathe,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";

/** All market slots use the centre of the goods, including during flight. */
function createCitrusGeometry(orange: boolean) {
    const lime: Builder = { positions: [], colours: [] };
    addLathe(lime, {
        at: [0, 0, 0],
        segments: 8,
        outline: [
            [0, -0.23],
            [0.115, -0.194],
            [0.203, -0.104],
            [0.23, 0.018],
            [0.192, 0.123],
            [0.088, 0.204],
            [0, 0.183],
        ],
        colourAt: (height) =>
            new Color(
                orange
                    ? height < -0.1
                        ? "#c93d08"
                        : height < 0.06
                          ? "#f76300"
                          : "#ff8a0c"
                    : height < -0.1
                      ? "#338816"
                      : height < 0.06
                        ? "#75c509"
                        : "#a7d718",
            ),
    });
    const stem: Point = [0, 0.185, 0];
    const tip: Point = [0.203, 0.23, -0.05];
    const rib: Point = [0.098, 0.226, -0.012];
    const far: Point = [0.054, 0.215, -0.116];
    const near: Point = [0.126, 0.208, 0.078];
    for (const [start, end] of [
        [stem, rib],
        [rib, tip],
    ] as const) {
        addTriangle(lime, {
            corners: [start, end, far],
            colour: new Color("#2e8e36"),
        });
        addTriangle(lime, {
            corners: [start, near, end],
            colour: new Color("#4eb623"),
        });
    }
    return finishGeometry(lime);
}

export function createOrangeGeometry() {
    return createCitrusGeometry(true);
}

export function createLimeGeometry() {
    return createCitrusGeometry(false);
}

export function createBottleGeometry() {
    const bottle: Builder = { positions: [], colours: [] };
    // From the market camera a bottle is mostly its cap: a wide red one is on
    // no fruit, stall or path, so it reads at the width of a phone slot.
    addLathe(bottle, {
        at: [0, 0, 0],
        segments: 8,
        outline: [
            [0, -0.29],
            [0.125, -0.29],
            [0.15, -0.255],
            [0.15, -0.225],
            [0.15, 0.06],
            [0.14, 0.095],
            [0.09, 0.14],
            [0.09, 0.165],
            [0.126, 0.165],
            [0.126, 0.262],
            [0.108, 0.29],
            [0, 0.29],
        ],
        colourAt: (height) => {
            if (height >= 0.27) return new Color("#ff6a4a");
            if (height >= 0.165) return new Color("#f5280f");
            if (height > 0.095 || height < -0.225) return new Color("#fff5ce");
            return new Color(height > 0.06 ? "#ffe23d" : "#ffa800");
        },
    });
    return finishGeometry(bottle);
}
