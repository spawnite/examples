// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { expect, it } from "vitest";
import adventurerSheet from "@spawnite/assets/sprites/characters/character-adventurer.json";
import { dashTuning } from "../../../src/combat/dashCut";
import {
    dashTrailLook,
    measureGhostQuad,
    readGhostClip,
    readGhostFrame,
} from "../../../src/combat/views/DashStreak";

holdTestTempo();

it("draws each afterimage from the dash's row the way it runs", () => {
    expect(readGhostClip(1, 0)).toBe("dash-right");
    expect(readGhostClip(-1, 0)).toBe("dash-left");
    //  The camera looks along -z, so +z runs down the screen.
    expect(readGhostClip(0, 1)).toBe("dash-down");
    expect(readGhostClip(0, -1)).toBe("dash-up");
    expect(readGhostClip(0.8, -0.6)).toBe("dash-right");
    //  Each frame the sheet draws at that moment: the launch, then the run.
    expect(readGhostFrame(0.02)).toBe(0);
    expect(readGhostFrame(0.1)).toBe(1);
    for (const way of ["right", "left", "up", "down"])
        expect(adventurerSheet.frames).toHaveProperty(`dash-${way}-1`);
});

it("stands an afterimage on the feet, the body's own size", () => {
    const quad = { x: 0, y: 0, width: 0, height: 0 };
    const frame = adventurerSheet.frames["dash-right-1"];
    measureGhostQuad(frame, quad);
    expect(quad.height).toBeCloseTo(
        frame.frame.h / dashTrailLook.pixelsPerMetre,
    );
    expect(quad.width).toBeCloseTo(
        frame.frame.w / dashTrailLook.pixelsPerMetre,
    );
    //  Its bottom edge on the ground, within a few texels.
    expect(Math.abs(quad.y - quad.height / 2)).toBeLessThan(0.05);
});

it("leaves a few afterimages, all gone within a tenth of a second of the stop", () => {
    expect(dashTrailLook.dropSeconds.length).toBeLessThanOrEqual(3);
    for (const drop of dashTrailLook.dropSeconds)
        expect(drop).toBeLessThan(dashTuning.dashSeconds);
    const lastGone =
        Math.max(...dashTrailLook.dropSeconds) + dashTrailLook.lifeSeconds;
    expect(lastGone).toBeLessThanOrEqual(dashTuning.dashSeconds + 0.1);
});
