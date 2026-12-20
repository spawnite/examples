// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MathUtils } from "three";
import {
    CommandStatus,
    createGameWorld,
    defineGame,
} from "@spawnite/engine/core";
import { setWorldRole, WorldRole } from "@spawnite/engine/testing";
import {
    addSpreadShot,
    defaultRecoilRiseSeconds,
    readRecoilRadians,
    readSpreadRadians,
    type SpreadStance,
} from "@spawnite/engine/weapons";
import { WeaponReadiness } from "@spawnite/engine";
import {
    GunFamily,
    readFamily,
    readRoundItem,
    RoundKind,
    WeaponId,
    weaponData,
} from "../../src/weapons/arms";
import {
    advanceReload,
    answerLoad,
    answerShot,
    countUnansweredRounds,
    createHand,
    createLoadLedger,
    createShotLedger,
    answerHandShots,
    readCrosshairReadiness,
    readHandReadiness,
    readReloadShare,
    noteLoadSent,
    noteShotSent,
    noteShotSpent,
    PullResult,
    readBagRounds,
    type AppliedLoad,
    type GunHand,
    pullTrigger,
    settleHand,
    settleSeconds,
    startReload,
    undoLoad,
} from "../../src/weapons/hand";

/** A refused load of one round into a hand's first magazine, for no
 *  reload, refused for good rather than for its timing. */
const refusal = {
    count: 1,
    displaced: 0,
    magazine: 0,
    reload: null,
    isEarly: false,
};

/** A hand of `gun` holding `loaded` rounds, ready to fire. */
function loadedHand(gun: WeaponId, loaded: number) {
    const hand = createHand(gun);
    hand.loaded = loaded;
    return hand;
}

