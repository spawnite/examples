// @vitest-environment node
import { createGroundSurface } from "@spawnite/engine";
import { expect, it } from "vitest";
import {
    layMarketRim,
    layOpenRim,
    readFootprint,
} from "../../../src/market/grove/rim";
import { Shopper } from "../../../src/market/customers";
import { MarketProduct } from "../../../src/market/market";
import { reachesOpenGround } from "../../../src/market/shore";

it("frames both edges in rocks clear of the player, ferry and shopper lanes", () => {
    const rim = layMarketRim(createGroundSurface());
    const stones = [...rim]
        .filter(([model]) => model.startsWith("boulder"))
        .flatMap(([, placements]) => placements);
    for (const edge of [-22.25, -6]) {
        for (const z of [-3, 0, 3, 5]) {
            expect(
                stones.some(
                    ({ position }) =>
                        Math.hypot(position[0] - edge, position[2] - z) < 2.5,
                ),
            ).toBe(true);
        }
    }
    for (const {
        position: [x, , z],
    } of [...rim.values()].flat()) {
        expect(x < -22.25 || x > -6 || z <= -6 || z >= 7.5).toBe(true);
        if (z < -4.4) expect(x < -16 || x > -4.5).toBe(true);
    }
});

it("frames the jetty and queue with palm crowns on both sides of a portrait screen", () => {
    const rim = layMarketRim(createGroundSurface());
    const palms = [...rim]
        .filter(([model]) => model === "palm" || model === "palm-far")
        .flatMap(([, placements]) => placements);
    for (const edge of [-22.8, -5.6]) {
        expect(
            palms.some(({ position: [x, , z], scale, yawRadians = 0 }) => {
                const width =
                    typeof scale === "number" ? scale : (scale?.[0] ?? 1);
                const centre = x + 1.1 * Math.cos(yawRadians) * width;
                return z <= -6 && Math.abs(centre - edge) < 2.8 * width;
            }),
        ).toBe(true);
    }
});

const open = layOpenRim(createGroundSurface(), createGroundSurface());

it("clears the first rim off the ground that opens and keeps the rest", () => {
    const count = (rim: Iterable<unknown[]>) =>
        [...rim].reduce((sum, placements) => sum + placements.length, 0);
    const home = layMarketRim(createGroundSurface());
    expect(count(open.kept.values()) + count(open.leaving.values())).toBe(
        count(home.values()),
    );
    expect(count(open.leaving.values())).toBeGreaterThan(10);
    // The palms by the landing still frame the ferry.
    expect(open.kept.get("palm")?.length).toBeGreaterThanOrEqual(2);
});

it("plants the new coast clear of every place a player can stand", () => {
    for (const rim of [open.kept, ...open.arriving])
        for (const [model, placements] of rim)
            for (const placement of placements) {
                const { x, z, radius } = readFootprint(model, placement);
                expect(
                    reachesOpenGround([x, z], radius),
                    `${model} at ${x}, ${z}`,
                ).toBe(false);
            }
});

it("keeps the freight landing and the queue's deck clear", () => {
    for (const rim of open.arriving)
        for (const [model, placements] of rim)
            for (const placement of placements) {
                const { x, z, radius } = readFootprint(model, placement);
                if (z > 0 || x < -8) continue;
                expect(
                    x + radius < 4.5 || x - radius > 8.5,
                    `${model} at ${x}, ${z}`,
                ).toBe(true);
                expect(z - radius > -7 && x - radius < -4).toBe(false);
            }
});

it.each([MarketProduct.Pop, MarketProduct.Orange])(
    "clears the approach and turn for %s shoppers",
    (product) => {
        const { stops } = new Shopper(2, product, 1).line;
        const blocked = new Set<string>();
        for (const rim of [open.kept, ...open.arriving])
            for (const [model, placements] of rim)
                for (const placement of placements) {
                    const { x, z, radius } = readFootprint(model, placement);
                    for (let index = 1; index < stops.length; index++) {
                        const from = stops[index - 1];
                        const to = stops[index];
                        const across = Math.max(
                            0,
                            Math.min(from.x, to.x) - x,
                            x - Math.max(from.x, to.x),
                        );
                        const along = Math.max(
                            0,
                            Math.min(from.z, to.z) - z,
                            z - Math.max(from.z, to.z),
                        );
                        if (Math.hypot(across, along) < radius + 0.3)
                            blocked.add(model + " at " + x + ", " + z);
                    }
                }
        expect([...blocked]).toEqual([]);
    },
);
