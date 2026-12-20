// @vitest-environment node
import { it } from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { HitGrade } from "../../src/ball/hitRule";
import { readHitHistory, recordHit } from "../../src/hud/hitHistory";
import { HitResponse } from "../../src/hud/HitReadout";

//  The hits the Drills panel lists: kept for the world from the moment the
//  court stands, whichever panel is open, each with its words and revision
//  as they were when it came.

const hit = {
    car: null,
    grade: HitGrade.Clean,
    speed: 20.34,
    timing: 1,
    offsetSeconds: 0.012,
    centrality: 0.62,
    closingSpeed: 12.8,
    spinClosingSpeed: 0,
    isPlain: false,
    gap: 0,
    tuningRevision: 0,
    fromLaunch: 0,
    launch: 0,
    fromLaunchSeconds: 0,
    launchSeconds: 0,
    setTier: "" as const,
};

describe("the hit history", () => {
    it("keeps the last ten hits of its world, newest first, with their revision", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const other = createTestWorld().world;
        for (let count = 1; count <= 12; count++)
            recordHit(world, { ...hit, speed: count }, count);
        recordHit(other, hit, 0);
        const kept = readHitHistory(world);
        expect(kept.map((entry) => entry.revision)).toEqual([
            12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
        ]);
        expect(kept[0]?.words.speed).toBe("12.0 m/s");
        expect(readHitHistory(other)).toHaveLength(1);
    });

    it("keeps each hit's words as they were when it came", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        recordHit(
            world,
            { ...hit, timing: 0.8, offsetSeconds: 0.06 },
            3,
            HitResponse.Timed,
        );
        recordHit(world, { ...hit, spinClosingSpeed: 2 }, 4);
        const [collision, timed] = readHitHistory(world);
        expect(timed?.words.details[0]).toBe("T 0.80, 60 ms late");
        expect(collision?.words.details).toEqual([
            "Closing 12.8 m/s",
            "2.0 from the spin",
        ]);
    });
});
