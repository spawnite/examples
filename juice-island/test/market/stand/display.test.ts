import { expect, it } from "vitest";
import { displayPlaces } from "../../../src/market/stand/display";

it.each([4, 7, 9, 10])(
    "keeps %i goods separate from the phone camera",
    (capacity) => {
        const places = displayPlaces(capacity);
        expect(places).toHaveLength(capacity);
        for (const [index, [x, y, z]] of places.entries()) {
            expect(Math.abs(x)).toBeLessThanOrEqual(0.95);
            expect(Math.abs(z)).toBeLessThanOrEqual(0.25);
            for (const [otherX, otherY, otherZ] of places.slice(0, index)) {
                // The camera sees the back tier above the front one.
                expect(
                    Math.hypot(
                        x - otherX,
                        (y - otherY) * 0.766 - (z - otherZ) * 0.643,
                    ),
                ).toBeGreaterThan(0.42);
            }
        }
    },
);
