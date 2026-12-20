import { expect, it } from "vitest";
import { plots } from "../../src/land/layout";
import {
    freshIslandPreview,
    mostPreviewPalms,
    type IslandPreview,
} from "../../src/lobby/islandPreview";
import {
    placeParts,
    placeSprays,
    placeWalkers,
    readStrollSpot,
    type MiniatureSpot,
} from "../../src/lobby/Miniatures";
import { readIslandHeight } from "../../src/lobby/miniatureGround";
import { mostMiniaturePalms } from "../../src/lobby/miniatureDressing";
import { fullIslandLevel } from "../../src/land/shores";

//  A miniature's dressing: a fresh island draws its palm ring, scrub over
//  every plot it has not bought and a fence round each it has, and no
//  island draws more palms than the phone's budget allows, however many
//  its players placed.

const spot = (preview: IslandPreview): MiniatureSpot => ({
    x: 0,
    z: 0,
    scale: 0.25,
    preview,
    playerCount: 0,
    isPicked: false,
});

/** A full island's preview, with no plot bought past the first. */
const fullIsland: IslandPreview = {
    ...freshIslandPreview,
    level: fullIslandLevel,
};

it("dresses a fresh island as its level 1 island: a palm ring, its one fenced plot, and no dock, boat or fall", () => {
    const parts = placeParts([spot(freshIslandPreview)]);

    expect(parts.palms.length).toBeGreaterThan(10);
    expect(parts.palms.length).toBeLessThanOrEqual(mostMiniaturePalms);
    //  Every other plot lies in the sea at level 1.
    expect(parts.grass).toHaveLength(0);
    expect(parts.fences).toHaveLength(freshIslandPreview.plots.length);
    expect(parts.planks).toHaveLength(0);
    expect(parts.boats).toHaveLength(0);
    expect(placeSprays([spot(freshIslandPreview)])).toHaveLength(0);
});

it("dresses a full island with scrub on its unbought plots and a fence round its bought ones", () => {
    const parts = placeParts([spot(fullIsland)]);
    const bought = fullIsland.plots.length;

    expect(parts.palms.length).toBeGreaterThan(30);
    expect(parts.palms.length).toBeLessThanOrEqual(mostMiniaturePalms);
    expect(parts.grass).toHaveLength(plots.length - bought);
    expect(parts.fences).toHaveLength(bought);
    expect(parts.crowns.length).toBeGreaterThan(0);
    expect(parts.stalls.length).toBeGreaterThan(0);
    expect(parts.planks.length).toBeGreaterThan(0);
    expect(parts.boats).toHaveLength(1);
});

it("draws an island's placed palms first and fills the rest of its 64 with the ring, never past them", () => {
    const placed = Array.from({ length: mostPreviewPalms }, (_, index) => ({
        x: index % 8,
        z: Math.floor(index / 8),
    }));
    const full = placeParts([spot({ ...freshIslandPreview, palms: placed })]);
    const some = placeParts([
        spot({ ...freshIslandPreview, palms: placed.slice(0, 40) }),
    ]);
    const allBought = placeParts([
        spot({
            ...fullIsland,
            plots: plots.map((_, index) => index),
            palms: placed.slice(0, 40),
        }),
    ]);

    expect(full.palms).toHaveLength(mostMiniaturePalms);
    expect(some.palms).toHaveLength(mostMiniaturePalms);
    expect(allBought.palms).toHaveLength(mostMiniaturePalms);
    expect(allBought.grass).toHaveLength(0);
});

it("walks the islanders and one more for each player on an island", () => {
    const empty = placeWalkers([spot(freshIslandPreview)]);
    const peopled = placeWalkers([
        { ...spot(freshIslandPreview), playerCount: 2 },
    ]);

    expect(empty.length).toBeGreaterThan(0);
    expect(peopled).toHaveLength(empty.length + 2);
});

it("raises spray at each full island's fall", () => {
    const sprays = placeSprays([
        spot(fullIsland),
        { ...spot(fullIsland), x: 100 },
    ]);

    expect(sprays).toHaveLength(2);
    expect(sprays[0].position[0]).toBeLessThan(sprays[1].position[0]);
});

it.each([1, 2, 3, 4, 5])(
    "strolls a level %i island's walkers on its land, a step at a time",
    (level) => {
        const island = spot({ ...freshIslandPreview, level });
        for (const { seed, at } of placeWalkers([island])) {
            if (at !== undefined) continue;
            let last: [number, number] | undefined;
            for (let frame = 0; frame < 60 * 60; frame++) {
                const [x, z] = readStrollSpot(island, seed, frame / 60);
                expect(
                    readIslandHeight(x, z, level),
                    `${x}, ${z}`,
                ).toBeGreaterThan(0);
                if (last)
                    expect(Math.hypot(x - last[0], z - last[1])).toBeLessThan(
                        0.2,
                    );
                last = [x, z];
            }
        }
    },
);
