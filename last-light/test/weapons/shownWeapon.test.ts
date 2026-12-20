// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { GunAction, gunClip, stowSeconds } from "../../src/weapons/gunClips";
import {
    changeCarry,
    isStowDone,
    readJoinedCarry,
    readRoomTravel,
    readShownCarry,
    stepRenderCarry,
    type CarryState,
    type RenderCarryInput,
    type ShownWeapon,
} from "../../src/weapons/shownWeapon";

//  What a page's hands carry as the weapon in hand changes, and when a
//  weapon put away goes: the hands and the body both done, or the page
//  tired of waiting for the body's mark.

/** The revolver out since 10 s on the page's clock. */
const drawn: ShownWeapon = {
    gun: WeaponId.Revolver,
    travel: { from: 1, at: 10, isStowing: false },
    isMarkHeard: false,
    isPoseSeen: false,
};

/** The revolver put away at 20 s. */
const putAway = changeCarry(drawn, {
    inHand: null,
    before: WeaponId.Revolver,
    isToolInHand: false,
    now: 20,
});

/** Another player's page at `now`, the room's pose naming no weapon. */
const at = (now: number) => ({ now, roomGun: null, isLocal: false });

describe("a weapon put away", () => {
    it("stays in the hands on its way to the holster", () => {
        expect(putAway).toMatchObject({
            gun: WeaponId.Revolver,
            travel: { from: 1, at: 20, isStowing: true },
        });
    });

    it("starts no stow where the axe's swing takes the hand", () => {
        expect(
            changeCarry(drawn, {
                inHand: null,
                before: WeaponId.Revolver,
                isToolInHand: true,
                now: 20,
            }).gun,
        ).toBeNull();
    });

    it("comes out again from where its stow stands", () => {
        const again = changeCarry(putAway, {
            inHand: WeaponId.Revolver,
            before: null,
            isToolInHand: false,
            now: 20 + stowSeconds / 4,
        });
        expect(again.travel.isStowing).toBe(false);
        expect(again.travel.from).toBeCloseTo(0.75, 6);
    });

    it("lets another weapon come out from its own holster", () => {
        expect(
            changeCarry(putAway, {
                inHand: WeaponId.Rifle,
                before: null,
                isToolInHand: false,
                now: 20.1,
            }),
        ).toMatchObject({
            gun: WeaponId.Rifle,
            travel: { from: 0, isStowing: false },
        });
    });

    it("stays in the hands until they reach the holster, though the body's mark came first", () => {
        const marked = { ...putAway, isMarkHeard: true };
        expect(isStowDone(marked, at(20 + stowSeconds - 0.1))).toBe(false);
        expect(isStowDone(marked, at(20 + stowSeconds + 0.01))).toBe(true);
    });

    it("stays at the holster until the body's stow clip reaches its mark", () => {
        expect(isStowDone(putAway, at(20 + stowSeconds + 0.2))).toBe(false);
    });

    it("goes once the page has waited past a mark that never came", () => {
        expect(isStowDone(putAway, at(20 + stowSeconds + 1))).toBe(true);
    });

    it("goes on the player's own page once the room lets go of it after naming it", () => {
        const own = (now: number) => ({
            now,
            roomGun: null,
            isLocal: true,
        });
        expect(
            isStowDone(
                { ...putAway, isPoseSeen: true },
                own(20 + stowSeconds + 0.01),
            ),
        ).toBe(true);
    });

    it("stays on the player's own page through a let-go from before it was put away", () => {
        expect(
            isStowDone(putAway, {
                now: 20 + stowSeconds + 0.01,
                roomGun: null,
                isLocal: true,
            }),
        ).toBe(false);
    });

    it("never ends a weapon still drawn", () => {
        expect(isStowDone({ ...drawn, isMarkHeard: true }, at(100))).toBe(
            false,
        );
    });
});

describe("a weapon on its way back while the hand is taken", () => {
    it.each<[string, ShownWeapon, boolean, WeaponId | null]>([
        ["a heal's clip or a flare takes the hand", putAway, true, null],
        ["nothing else takes the hand", putAway, false, WeaponId.Revolver],
        ["a weapon still drawn is no stow", drawn, true, WeaponId.Revolver],
    ])("shows as the hands carry it where %s", (_, carry, isTaken, gun) => {
        expect(readShownCarry(carry, isTaken, 20.1).gun).toBe(gun);
    });

    it("is put away for good, so it stays away once the hand is free", () => {
        expect(readShownCarry(putAway, true, 20.1)).toMatchObject({
            gun: null,
            travel: { isStowing: false },
        });
    });
});