describe("a gun's hand", () => {
    it("fires nothing with an empty gun", () => {
        const hand = createHand(WeaponId.Revolver);
        expect(pullTrigger(hand, 1)).toBe(PullResult.Empty);
        expect(hand.shots).toBe(0);
    });

    it("fires a loaded gun and takes a round", () => {
        const hand = loadedHand(WeaponId.Revolver, 6);
        expect(pullTrigger(hand, 1)).toBe(PullResult.Fired);
        expect(hand.loaded).toBe(5);
        expect(hand.shots).toBe(1);
    });

    it("does nothing with the rifle's shot during the bolt's cycle", () => {
        const hand = loadedHand(WeaponId.Rifle, 5);
        expect(pullTrigger(hand, 10)).toBe(PullResult.Fired);
        //  1.3 s of bolt: a press at 0.5 s and at 1.29 s does nothing.
        expect(pullTrigger(hand, 10.5)).toBe(PullResult.Cycling);
        expect(pullTrigger(hand, 11.29)).toBe(PullResult.Cycling);
        expect(hand.loaded).toBe(4);
        expect(pullTrigger(hand, 11.3)).toBe(PullResult.Fired);
        expect(hand.loaded).toBe(3);
    });

    it("fires the start revolver once each 0.8 s as its hammer is cocked, and the double action each 0.4 s", () => {
        for (const { gun, seconds } of [
            { gun: WeaponId.Revolver, seconds: 0.8 },
            { gun: WeaponId.DoubleActionRevolver, seconds: 0.4 },
        ]) {
            const hand = loadedHand(gun, 6);
            expect(pullTrigger(hand, 10), gun).toBe(PullResult.Fired);
            expect(pullTrigger(hand, 10 + seconds - 0.01), gun).toBe(
                PullResult.Cycling,
            );
            expect(pullTrigger(hand, 10 + seconds), gun).toBe(PullResult.Fired);
            //  The room's rate rule holds the same cycle.
            expect(weaponData[gun].weapon.shotsPerSecond, gun).toBeCloseTo(
                1 / seconds,
            );
        }
    });

    it("fires a press on the frame the cycle ends, on a clock summed from frames", () => {
        //  The page's clock adds each frame's seconds, as
        //  `advancePageSeconds` does, so whole frames after a shot read a
        //  float's last digit short of the cycle as often as not.
        for (const frameSeconds of [1 / 60, 1 / 30, 0.05]) {
            const cycleFrames = Math.round(0.8 / frameSeconds);
            const clock: number[] = [];
            for (let at = 0, frame = 0; frame < 400; frame++) {
                clock.push(at);
                at += frameSeconds;
            }
            for (let shot = 0; shot + cycleFrames < clock.length; shot++) {
                const hand = loadedHand(WeaponId.Revolver, 6);
                expect(pullTrigger(hand, clock[shot])).toBe(PullResult.Fired);
                //  A frame short of the cycle still does nothing.
                expect(
                    pullTrigger(hand, clock[shot + cycleFrames - 1]),
                    `${frameSeconds} s frames, shot on frame ${shot}`,
                ).toBe(PullResult.Cycling);
                //  The crosshair reads the gun ready on the frame it fires.
                expect(readHandReadiness(hand, clock[shot + cycleFrames])).toBe(
                    WeaponReadiness.Ready,
                );
                expect(
                    pullTrigger(hand, clock[shot + cycleFrames]),
                    `${frameSeconds} s frames, shot on frame ${shot}`,
                ).toBe(PullResult.Fired);
            }
        }
    });

    it("loads the revolver a round at a time, 2.4 s for six", () => {
        const hand = createHand(WeaponId.Revolver);
        expect(startReload(hand, 0, 24)).toBe(true);
        expect(advanceReload(hand, 0.39, 24)).toBe(0);
        expect(advanceReload(hand, 0.4, 24)).toBe(1);
        expect(hand.loaded).toBe(1);
        expect(advanceReload(hand, 1.2, 23)).toBe(2);
        expect(hand.loaded).toBe(3);
        expect(advanceReload(hand, 2.4, 21)).toBe(3);
        expect(hand.loaded).toBe(6);
        expect(hand.reload).toBeNull();
    });

    it("stops the revolver's reload at a fire press, and fires with what is loaded", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, 24);
        advanceReload(hand, 0.8, 24);
        expect(hand.loaded).toBe(2);
        expect(pullTrigger(hand, 0.9)).toBe(PullResult.Fired);
        expect(hand.reload).toBeNull();
        expect(hand.loaded).toBe(1);
        //  Nothing more enters once the press closed it.
        expect(advanceReload(hand, 5, 22)).toBe(0);
        expect(hand.loaded).toBe(1);
    });

    it("loads no more rounds than the bag holds", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, 2);
        expect(advanceReload(hand, 2.4, 2)).toBe(2);
        expect(hand.loaded).toBe(2);
        expect(hand.reload).toBeNull();
    });

    it("refuses a reload with a full gun or an empty bag", () => {
        expect(startReload(loadedHand(WeaponId.Revolver, 6), 0, 24)).toBe(
            false,
        );
        expect(startReload(createHand(WeaponId.Revolver), 0, 0)).toBe(false);
    });

    it("loads an empty rifle by a stripper clip in 2.25 s, and tops it up a round each 0.375 s, the loading kit's", () => {
        const empty = createHand(WeaponId.Rifle);
        startReload(empty, 0, 20);
        expect(advanceReload(empty, 2.24, 20)).toBe(0);
        expect(advanceReload(empty, 2.25, 20)).toBe(5);
        expect(empty.loaded).toBe(5);
        const partial = loadedHand(WeaponId.Rifle, 3);
        startReload(partial, 0, 20);
        expect(advanceReload(partial, 0.375, 20)).toBe(1);
        expect(advanceReload(partial, 0.75, 19)).toBe(1);
        expect(partial.loaded).toBe(5);
        expect(partial.reload).toBeNull();
    });

    it("fires the blackwood and heartwood refits each 0.4 s, the double action's cycle", () => {
        for (const gun of [
            WeaponId.BlackwoodRevolver,
            WeaponId.HeartwoodRevolver,
        ]) {
            const hand = loadedHand(gun, 6);
            expect(pullTrigger(hand, 10), gun).toBe(PullResult.Fired);
            expect(pullTrigger(hand, 10.39), gun).toBe(PullResult.Cycling);
            expect(pullTrigger(hand, 10.4), gun).toBe(PullResult.Fired);
        }
    });

    it("loads the blackwood refit's six at once by a speedloader in 1.2 s", () => {
        const hand = createHand(WeaponId.BlackwoodRevolver);
        expect(startReload(hand, 0, 24)).toBe(true);
        expect(advanceReload(hand, 1.19, 24)).toBe(0);
        expect(hand.loaded).toBe(0);
        expect(readReloadShare(hand, 0.6)).toBeCloseTo(0.5);
        expect(advanceReload(hand, 1.2, 24)).toBe(6);
        expect(hand.loaded).toBe(6);
        expect(hand.reload).toBeNull();
    });

    it("throws out the live rounds of a top-up, and takes six from the bag for it", () => {
        const hand = loadedHand(WeaponId.HeartwoodRevolver, 2);
        expect(startReload(hand, 0, 24)).toBe(true);
        expect(advanceReload(hand, 1.2, 24)).toBe(6);
        expect(hand.loaded).toBe(6);
        //  A bag short of a cylinder loads what it holds, three for two.
        const short = loadedHand(WeaponId.BlackwoodRevolver, 2);
        expect(startReload(short, 0, 3)).toBe(true);
        expect(advanceReload(short, 1.2, 3)).toBe(3);
        expect(short.loaded).toBe(3);
    });

    it("refuses a speedloader that would leave no more rounds in than before", () => {
        expect(
            startReload(loadedHand(WeaponId.BlackwoodRevolver, 6), 0, 24),
        ).toBe(false);
        expect(
            startReload(loadedHand(WeaponId.BlackwoodRevolver, 3), 0, 3),
        ).toBe(false);
        expect(startReload(createHand(WeaponId.BlackwoodRevolver), 0, 0)).toBe(
            false,
        );
    });

    it("keeps the cylinder where the bag ran short of it before the speedloader seats", () => {
        const hand = loadedHand(WeaponId.BlackwoodRevolver, 2);
        startReload(hand, 0, 6);
        //  The spare rounds left the bag during the reload: two remain.
        expect(advanceReload(hand, 1.2, 2)).toBe(0);
        expect(hand.loaded).toBe(2);
        expect(hand.reload).toBeNull();
    });

    it("gives back the cylinder a refused speedloader threw out, less any shot since", () => {
        const hand = loadedHand(WeaponId.BlackwoodRevolver, 2);
        startReload(hand, 0, 24);
        advanceReload(hand, 1.2, 24);
        const { magazine } = hand;
        pullTrigger(hand, 1.3);
        undoLoad(hand, { ...refusal, count: 6, displaced: 2, magazine });
        expect(hand.loaded).toBe(1);
        //  A hand load's refusal takes back only what went in.
        const byHand = loadedHand(WeaponId.Revolver, 3);
        undoLoad(byHand, refusal);
        expect(byHand.loaded).toBe(2);
    });

    it("ends the reload a round was loaded for where the room refuses it for good, and the room's count comes back", () => {
        //  As a magazine the room holds full, or a bag too full to take back
        //  the rounds of the kind it held.
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, Infinity);
        const loadedFor = hand.reload;
        expect(advanceReload(hand, 0.4, Infinity)).toBe(1);
        undoLoad(hand, { ...refusal, reload: loadedFor });
        expect(hand.loaded).toBe(0);
        expect(hand.reload).toBeNull();
    });

    it("runs a reload on where the room refuses a round for its timing, and retries it", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, Infinity);
        const loadedFor = hand.reload;
        advanceReload(hand, 0.4, Infinity);
        undoLoad(hand, { ...refusal, reload: loadedFor, isEarly: true });
        expect(hand.loaded).toBe(0);
        expect(hand.reload).toBe(loadedFor);
        expect(advanceReload(hand, 0.8, Infinity)).toBe(1);
    });

    it("leaves a newer reload and its rounds where an earlier magazine's round is refused late", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, Infinity);
        const loadedFor = hand.reload;
        advanceReload(hand, 0.4, Infinity);
        //  A hold of the reload key steps to charcoal, and a charcoal
        //  round enters, before the plain round's refusal lands.
        hand.reload = null;
        expect(startReload(hand, 0.5, 3, RoundKind.Charcoal)).toBe(true);
        const newer = hand.reload;
        expect(advanceReload(hand, 0.9, 3)).toBe(1);
        undoLoad(hand, { ...refusal, reload: loadedFor });
        expect(hand.reload).toBe(newer);
        expect(hand.loaded).toBe(1);
    });

    it("keeps the rounds of a magazine of the same kind loaded since, as after a step away and back", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, Infinity);
        advanceReload(hand, 0.4, Infinity);
        hand.reload = null;
        startReload(hand, 0.5, 3, RoundKind.Charcoal);
        hand.reload = null;
        startReload(hand, 1, Infinity, RoundKind.Plain);
        advanceReload(hand, 3.4, Infinity);
        expect(hand.loaded).toBe(6);
        //  The first plain round's refusal lands after the new magazine
        //  filled.
        undoLoad(hand, refusal);
        expect(hand.loaded).toBe(6);
    });

    it("takes the round back and starts nothing where the refusal lands after its reload ended", () => {
        const hand = createHand(WeaponId.Revolver);
        startReload(hand, 0, Infinity);
        const loadedFor = hand.reload;
        advanceReload(hand, 2.4, Infinity);
        expect(hand.reload).toBeNull();
        undoLoad(hand, { ...refusal, reload: loadedFor });
        expect(hand.loaded).toBe(5);
        expect(hand.reload).toBeNull();
    });

    it("keeps the live rounds where a fire press closes the speedloader early", () => {
        const hand = loadedHand(WeaponId.BlackwoodRevolver, 2);
        startReload(hand, 0, 24);
        expect(pullTrigger(hand, 0.5)).toBe(PullResult.Fired);
        expect(hand.loaded).toBe(1);
        expect(advanceReload(hand, 5, 24)).toBe(0);
        expect(hand.loaded).toBe(1);
    });

    it("tells the crosshair it cycles, reloads, is empty or is ready", () => {
        const hand = loadedHand(WeaponId.Rifle, 2);
        expect(readHandReadiness(hand, 0)).toBe(WeaponReadiness.Ready);
        pullTrigger(hand, 0);
        expect(readHandReadiness(hand, 1)).toBe(WeaponReadiness.Cooldown);
        expect(readHandReadiness(hand, 1.3)).toBe(WeaponReadiness.Ready);
        pullTrigger(hand, 1.3);
        //  Empty over the bolt's cycle, as the crosshair asks.
        expect(readHandReadiness(hand, 1.5)).toBe(WeaponReadiness.Empty);
        startReload(hand, 3, 20);
        expect(readHandReadiness(hand, 3)).toBe(WeaponReadiness.Reloading);
    });

    it("fills the reload ring with the clip's time or the rounds in", () => {
        const empty = createHand(WeaponId.Rifle);
        expect(readReloadShare(empty, 0)).toBeUndefined();
        startReload(empty, 0, 20);
        expect(readReloadShare(empty, 0)).toBeCloseTo(0);
        expect(readReloadShare(empty, 1.125)).toBeCloseTo(0.5);
        const revolver = loadedHand(WeaponId.Revolver, 3);
        startReload(revolver, 0, 20);
        //  Three to load, and the first halfway.
        expect(readReloadShare(revolver, 0.2)).toBeCloseTo(0.5 / 3);
    });

    it("runs the ring from empty over the rounds this reload loads, from four rounds in", () => {
        const { roundSeconds } = weaponData[WeaponId.Revolver].rounds;
        const hand = loadedHand(WeaponId.Revolver, 4);
        startReload(hand, 0, 20);
        expect(readReloadShare(hand, 0)).toBeCloseTo(0);
        expect(advanceReload(hand, roundSeconds, 20)).toBe(1);
        expect(readReloadShare(hand, roundSeconds)).toBeCloseTo(0.5);
        //  The last round due: the ring is full as it enters.
        expect(readReloadShare(hand, 2 * roundSeconds)).toBeCloseTo(1);
        expect(advanceReload(hand, 2 * roundSeconds, 19)).toBe(1);
        expect(readReloadShare(hand, 2 * roundSeconds)).toBeUndefined();
    });

    it("fills the ring over the one round a short bag loads, and over the rounds the bag holds as it changes", () => {
        const { roundSeconds } = weaponData[WeaponId.Revolver].rounds;
        const hand = loadedHand(WeaponId.Revolver, 4);
        startReload(hand, 0, 1);
        expect(readReloadShare(hand, 0, 1)).toBeCloseTo(0);
        expect(readReloadShare(hand, roundSeconds / 2, 1)).toBeCloseTo(0.5);
        expect(readReloadShare(hand, roundSeconds, 1)).toBeCloseTo(1);
        //  A round picked up before the first enters: two to load.
        expect(readReloadShare(hand, roundSeconds / 2, 2)).toBeCloseTo(0.25);
        expect(advanceReload(hand, roundSeconds, 2)).toBe(1);
        expect(readReloadShare(hand, roundSeconds, 1)).toBeCloseTo(0.5);
        //  Two in the bag at the start and one gone before the first
        //  enters: the ring fills over the one left.
        const other = loadedHand(WeaponId.Revolver, 4);
        startReload(other, 0, 2);
        expect(readReloadShare(other, roundSeconds / 2, 1)).toBeCloseTo(0.5);
    });

    it("draws no ring once the bag can load no more rounds, by hand, by clip or by speedloader", () => {
        const { roundSeconds } = weaponData[WeaponId.Revolver].rounds;
        //  The one spare gone before the first round enters.
        const before = loadedHand(WeaponId.Revolver, 4);
        startReload(before, 0, 1);
        expect(readReloadShare(before, roundSeconds / 2, 0)).toBeUndefined();
        //  The bag emptied after one round entered.
        const after = loadedHand(WeaponId.Revolver, 3);
        startReload(after, 0, 2);
        expect(advanceReload(after, roundSeconds, 2)).toBe(1);
        expect(readReloadShare(after, 1.5 * roundSeconds, 0)).toBeUndefined();
        //  A clip with the bag emptied before it seats.
        const rifle = createHand(WeaponId.Rifle);
        startReload(rifle, 0, 20);
        expect(readReloadShare(rifle, 1.125, 0)).toBeUndefined();
        //  A speedloader the bag no longer fills past what is in.
        const loader = loadedHand(WeaponId.BlackwoodRevolver, 2);
        startReload(loader, 0, 6);
        expect(readReloadShare(loader, 0.6, 2)).toBeUndefined();
        expect(readReloadShare(loader, 0.6, 6)).toBeCloseTo(0.5);
    });

    it("keeps the reload ring through a sprint, and puts the gun down otherwise", () => {
        const hand = loadedHand(WeaponId.Revolver, 4);
        const sprint = { isSprinting: true, isPutDown: false };
        expect(readCrosshairReadiness(hand, 0, sprint)).toBe(
            WeaponReadiness.Unavailable,
        );
        startReload(hand, 0, 20);
        expect(readCrosshairReadiness(hand, 0, sprint)).toBe(
            WeaponReadiness.Reloading,
        );
        //  A swing or a holster puts the gun away, ring and all.
        expect(
            readCrosshairReadiness(hand, 0, {
                isSprinting: true,
                isPutDown: true,
            }),
        ).toBe(WeaponReadiness.Unavailable);
        expect(
            readCrosshairReadiness(hand, 0, {
                isSprinting: false,
                isPutDown: false,
            }),
        ).toBe(WeaponReadiness.Reloading);
    });
});

