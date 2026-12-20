// @vitest-environment node
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the hold check decodes the model's Draco as the bake does, as fittedHolds.test.ts does
import { decodeDracoPrimitives } from "@spawnite/bake";
import { checkHandHoldForTest, handFitBounds } from "@spawnite/engine/testing";
import { lanternKeeperAvatar } from "../../src/woodsman/forestAvatars";
import { HeldProp } from "../../src/woodsman/heldProps";
import {
    heldPropHolds,
    heldPropModels,
} from "../../src/woodsman/heldPropHolds";

//  Each held prop's stored hold measured again on the keeper's hand, as
//  `spawnite model hold` measured it, so a change to the engine's grip,
//  its thumb, the keeper's body or a prop's model fails here rather than
//  drifting unseen. The lit flare shares the flare's hold.

const project = join(import.meta.dirname, "../..");

const props = [
    HeldProp.Hammer,
    HeldProp.Bandage,
    HeldProp.Tonic,
    HeldProp.Flare,
] as const;

describe("the keeper's fitted prop holds", () => {
    for (const prop of props)
        it(
            `holds the ${prop} as it was fitted: no provisional line, each fingertip in the contact band`,
            { timeout: 120_000 },
            async () => {
                const checked = await checkHandHoldForTest({
                    avatar: lanternKeeperAvatar,
                    project,
                    item: heldPropModels[prop],
                    hold: heldPropHolds[prop],
                    decode: decodeDracoPrimitives,
                });
                expect(checked.refusal).toBeUndefined();
                expect(checked.provisional).toEqual([]);
                const tips = checked.rows.filter(
                    (row) =>
                        row.kind === "item" &&
                        row.part.endsWith(".distal") &&
                        !row.part.startsWith("thumb"),
                );
                expect(tips).toHaveLength(4);
                for (const row of tips)
                    expect(row.value, row.part).toBeLessThanOrEqual(
                        handFitBounds.contactMaxMm,
                    );
            },
        );

    it("holds the lit flare by the flare's own hold", () => {
        expect(heldPropHolds[HeldProp.LitFlare]).toBe(
            heldPropHolds[HeldProp.Flare],
        );
        expect(heldPropModels[HeldProp.LitFlare]).toBe(
            heldPropModels[HeldProp.Flare],
        );
    });
});
