// @vitest-environment node
import { expect, it } from "vitest";
import { GuideStep, guideSteps, isMilestone } from "../../src/farm/guide";
import { guideTones, readGuideTone } from "../../src/farm/guideTones";

it("draws a milestone goal in its own colour with a star, and an everyday goal in the first look", () => {
    expect(readGuideTone(GuideStep.Hire)).toBe(guideTones.milestone);
    expect(readGuideTone(GuideStep.Sow)).toBe(guideTones.everyday);
    for (const step of guideSteps.filter((step) => !isMilestone(step)))
        expect(readGuideTone(step).colour).not.toBe(
            guideTones.milestone.colour,
        );
    expect(guideTones.milestone.isStarred).toBe(true);
    expect(guideTones.everyday.isStarred).toBe(false);
});