/** The cone in degrees on `hand` at `now`, as the design's table gives it:
 *  the game's numbers read through the engine's spread. */
function readSpreadDegrees(hand: GunHand, now: number, stance: SpreadStance) {
    return MathUtils.radToDeg(
        readSpreadRadians(weaponData[hand.gun].spread, {
            bloom: hand.bloom,
            nowSeconds: now,
            stance,
        }),
    );
}

/** Fires `hand` from the hip at `now`, its shot taking the spread's bloom,
 *  as the trigger does. */
function fire(hand: GunHand, now: number) {
    expect(pullTrigger(hand, now)).toBe(PullResult.Fired);
    addSpreadShot(weaponData[hand.gun].spread, {
        bloom: hand.bloom,
        nowSeconds: now,
        stance: { isAimed: false },
        seed: hand.shots,
    });
}

describe("the spread", () => {
    it("opens from the hip and closes aimed, at Arc Raiders' Ferro's 2.5 and 0.25", () => {
        const rifle = createHand(WeaponId.Rifle);
        expect(readSpreadDegrees(rifle, 0, { isAimed: false })).toBeCloseTo(
            2.5,
        );
        expect(readSpreadDegrees(rifle, 0, { isAimed: true })).toBeCloseTo(
            0.25,
        );
    });

    it("multiplies by how the shooter moves, up to the gun's most", () => {
        const revolver = createHand(WeaponId.Revolver);
        expect(
            readSpreadDegrees(revolver, 0, { isAimed: false, isWalking: true }),
        ).toBeCloseTo(1.5 * 1.1);
        expect(
            readSpreadDegrees(revolver, 0, {
                isAimed: false,
                isCrouched: true,
            }),
        ).toBeCloseTo(1.5 * 0.7);
        //  1.5 times 1.1 and 2.5 is past the revolver's most of 3.5.
        expect(
            readSpreadDegrees(revolver, 0, {
                isAimed: false,
                isWalking: true,
                isInAir: true,
            }),
        ).toBeCloseTo(3.5);
        //  The rifle walks at 1.5: its 2.5 times 1.5 walking, and past its
        //  most of 6 in the air.
        const rifle = createHand(WeaponId.Rifle);
        expect(
            readSpreadDegrees(rifle, 0, { isAimed: false, isWalking: true }),
        ).toBeCloseTo(2.5 * 1.5);
        expect(
            readSpreadDegrees(rifle, 0, {
                isAimed: false,
                isWalking: true,
                isInAir: true,
            }),
        ).toBeCloseTo(6);
    });

    it("blooms each shot of the plain revolver by 0.85 degrees, holds 0.15 s, and recovers at 3.4 a second, gone before its 0.8 s cycle", () => {
        const revolver = loadedHand(WeaponId.Revolver, 6);
        fire(revolver, 0);
        expect(readSpreadDegrees(revolver, 0, { isAimed: false })).toBeCloseTo(
            1.5 + 0.85,
        );
        expect(
            readSpreadDegrees(revolver, 0.15, { isAimed: false }),
        ).toBeCloseTo(2.35);
        expect(
            readSpreadDegrees(revolver, 0.3, { isAimed: false }),
        ).toBeCloseTo(2.35 - 3.4 * 0.15);
        expect(
            readSpreadDegrees(revolver, 0.4, { isAimed: false }),
        ).toBeCloseTo(1.5);
        //  Aimed, the bloom sits on the aim's 0.45, the Burletta's.
        expect(readSpreadDegrees(revolver, 0, { isAimed: true })).toBeCloseTo(
            0.45 + 0.85,
        );
    });

    it("blooms the double action by 0.85 degrees, holds 0.1 s, and recovers at 4 a second, gone before its 0.4 s cycle", () => {
        const revolver = loadedHand(WeaponId.DoubleActionRevolver, 6);
        fire(revolver, 0);
        expect(
            readSpreadDegrees(revolver, 0.1, { isAimed: false }),
        ).toBeCloseTo(2.35);
        expect(
            readSpreadDegrees(revolver, 0.2, { isAimed: false }),
        ).toBeCloseTo(2.35 - 4 * 0.1);
        expect(
            readSpreadDegrees(revolver, 0.32, { isAimed: false }),
        ).toBeCloseTo(1.5);
    });

    it("never blooms the hip past the gun's most", () => {
        const rifle = loadedHand(WeaponId.Rifle, 5);
        fire(rifle, 0);
        expect(readSpreadDegrees(rifle, 0, { isAimed: false })).toBeCloseTo(
            2.5 + 2,
        );
        expect(
            readSpreadDegrees(rifle, 0, { isAimed: false, isInAir: true }),
        ).toBeCloseTo(6);
        //  Aimed, the same bloom sits on the aim's 0.25.
        expect(readSpreadDegrees(rifle, 0, { isAimed: true })).toBeCloseTo(
            0.25 + 2,
        );
    });
});

