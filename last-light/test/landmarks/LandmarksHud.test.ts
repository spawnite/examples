// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    describeChestAnswer,
    describeGuardianClear,
    describeGuardsStirred,
} from "../../src/landmarks/LandmarksHud";
import { ChestRefusal } from "../../src/landmarks/record";

//  A site's lines: its chest's refusals, a guardian's fall, and its
//  guards' bark before they stand again.

describe("a chest's and a guardian's lines", () => {
    const refusal = (each: ChestRefusal) =>
        describeChestAnswer(
            { stacks: [], tier: "", refusal: each, opensAtSeconds: 0 },
            1000,
        );

    it("tells a player with no credit, and one who took a share already", () => {
        expect(refusal(ChestRefusal.NoCredit)).toBe(
            "No credit from this fight.",
        );
        expect(refusal(ChestRefusal.OpenedThisClear)).toBe(
            "You took your share of this chest.",
        );
    });

    it("tells the opener to clear the cache guards", () => {
        expect(refusal("cache-guarded" as ChestRefusal)).toBe(
            "Clear the guards first.",
        );
    });

    it("points a guardian's crediting player at its chest", () => {
        expect(describeGuardianClear({ spark: "" })).toBe(
            "The guardian falls. Its chest holds your share.",
        );
        expect(describeGuardianClear({ spark: "spark-1" })).toBe(
            "The guardian falls. Your group earns a spark, and its chest holds your share.",
        );
    });

    it("barks the guards' return in whole seconds, at least 1", () => {
        expect(describeGuardsStirred(1000, 1005)).toBe(
            "The guards stir. They stand again in 5 s.",
        );
        expect(describeGuardsStirred(1000, 1000.2)).toBe(
            "The guards stir. They stand again in 1 s.",
        );
    });
});
