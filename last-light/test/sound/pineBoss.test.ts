// @vitest-environment node
import { expect, it } from "vitest";
import {
    BossCue,
    createHeardBoss,
    stepHeardBoss,
    type SeenBoss,
} from "../../src/sound/pineBoss";

//  What a page plays of the Pine's boss from what it sees of it frame to
//  frame: the toll as the event calls it, a roar as the page first sees
//  it, its tell, each kneel and rise, and the Pine held after it, nothing
//  a frame that only starts its hearing, and nothing a boss that left the
//  page's range and came back missed.

/** The boss as a page sees it standing, `kneels` knelt. */
const standing = (kneels = 0): SeenBoss => ({
    isNear: true,
    isCalled: true,
    boss: 7,
    kneels,
    isKneeling: false,
    isTelling: false,
    isHeld: false,
});

/** The event past its third wave, its boss out of the page's range. */
const unseen = (kneels = 0): SeenBoss => ({
    ...standing(kneels),
    boss: null,
    kneels: 0,
});

it("tolls as the event calls the boss, and roars once as the page first sees it", () => {
    const heard = createHeardBoss();
    expect(stepHeardBoss(heard, null, false)).toEqual([]);
    expect(
        stepHeardBoss(heard, { ...unseen(), isCalled: false }, false),
    ).toEqual([]);
    expect(stepHeardBoss(heard, unseen(), false)).toEqual([BossCue.Call]);
    expect(stepHeardBoss(heard, unseen(), false)).toEqual([]);
    expect(stepHeardBoss(heard, standing(), false)).toEqual([BossCue.Arrival]);
    expect(stepHeardBoss(heard, standing(), false)).toEqual([]);
});

it("tolls and stings only for a player near the fight, and never later for one who walks in", () => {
    const heard = createHeardBoss();
    const far = { ...unseen(), isNear: false };
    stepHeardBoss(heard, { ...far, isCalled: false }, true);
    expect(stepHeardBoss(heard, far, false)).toEqual([]);
    expect(stepHeardBoss(heard, unseen(), false)).toEqual([]);
    const away = createHeardBoss();
    stepHeardBoss(away, standing(3), true);
    expect(
        stepHeardBoss(away, { ...far, kneels: 0, isHeld: true }, false),
    ).toEqual([]);
    expect(stepHeardBoss(away, { ...unseen(), isHeld: true }, false)).toEqual(
        [],
    );
});

it("plays nothing of a boss already standing as the page starts hearing", () => {
    const heard = createHeardBoss();
    expect(stepHeardBoss(heard, standing(1), true)).toEqual([]);
    expect(stepHeardBoss(heard, standing(1), false)).toEqual([]);
});

it("plays nothing again for a boss that leaves the page's range and comes back, whatever it did meanwhile", () => {
    const heard = createHeardBoss();
    stepHeardBoss(heard, unseen(), true);
    expect(stepHeardBoss(heard, standing(), false)).toEqual([BossCue.Arrival]);
    expect(stepHeardBoss(heard, unseen(), false)).toEqual([]);
    //  It knelt out of range, and comes back kneeling.
    expect(
        stepHeardBoss(heard, { ...standing(1), isKneeling: true }, false),
    ).toEqual([]);
    expect(stepHeardBoss(heard, unseen(), false)).toEqual([]);
    //  It rose out of range, and comes back telling.
    expect(
        stepHeardBoss(heard, { ...standing(1), isTelling: true }, false),
    ).toEqual([]);
});

it("plays the tell as each slam's wind-up starts", () => {
    const heard = createHeardBoss();
    stepHeardBoss(heard, standing(), true);
    expect(
        stepHeardBoss(heard, { ...standing(), isTelling: true }, false),
    ).toEqual([BossCue.Tell]);
    expect(
        stepHeardBoss(heard, { ...standing(), isTelling: true }, false),
    ).toEqual([]);
    stepHeardBoss(heard, standing(), false);
    expect(
        stepHeardBoss(heard, { ...standing(), isTelling: true }, false),
    ).toEqual([BossCue.Tell]);
});

it("plays each kneel, and leaves the rise to the Warden's own roar", () => {
    const heard = createHeardBoss();
    stepHeardBoss(heard, standing(), true);
    expect(
        stepHeardBoss(heard, { ...standing(1), isKneeling: true }, false),
    ).toEqual([BossCue.Kneel]);
    expect(stepHeardBoss(heard, standing(1), false)).toEqual([]);
});

it("plays the Pine held once the boss is gone and the event held, and no rise for a boss that fell kneeling", () => {
    const heard = createHeardBoss();
    stepHeardBoss(heard, { ...standing(3), isKneeling: true }, true);
    expect(stepHeardBoss(heard, { ...unseen(3), isHeld: true }, false)).toEqual(
        [BossCue.Held],
    );
    expect(stepHeardBoss(heard, { ...unseen(3), isHeld: true }, false)).toEqual(
        [],
    );
});