describe("the recoil", () => {
    it("climbs the rifle 3 degrees and returns 70% of it over 0.35 s", () => {
        const { recoil } = weaponData[WeaponId.Rifle];
        const at = (seconds: number) =>
            MathUtils.radToDeg(readRecoilRadians(recoil, seconds));
        expect(at(0)).toBe(0);
        expect(at(defaultRecoilRiseSeconds)).toBeCloseTo(3);
        //  0.9 degrees left a shot, where 4.5 left 1.35.
        expect(at(defaultRecoilRiseSeconds + 0.35)).toBeCloseTo(3 * 0.3);
        expect(at(5)).toBeCloseTo(3 * 0.3);
    });

    it("climbs the revolver 4.5 degrees in 0.03 s and returns all of it by 0.63 s, as the Anvil's view is home by 0.6 s", () => {
        const { recoil } = weaponData[WeaponId.Revolver];
        const at = (seconds: number) =>
            MathUtils.radToDeg(readRecoilRadians(recoil, seconds));
        expect(at(0.03)).toBeCloseTo(4.5);
        //  Under half by 0.2 s, where the Anvil's stands at half.
        expect(at(0.2)).toBeGreaterThan(1.5);
        expect(at(0.2)).toBeLessThan(1.8);
        expect(at(0.03 + 0.6)).toBeCloseTo(0, 9);
    });
});

