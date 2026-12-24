import { Color } from "three";
import {
    addBox,
    addTriangle,
    finishGeometry,
    type Builder,
} from "../../views/woodwork";
import type { MarketSpot } from "../layout";
import type { MarketSite } from "../market";
import { trayAnchor } from "./anchors";

const honey = new Color("#f3aa4d");
const pale = new Color("#ffc873");
const timber = new Color("#a8582c");
const teal = new Color("#069b99");
const shade = new Color("#5b3020");

/** From the tray's middle to its outer face. */
export const trayReach = 0.52;

/** The ground under the middle of the tray at `site`. */
export function findTrayMiddle(site: MarketSite): MarketSpot {
    const [firstX, , firstZ] = trayAnchor(site, 0);
    const [lastX, , lastZ] = trayAnchor(site, 3);
    return [(firstX + lastX) / 2, (firstZ + lastZ) / 2];
}

/** A shallow slatted tray on short feet, its foot in the middle. */
export function createTray() {
    const tray: Builder = { positions: [], colours: [] };
    for (const across of [-1, 1])
        for (const along of [-1, 1])
            addBox(tray, {
                foot: [across * 0.43, -0.1, along * 0.43],
                size: [0.14, 0.52, 0.14],
                turn: 0,
                colour: teal,
            });
    // A dark bed shows between the slats, so the floor never reads as sand.
    addBox(tray, {
        foot: [0, 0.13, 0],
        size: [0.9, 0.04, 0.9],
        turn: 0,
        colour: shade,
    });
    for (let slat = 0; slat < 5; slat++)
        addBox(tray, {
            foot: [(slat - 2) * 0.185, 0.17, 0],
            size: [0.135, 0.08, 0.92],
            turn: 0,
            colour: slat % 2 ? honey : pale,
        });
    for (const side of [-1, 1]) {
        for (const [height, colour] of [
            [0.08, timber],
            [0.235, honey],
        ] as const) {
            addBox(tray, {
                foot: [side * 0.485, height, 0],
                size: [0.07, 0.125, 1.02],
                turn: 0,
                colour,
            });
            addBox(tray, {
                foot: [0, height, side * 0.485],
                size: [1.02, 0.125, 0.07],
                turn: 0,
                colour,
            });
        }
        // Rope-dark hand holds on the ends.
        addBox(tray, {
            foot: [0, 0.27, side * 0.523],
            size: [0.3, 0.055, 0.012],
            turn: 0,
            colour: shade,
        });
    }
    return finishGeometry(tray);
}

/** A loose leaf the picker shakes down with the fruit. */
export function createLooseLeaf() {
    const leaf: Builder = { positions: [], colours: [] };
    for (const [side, colour] of [
        [-1, "#2f8f2c"],
        [1, "#86c832"],
    ] as const) {
        const edge: [number, number, number] = [side * 0.07, 0.02, 0.01];
        addTriangle(leaf, {
            corners: [[0, 0, -0.13], [0, -0.02, 0.02], edge],
            colour: new Color(colour),
        });
        addTriangle(leaf, {
            corners: [[0, -0.02, 0.02], [0, 0.02, 0.16], edge],
            colour: new Color(colour),
        });
    }
    return finishGeometry(leaf);
}
