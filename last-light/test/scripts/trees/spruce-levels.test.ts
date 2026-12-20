// @vitest-environment node
import type { ModelBounds, ModelEntry } from "@spawnite/schema";
import { describe, expect, it } from "vitest";
import models from "../../../src/models.json";

//  Every level of a painted spruce stands where its near level stands, so
//  a swap by distance moves nothing: the same foot and the same height.
//  A far level keeps the near level's skeleton, so its crown spans within a
//  fifth of the near level's and keeps what can hide a character. Every
//  species has an impostor, cards baked from its far level, which the stand
//  draws as its canopy level and a concealing young spruce as its last; its
//  cards are wider than the crown they show, so only its foot and height
//  are read here, and painted_spruce_cover.py measures its cover.
const manifest: Record<string, Pick<ModelEntry, "bounds">> = models;
/** Every painted species by its near level's id, so a species whose far
 *  level or impostor is missing stays a case and fails. */
const species = Object.keys(manifest).filter((id) =>
    /^(spruce|sapling-spruce)-.*-v2$/.test(id),
);
const measureCrownSpan = ({ min, max }: ModelBounds) =>
    Math.max(max[0] - min[0], max[2] - min[2]);

describe("the painted spruces' levels", () => {
    it("finds the game's species", () => {
        expect(species.length).toBeGreaterThanOrEqual(14);
    });

    it.each(species)(
        "%s has its far level, its impostor and no canopy cone",
        (id) => {
            expect(manifest).toHaveProperty([`${id}-far`]);
            expect(manifest).toHaveProperty([`${id}-impostor`]);
            expect(manifest).not.toHaveProperty([`${id}-canopy`]);
        },
    );

    it.each(species)("%s's levels stand on its foot at its height", (id) => {
        const near = manifest[id].bounds;
        for (const level of [`${id}-far`, `${id}-impostor`]) {
            if (!(level in manifest)) continue;
            const { bounds } = manifest[level];
            expect(bounds.min[1]).toBeCloseTo(near.min[1], 2);
            expect(Math.abs(bounds.max[1] - near.max[1])).toBeLessThan(0.5);
        }
    });

    it.each(species)("%s's far level spans its near level's crown", (id) => {
        const ratio =
            measureCrownSpan(manifest[`${id}-far`].bounds) /
            measureCrownSpan(manifest[id].bounds);
        expect(ratio).toBeGreaterThan(0.8);
        expect(ratio).toBeLessThan(1.2);
        //  Its crown's middle stays over the same ground; an impostor's
        //  cards are centred on the trunk, so only the far level is read.
        const near = manifest[id].bounds;
        const far = manifest[`${id}-far`].bounds;
        for (const axis of [0, 2]) {
            const shift =
                Math.abs(
                    far.min[axis] +
                        far.max[axis] -
                        near.min[axis] -
                        near.max[axis],
                ) / 2;
            expect(shift).toBeLessThan(0.1 * measureCrownSpan(near));
        }
    });
});