describe("the revolver's refits", () => {
    it("deal 50 and 125 a hit, the shot budgets' tiers 2 and 3", () => {
        expect(weaponData[WeaponId.BlackwoodRevolver].weapon.damage).toBe(50);
        expect(weaponData[WeaponId.HeartwoodRevolver].weapon.damage).toBe(125);
    });

    it("return each refit's recoil in 0.3 s, inside its 0.4 s cycle", () => {
        const at = (gun: WeaponId, seconds: number) =>
            readRecoilRadians(weaponData[gun].recoil, 0.03 + seconds);
        for (const gun of [
            WeaponId.DoubleActionRevolver,
            WeaponId.BlackwoodRevolver,
            WeaponId.HeartwoodRevolver,
        ]) {
            expect(at(gun, 0.15)).toBeGreaterThan(0.005);
            expect(at(gun, 0.3)).toBeCloseTo(0, 9);
        }
    });

    it("keep the top-break's family, so each draws and loads as the start revolver", () => {
        for (const gun of [
            WeaponId.BlackwoodRevolver,
            WeaponId.HeartwoodRevolver,
        ]) {
            expect(readFamily(gun)).toBe(GunFamily.Revolver);
            expect(readRoundItem(gun, RoundKind.Charcoal)).toBe(
                readRoundItem(WeaponId.Revolver, RoundKind.Charcoal),
            );
            expect(weaponData[gun].cock).toBeUndefined();
        }
    });
});

