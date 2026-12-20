// @vitest-environment node
import { expect, it } from "vitest";
import { packDistances, packFadeBand } from "../../src/woodsman/packFade";
import { shoulderFraming } from "../../src/weapons/arms";

it("holds a band the engine takes: finite, its end under its start", () => {
    expect(packFadeBand.fadeEnd).toBeGreaterThanOrEqual(0);
    expect(packFadeBand.fadeEnd).toBeLessThan(packFadeBand.fadeStart);
});

it("holds the pack gone through the close aim at every pitch and stance, and fades over the camera's whole travel in, only while aiming", () => {
    expect(packFadeBand.whileAiming).toBe(true);
    expect(packFadeBand.fadeEnd).toBeGreaterThan(
        packDistances.closeAimFarthest,
    );
    expect(packFadeBand.fadeStart).toBeLessThanOrEqual(
        packDistances.playCameraLevelNearest,
    );
});

it("holds the pack gone through the close aim with the eye 0.75 m back, 0.9 m back and where it ships, with a margin", () => {
    //  Moving the eye moves it at most that far from any point of the
    //  pack, so the table's farthest, read with the eye at its measured
    //  distance, bounds the farthest at any other.
    for (const eyeBack of [0.75, 0.9, shoulderFraming.distance]) {
        const farthest =
            packDistances.closeAimFarthest +
            Math.abs(eyeBack - packDistances.measuredEyeBack);
        expect(packFadeBand.fadeEnd - farthest).toBeGreaterThanOrEqual(0.1);
    }
});
