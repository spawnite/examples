// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isFreshPlanting,
    plantMomentSeconds,
    postRiseSeconds,
    postSunkMetres,
    readFlameCatch,
    readPostRise,
} from "../../src/lantern/plantBeat";

//  The moment a lantern is planted: which lanterns a page sees as just
//  planted, the post's rise and the flame's catch.

describe("the planting's beat", () => {
    const tank = 3_600;
    it.each([
        ["a full tank", tank, false, true],
        ["a tank a second down", tank - 1, false, true],
        ["a tank a few seconds down", tank - 5, false, false],
        ["a lantern half burnt", tank / 2, false, false],
        ["a full tank whose clock a night stopped", tank, true, false],
    ])(
        "reads %s as planted: %s s left, paused %s, %s",
        (_case, left, isPaused, isFresh) => {
            expect(isFreshPlanting(left, tank, isPaused)).toBe(isFresh);
        },
    );

    it("rises the post from below the ground past its foot, and settles it there", () => {
        expect(readPostRise(0)).toBeCloseTo(-postSunkMetres);
        const heights = Array.from({ length: 36 }, (_, at) =>
            readPostRise(at / 100),
        );
        //  Past its foot before it settles, by a few centimetres.
        const top = Math.max(...heights);
        expect(top).toBeGreaterThan(0.02);
        expect(top).toBeLessThan(0.3);
        expect(readPostRise(postRiseSeconds)).toBe(0);
        expect(readPostRise(10)).toBe(0);
    });

    it("catches the flame once the post has nearly settled, whole at the moment's end", () => {
        expect(readFlameCatch(0)).toBe(0);
        expect(readFlameCatch(postRiseSeconds - 0.11)).toBe(0);
        expect(
            readFlameCatch((postRiseSeconds + plantMomentSeconds) / 2),
        ).toBeGreaterThan(0);
        expect(readFlameCatch(plantMomentSeconds)).toBe(1);
    });
});