/** A bare world, a page's in a room where `isPage`, else a game played
 *  alone's. */
function openWorld(isPage: boolean) {
    const world = createGameWorld(defineGame({ name: "test", start: "test" }));
    if (isPage) setWorldRole(world, WorldRole.Page);
    return world;
}

describe("the hand's count against the step's", () => {
    it("takes a restart's saved rounds into the hand alone once nothing is in flight", () => {
        const alone = openWorld(false);
        const hand = loadedHand(WeaponId.Revolver, 0);
        const ledger = createShotLedger();
        const settle = { settledAt: 0 };

        answerHandShots(alone, ledger, { isJoined: false, lastShot: null });
        settleHand(hand, settle, { counted: 6, isInFlight: false, now: 1 });

        expect(hand.loaded).toBe(6);
        alone.destroy();
    });

    it("keeps a shot in flight alone until its own send answers it, then gives back the round the step refused it", () => {
        const alone = openWorld(false);
        const hand = loadedHand(WeaponId.Revolver, 6);
        const ledger = createShotLedger();
        const settle = { settledAt: 0 };
        /** One frame at `now`, with the step's count at `counted`. */
        const frame = (now: number, counted: number) => {
            answerHandShots(alone, ledger, { isJoined: false, lastShot: null });
            settleHand(hand, settle, {
                counted,
                isInFlight: ledger.size > 0,
                now,
            });
        };

        expect(pullTrigger(hand, 10)).toBe(PullResult.Fired);
        noteShotSent(ledger, 1, null);
        //  The step refused it: its count stays at six.
        frame(10.1, 6);
        frame(10.2 + settleSeconds, 6);
        expect(hand.loaded).toBe(5);
        answerShot(ledger, 1);
        frame(10.3 + settleSeconds, 6);
        expect(hand.loaded).toBe(5);
        frame(10.4 + 2 * settleSeconds, 6);
        expect(hand.loaded).toBe(6);
        alone.destroy();
    });

    it("drops the shots in flight on a page its room dropped, which answers none", () => {
        const page = openWorld(true);
        const ledger = createShotLedger();
        noteShotSent(ledger, 0, null);

        answerHandShots(page, ledger, { isJoined: true, lastShot: null });
        expect(ledger.size).toBe(1);
        answerHandShots(page, ledger, { isJoined: false, lastShot: null });
        expect(ledger.size).toBe(0);
        page.destroy();
    });
});

