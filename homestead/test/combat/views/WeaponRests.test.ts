import { holdTestTempo } from "../tempo";
import { describe, expect, it } from "vitest";
import { readShownLayers } from "../../../src/combat/views/Characters";
import { WeaponName } from "../../../src/combat/weapons";

holdTestTempo();

//  One weapon shows at a time: the staff in the hand shows no sword and
//  no scabbard, and the sword shows no staff. Each visible layer draws in
//  every frame of the body it rides, including the swap.
describe("the layers over the body", () => {
    it.each([true, false])(
        "draw no scabbard and no sword while the staff is held, drawn %s",
        (isDrawn) => {
            expect(readShownLayers(WeaponName.Staff, isDrawn)).toEqual({
                rest: false,
                sword: false,
                staff: true,
            });
        },
    );

    it.each([true, false])(
        "draw the scabbard, and no staff, while the sword is held, drawn %s",
        (isDrawn) => {
            expect(readShownLayers(WeaponName.Sword, isDrawn)).toEqual({
                rest: true,
                sword: isDrawn,
                staff: false,
            });
        },
    );
});
