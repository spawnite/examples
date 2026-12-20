// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { readRightHand, RightHand } from "../../src/weapons/rightHand";

//  Who holds the woodsman's right hand: the axe through its swing, the
//  drawn weapon otherwise. A gather owns the hand for its swing, and the
//  weapon stands down and comes back after.

describe("the right hand", () => {
    it("takes the drawn weapon with no swing", () => {
        expect(
            readRightHand({ isToolInHand: false, gun: WeaponId.Revolver }),
        ).toBe(RightHand.Weapon);
        expect(readRightHand({ isToolInHand: false, gun: null })).toBe(
            RightHand.Empty,
        );
    });

    it("gives the hand to the axe when a chop starts with a weapon drawn", () => {
        expect(readRightHand({ isToolInHand: true, gun: WeaponId.Rifle })).toBe(
            RightHand.Tool,
        );
    });

    it("keeps the hand on the axe when a weapon is drawn during the chop", () => {
        expect(
            readRightHand({ isToolInHand: true, gun: WeaponId.Revolver }),
        ).toBe(RightHand.Tool);
        expect(readRightHand({ isToolInHand: true, gun: null })).toBe(
            RightHand.Tool,
        );
    });

    it("hands the weapon back as the swing ends", () => {
        expect(
            readRightHand({ isToolInHand: false, gun: WeaponId.Rifle }),
        ).toBe(RightHand.Weapon);
    });
});