describe("the shots a page waits on", () => {
    it("answers every shot up to one the room judged, by its verdict or its refusal", () => {
        const ledger = createShotLedger();
        noteShotSent(ledger, 0, null);
        noteShotSent(ledger, 1, null);
        noteShotSent(ledger, 2, null);
        //  The room judges a page's shots in the order sent: a verdict on
        //  shot 1 answers shot 0 too.
        answerShot(ledger, 1);
        expect([...ledger.keys()]).toEqual([2]);
    });

    it("answers every shot up to the last one the magazine spent a round on", () => {
        const ledger = createShotLedger();
        noteShotSent(ledger, 0, null);
        noteShotSent(ledger, 1, null);
        noteShotSent(ledger, 2, null);
        //  Shot 2's verdict came first: the magazine naming it still
        //  answers the shots before it.
        answerShot(ledger, 2);
        noteShotSent(ledger, 3, { id: 2, landedAtSeconds: 104 / 60 });
        expect([...ledger.keys()]).toEqual([3]);
        //  However long the room stays quiet, a shot waits on it: the
        //  spend it saw as it left answers it never.
        noteShotSpent(ledger, { id: 2, landedAtSeconds: 104 / 60 });
        expect([...ledger.keys()]).toEqual([3]);
        noteShotSpent(ledger, { id: 3, landedAtSeconds: 105 / 60 });
        expect(ledger.size).toBe(0);
    });

    it("never takes a spend from an earlier connection as a new shot's answer", () => {
        const ledger = createShotLedger();
        noteShotSent(ledger, 40, null);
        //  A new connection numbers its shots from 0 again, and its page
        //  joined with the old connection's last spend, of shot 0 at the
        //  moment of step 100, under the same number and in the same step.
        noteShotSent(ledger, 0, { id: 0, landedAtSeconds: 100 / 60 });
        expect([...ledger.keys()]).toEqual([0]);
        noteShotSpent(ledger, { id: 0, landedAtSeconds: 100 / 60 });
        noteShotSpent(ledger, { id: 41, landedAtSeconds: 100 / 60 });
        expect([...ledger.keys()]).toEqual([0]);
        //  The new connection's spend lands on a later step.
        noteShotSpent(ledger, { id: 0, landedAtSeconds: 101 / 60 });
        expect(ledger.size).toBe(0);
    });

    describe("the bag's count through a reload", () => {
        const round = "revolver-charcoal-rounds";

        it("moves one way, frame by frame, whether the room's answer or its update comes first", () => {
            const ledger = createLoadLedger();
            let applied: AppliedLoad | null = null;
            const seen: number[] = [];
            //  Each frame reads the bag and the magazine's record of the
            //  last load as the room last sent them, as the readout does.
            const frame = (bag: number) =>
                seen.push(readBagRounds(ledger, round, bag, applied));
            frame(17);
            //  A round goes in; the answer lands a frame before the update.
            const first = noteLoadSent(ledger, round, 1, applied);
            frame(17);
            answerLoad(ledger, first, CommandStatus.Accepted);
            frame(17);
            applied = { id: first.id, loadedAtSeconds: 10 };
            frame(16);
            //  The next goes in; the update lands a frame before the answer.
            const second = noteLoadSent(ledger, round, 1, applied);
            frame(16);
            applied = { id: second.id, loadedAtSeconds: 11 };
            frame(15);
            answerLoad(ledger, second, CommandStatus.Accepted);
            frame(15);
            expect(seen).toEqual([17, 16, 16, 16, 15, 15, 15]);
        });

        it("counts each round once when a pickup lands in the same update as a take", () => {
            const ledger = createLoadLedger();
            let applied: AppliedLoad | null = null;
            const seen: number[] = [];
            const frame = (bag: number) =>
                seen.push(readBagRounds(ledger, round, bag, applied));
            frame(17);
            const fifth = noteLoadSent(ledger, round, 1, applied);
            frame(17);
            //  The room takes the fifth round as a chest gives one back:
            //  the bag holds 17 still.
            applied = { id: fifth.id, loadedAtSeconds: 10 };
            answerLoad(ledger, fifth, CommandStatus.Accepted);
            frame(17);
            const sixth = noteLoadSent(ledger, round, 1, applied);
            frame(17);
            applied = { id: sixth.id, loadedAtSeconds: 13 };
            frame(16);
            answerLoad(ledger, sixth, CommandStatus.Accepted);
            frame(16);
            expect(seen).toEqual([17, 16, 17, 16, 16, 16]);
        });

        it("counts a stripper clip's five once, and as unanswered until the answer", () => {
            const ledger = createLoadLedger();
            const item = "rifle-charcoal-rounds";
            const clip = noteLoadSent(ledger, item, 5, null);
            expect(readBagRounds(ledger, item, 20, null)).toBe(15);
            const applied = { id: clip.id, loadedAtSeconds: 4 };
            expect(readBagRounds(ledger, item, 15, applied)).toBe(15);
            //  Taken from the bag, but the room has not answered yet.
            expect(countUnansweredRounds(ledger, item)).toBe(5);
            answerLoad(ledger, clip, CommandStatus.Accepted);
            expect(countUnansweredRounds(ledger, item)).toBe(0);
            expect(readBagRounds(ledger, item, 15, applied)).toBe(15);
        });

        it("gives the bag back a load the room refused, or one a lost room left unknown", () => {
            const ledger = createLoadLedger();
            const refused = noteLoadSent(ledger, round, 2, null);
            const unknown = noteLoadSent(ledger, round, 1, null);
            expect(readBagRounds(ledger, round, 3, null)).toBe(0);
            answerLoad(ledger, refused, CommandStatus.Refused);
            expect(readBagRounds(ledger, round, 3, null)).toBe(2);
            answerLoad(ledger, unknown, CommandStatus.Unknown);
            expect(readBagRounds(ledger, round, 3, null)).toBe(3);
            expect(countUnansweredRounds(ledger, round)).toBe(0);
        });

        it("never takes an earlier connection's record of a load as a new load's", () => {
            const ledger = createLoadLedger();
            //  The page joined with an earlier connection's last load, its
            //  number 7, at game second 100.
            const earlier = { id: 7, loadedAtSeconds: 100 };
            noteLoadSent(ledger, round, 1, earlier);
            expect(readBagRounds(ledger, round, 17, earlier)).toBe(16);
            expect(
                readBagRounds(ledger, round, 16, {
                    id: 1,
                    loadedAtSeconds: 101,
                }),
            ).toBe(16);
        });
    });
});
