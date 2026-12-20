import { type FixedQualityLevel, QualityLevel } from "@spawnite/engine";

/** The quality levels a phone plays at, which draw the island's lighter
 *  forms: thinner rain, coarser coral and far plants. */
export const lowQualities: ReadonlySet<FixedQualityLevel> = new Set([
    QualityLevel.Minimum,
    QualityLevel.Low,
]);
