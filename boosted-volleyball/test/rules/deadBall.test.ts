// @vitest-environment node
import { describe, expect, it } from "vitest";
import { deadHop, readDeadHop } from "../../src/rules/deadBall";

describe("a dead ball's hop off the sand", () => {
    it.each([
        {
            name: "a smash keeps 0.4 of its run and 0.3 of its fall",
            incoming: { x: 20, y: -15, z: -5 },
            hop: { x: 8, y: 4.5, z: -2 },
        },
        {
            name: "a flat landing still skims, at the least hop's rise",
            incoming: { x: 10, y: -1, z: 0 },
            hop: { x: 4, y: deadHop.leastUp, z: 0 },
        },
        {
            name: "a slow ball that drops near straight down stays where it lands",
            incoming: { x: 1, y: -2, z: 1 },
            hop: null,
        },
    ])("$name", ({ incoming, hop }) => {
        const answer = readDeadHop(incoming);
        if (hop === null) {
            expect(answer).toBeNull();
            return;
        }
        expect(answer?.x).toBeCloseTo(hop.x, 6);
        expect(answer?.y).toBeCloseTo(hop.y, 6);
        expect(answer?.z).toBeCloseTo(hop.z, 6);
    });

    it("settles a hard smash within a few hops, each smaller than the last", () => {
        let incoming = { x: 25, y: -20, z: 0 };
        let hops = 0;
        let lastSpeed = Infinity;
        for (;;) {
            const hop = readDeadHop(incoming);
            if (!hop) break;
            const speed = Math.hypot(hop.x, hop.y, hop.z);
            expect(speed).toBeLessThan(lastSpeed);
            lastSpeed = speed;
            hops += 1;
            //  Each hop comes down as fast as it rose, as with no drag.
            incoming = { x: hop.x, y: -hop.y, z: hop.z };
            if (hops > 10) break;
        }
        expect(hops).toBeGreaterThan(0);
        expect(hops).toBeLessThanOrEqual(4);
    });
});
