// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    fireLickHeat,
    readFireLickTexel,
    readGreyLickShade,
    type FireLickTexel,
} from "../../../src/views/carEffects/carFireSprite";

//  The lick every car's fire draws: a hot core that falls off to nothing
//  through a soft, uneven edge, with no darker rim.

const texel: FireLickTexel = { red: 0, green: 0, blue: 0, alpha: 0, heat: 0 };

/** The texels along a ray out of the middle at `turn` radians. */
function readRay(turn: number, steps = 200) {
    return Array.from({ length: steps + 1 }, (_, step) => {
        const out = step / steps;
        readFireLickTexel(texel, out * Math.cos(turn), out * Math.sin(turn));
        return { out, ...texel };
    });
}

const turns = Array.from({ length: 16 }, (_, index) => (index * Math.PI) / 8);

type RayTexel = ReturnType<typeof readRay>[number];

/** The last texel out along `ray` whose cover is over `cover`, and its
 *  index. */
function findLastOver(ray: readonly RayTexel[], cover: number) {
    for (let index = ray.length - 1; index >= 0; index--) {
        const texel = ray[index];
        if (texel && texel.alpha > cover) return { texel, index };
    }
    throw new Error("the ray has no texel that covered");
}

describe("the fire's lick", () => {
    it("burns whole and white-hot in its middle", () => {
        readFireLickTexel(texel, 0, 0);
        expect(texel.alpha).toBe(1);
        expect(texel.heat).toBeGreaterThan(0.9);
        expect(texel.blue).toBeGreaterThan(0.6);
        expect(texel.green).toBeGreaterThan(0.85);
    });

    it("is gone at its card's edge", () => {
        for (const turn of turns) expect(readRay(turn).at(-1)?.alpha).toBe(0);
    });

    it("fades to nothing over a wide soft edge, never a cut-out line", () => {
        for (const turn of turns) {
            const ray = readRay(turn);
            //  From where it is nearly whole to where it is nearly gone,
            //  going out, it takes at least a fifth of the card's radius.
            const lastWhole = findLastOver(ray, 0.9).index;
            const lastSeen = findLastOver(ray, 0.1).index;
            expect(ray[lastSeen].out - ray[lastWhole].out).toBeGreaterThan(0.2);
        }
    });

    it("is orange where it is cool, never a dark red rim", () => {
        for (const turn of turns)
            for (const { red, green, alpha } of readRay(turn)) {
                if (alpha === 0) continue;
                expect(green).toBeGreaterThan(0.3 * red);
            }
    });

    it("in grey is never darker than its cover, so it rims nothing", () => {
        for (const turn of turns)
            for (const ray of readRay(turn)) {
                if (ray.alpha === 0) continue;
                //  Premultiplied: the grey over its cover is the light it
                //  gives where it hides what is behind it.
                expect(readGreyLickShade(ray) / ray.alpha).toBeGreaterThan(0.6);
            }
    });

    it("has a torn edge: it reaches out further one way than another", () => {
        const reach = turns.map(
            (turn) => findLastOver(readRay(turn), 0.5).texel.out,
        );
        expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThan(0.15);
    });

    it("is orange to red where it is cool, never a dull brown", () => {
        for (const turn of turns)
            for (const { red, green, blue, alpha } of readRay(turn)) {
                if (alpha === 0) continue;
                //  Fire's own light: red whole, green under red, no grey.
                expect(red).toBeGreaterThan(0.8);
                expect(green).toBeLessThanOrEqual(red);
                expect(blue).toBeLessThanOrEqual(green);
            }
    });

    it("is hotter toward its middle", () => {
        readFireLickTexel(texel, 0, 0);
        const middle = texel.heat;
        const heats = turns.map((turn) => {
            const ray = readRay(turn);
            const edge = findLastOver(ray, 0.5).texel;
            return edge.heat;
        });
        for (const heat of heats) expect(heat).toBeLessThan(middle - 0.5);
    });

    it("keeps its white heat to a core, under a fifth of the card", () => {
        let hot = 0;
        let lit = 0;
        const steps = 64;
        for (let row = 0; row < steps; row++)
            for (let column = 0; column < steps; column++) {
                readFireLickTexel(
                    texel,
                    (2 * (column + 0.5)) / steps - 1,
                    (2 * (row + 0.5)) / steps - 1,
                );
                if (texel.alpha > 0.5) lit++;
                if (texel.heat > fireLickHeat.white) hot++;
            }
        expect(hot).toBeGreaterThan(0);
        expect(hot / lit).toBeLessThan(0.2);
    });
});