describe("what a page's carry becomes in one render", () => {
    /** The player's own page, the revolver on its way back since 20 s. */
    const stowing: CarryState = {
        carry: putAway,
        seen: null,
        hasRecord: true,
        isPhasePending: false,
    };
    /** That page at 20.1 s, nothing else changed. */
    const still: RenderCarryInput = {
        isLocal: true,
        inHand: null,
        roomGun: WeaponId.Revolver,
        hasHandRecord: true,
        isToolInHand: false,
        isHandInUse: false,
        now: 20.1,
    };

    it("keeps the same state where nothing changed", () => {
        const seen = { ...stowing, carry: { ...putAway, isPoseSeen: true } };
        expect(stepRenderCarry(seen, still)).toBe(seen);
    });

    it.each<[string, Partial<RenderCarryInput>, WeaponId | null, boolean]>([
        ["nothing else takes the hand", {}, WeaponId.Revolver, true],
        [
            "a heal's clip or a flare takes the hand",
            { isHandInUse: true },
            null,
            false,
        ],
        [
            "the revolver is drawn again",
            { inHand: WeaponId.Revolver },
            WeaponId.Revolver,
            false,
        ],
        [
            "the revolver is drawn again in the render a heal's clip is first seen",
            { inHand: WeaponId.Revolver, isHandInUse: true },
            WeaponId.Revolver,
            false,
        ],
    ])("carries a stow on where %s", (_, change, gun, isStowing) => {
        const { carry } = stepRenderCarry(stowing, { ...still, ...change });
        expect(carry.gun).toBe(gun);
        expect(carry.travel.isStowing).toBe(isStowing);
    });

    it("keeps a stow the hand was taken from ended once the hand is free", () => {
        const ended = stepRenderCarry(stowing, { ...still, isHandInUse: true });
        expect(stepRenderCarry(ended, still)).toBe(ended);
    });

    it("notes the room naming the weapon being put away", () => {
        expect(stepRenderCarry(stowing, still).carry.isPoseSeen).toBe(true);
    });

    it("joins another keeper's stow from his first hand record, and ends it where the hand is taken", () => {
        const before: CarryState = {
            carry: changeCarry(drawn, {
                inHand: null,
                before: null,
                isToolInHand: false,
                now: 20,
            }),
            seen: null,
            hasRecord: false,
            isPhasePending: false,
        };
        const remote = { ...still, isLocal: false };
        expect(stepRenderCarry(before, remote)).toMatchObject({
            carry: { gun: WeaponId.Revolver, travel: { isStowing: true } },
            hasRecord: true,
            isPhasePending: true,
        });
        expect(
            stepRenderCarry(before, { ...remote, isHandInUse: true }),
        ).toMatchObject({
            carry: { gun: null },
            hasRecord: true,
            isPhasePending: false,
        });
    });
});

describe("what another keeper's hands carry as a page first learns of them", () => {
    const join = (
        inHand: WeaponId | null,
        roomGun: WeaponId | null,
        isToolInHand = false,
    ) => readJoinedCarry({ inHand, roomGun, isToolInHand, now: 30 });

    it("carries the weapon in his hand, drawn until his first pose says otherwise", () => {
        expect(join(WeaponId.Rifle, WeaponId.Rifle)).toMatchObject({
            gun: WeaponId.Rifle,
            travel: { from: 1, at: 30, isStowing: false },
        });
    });

    it("carries the weapon the room's pose still names while he stows it", () => {
        expect(join(null, WeaponId.Rifle)).toMatchObject({
            gun: WeaponId.Rifle,
            travel: { isStowing: true },
        });
    });

    it("carries nothing for an empty hand, or while the hatchet holds it", () => {
        expect(join(null, null).gun).toBeNull();
        expect(join(null, WeaponId.Rifle, true).gun).toBeNull();
    });
});

describe("where another keeper's weapon stands by his first pose", () => {
    const draw = gunClip(WeaponId.Revolver, GunAction.Draw);
    const stow = gunClip(WeaponId.Revolver, GunAction.Stow);

    it("waits while no pose says, rather than taking the draw as done", () => {
        expect(readRoomTravel(undefined, WeaponId.Revolver, 30)).toBeNull();
    });

    it("stands partway out 0.16 s into the 0.4 s draw, and partway back through a stow", () => {
        const out = readRoomTravel(
            { clip: draw, timeSeconds: 0.16 },
            WeaponId.Revolver,
            30,
        );
        expect(out?.from).toBeCloseTo(0.4, 6);
        expect(out?.isStowing).toBe(false);
        const back = readRoomTravel(
            { clip: stow, timeSeconds: stowSeconds / 4 },
            WeaponId.Revolver,
            30,
        );
        expect(back?.isStowing).toBe(true);
        expect(back?.from).toBeCloseTo(0.75, 6);
    });

    it("stands drawn whole under any other clip", () => {
        expect(
            readRoomTravel(
                { clip: "idle", timeSeconds: 2 },
                WeaponId.Revolver,
                30,
            ),
        ).toEqual({ from: 1, at: 30, isStowing: false });
    });
});
