// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ShadeKind } from "../../src/night/shades";
import {
    CreatureZone,
    coreMultiplier,
    isHitSince,
    readHitZones,
    readKindNoticePose,
} from "../../src/weapons/cores";

//  The head is the weak spot on every kind, at double damage, and no other
//  zone deals more than a body hit (N9-02). The thrower's and the heavy's
//  are `test/creatures/ashenKinds.test.ts`'s.

/** The zones of `zones` that deal more than a body hit. */
const readWeak = (zones: ReturnType<typeof readHitZones>) =>
    zones.filter((zone) => zone.multiplier > 1);

it("ends the Warden's keyed notice on the shared game-time boundary", () => {
    expect(readKindNoticePose(ShadeKind.Warden, -0.00004)).toBeNull();
    expect(readKindNoticePose(ShadeKind.Warden, 0.3999)).toMatch(/^notice:/);
    expect(readKindNoticePose(ShadeKind.Warden, 1.4 - 1)).toBeNull();
    expect(readKindNoticePose(ShadeKind.Warden, 47 / 30 - 1.1667)).toBeNull();
    expect(readKindNoticePose(ShadeKind.Warden, 0.4001)).toBeNull();
});

//  A hit since a notice began cuts it, on the room's stamps alone, so the
//  zones and a page whose own timers lag end the roar on the same hit.
it.each([
    ["no hit", -1, 3, false],
    ["a hit before the notice", 2.9, 3, false],
    ["a hit on the notice's stamp", 3, 3, true],
    ["a hit after it", 3.4, 3, true],
] as const)("reads %s against a notice as cut: %s", (_, hitAt, at, isCut) => {
    expect(isHitSince(hitAt, at)).toBe(isCut);
});

describe("each kind's weak spot", () => {
    it("is the common's head alone, at double damage", () => {
        const weak = readWeak(readHitZones(ShadeKind.Shade));
        expect(weak.length).toBeGreaterThan(0);
        for (const zone of weak) {
            expect(zone.name).toBe(CreatureZone.Core);
            expect(zone.multiplier).toBe(coreMultiplier);
            //  Its head stands from 1.4 m to 1.8 m, ahead of its chest's
            //  middle at 1.22 m.
            for (const end of [zone.at, zone.to ?? zone.at]) {
                expect(end.y).toBeGreaterThanOrEqual(1.4);
                expect(end.y).toBeLessThanOrEqual(1.8);
                expect(end.z).toBeLessThanOrEqual(0.2);
            }
        }
        expect(coreMultiplier).toBe(2);
    });

    it("gives the watcher no weak spot", () => {
        expect(readWeak(readHitZones(ShadeKind.Watcher))).toEqual([]);
    });
});
