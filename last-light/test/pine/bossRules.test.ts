// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sustainedFire } from "../../src/weapons/sustainedFire";
import { WeaponId } from "../../src/weapons/arms";
import { wardenZoneData } from "../../src/weapons/wardenZones";
import {
    isMeterMet,
    pineBossBite,
    isWardenRoarDue,
    pineBossBetween,
    pineBossBlow,
    pineBossFloor,
    pineBossKnobs,
    pineBossStrike,
    pineBossTree,
    pineKneel,
    pineKneelNeed,
    pineStagger,
    readBossBite,
    readBossHitCap,
    readKneelNeed,
    readMeterShare,
    readQuarters,
    readReturnLead,
    readStaggerNeed,
    readTurnSeconds,
    readStrikeEmbers,
    readSlamTell,
    slamTellLook,
} from "../../src/pine/bossRules";
import { composePineWave } from "../../src/pine/rules";

const revolver = sustainedFire[WeaponId.Revolver].slow;
const rifle = sustainedFire[WeaponId.Rifle].slow;

describe("stopping the Warden's strike", () => {
    it("needs 1.5 s of the counted players' mean fire for each eight of them, at the head", () => {
        expect(pineStagger.fireSeconds).toEqual({ start: 1.5, min: 1, max: 3 });
        //  One player alone: a second and a half of their own fire.
        expect(readStaggerNeed([rifle])).toBeCloseTo(
            Math.max(1.5 * rifle, pineStagger.leastHealth),
        );
        //  Eight are one player's job, nine two players'.
        const eight = Array(8).fill(rifle);
        expect(readStaggerNeed(eight)).toBeCloseTo(readStaggerNeed([rifle]));
        expect(readStaggerNeed([...eight, rifle])).toBeCloseTo(2 * 1.5 * rifle);
        //  Sixteen, still a job for two, never for all.
        expect(readStaggerNeed(Array(16).fill(rifle))).toBeCloseTo(
            2 * 1.5 * rifle,
        );
        expect(readStaggerNeed([rifle], 3)).toBeCloseTo(3 * rifle);
        //  Nobody armed still asks the least.
        expect(readStaggerNeed([])).toBe(pineStagger.leastHealth);
    });

    it("lets one player stop it alone from a second into the 3 s tell", () => {
        //  Head hits count twice a body's, so 1.8 s of a revolver at the
        //  head deals 3.6 s of its fire.
        const reacted = pineBossStrike.windUpSeconds - 1.2;
        expect(2 * reacted * revolver).toBeGreaterThanOrEqual(
            readStaggerNeed([revolver]),
        );
    });
});

describe("bringing the Warden to its knee", () => {
    it("needs a third of the 15 s gap of the counted players' summed fire", () => {
        expect(pineKneelNeed.fireSeconds).toEqual({
            start: 5,
            min: 1,
            max: 15,
        });
        expect(readKneelNeed(Array(12).fill(rifle))).toBeCloseTo(
            5 * 12 * rifle,
        );
        //  A third of the crowd firing through the whole gap meets it.
        expect(15 * 4 * rifle).toBeCloseTo(
            readKneelNeed(Array(12).fill(rifle)),
        );
        expect(readKneelNeed([])).toBe(pineKneelNeed.leastHealth);
        expect(readKneelNeed([rifle], 1)).toBeCloseTo(
            Math.max(rifle, pineKneelNeed.leastHealth),
        );
    });

    it("kneels at most ten minutes, past any deadline, which the room ends sooner", () => {
        expect(pineKneel.seconds).toBe(600);
    });
});

describe("the Warden's meter on its health", () => {
    it("reads the share left over its floor, and met only at the floor of a meter", () => {
        const need = 100;
        const full = pineBossFloor + need;
        expect(readMeterShare(full, full)).toBe(1);
        expect(readMeterShare(pineBossFloor + 25, full)).toBeCloseTo(0.25);
        expect(readMeterShare(pineBossFloor, full)).toBe(0);
        expect(isMeterMet(pineBossFloor, full)).toBe(true);
        expect(isMeterMet(pineBossFloor + 1, full)).toBe(false);
        //  No meter stands at the floor alone.
        expect(readMeterShare(pineBossFloor, pineBossFloor)).toBe(0);
        expect(isMeterMet(pineBossFloor, pineBossFloor)).toBe(false);
    });

    it("takes a hit down to its floor and never past, nothing while it kneels, and only a head hit where only the head counts", () => {
        const open = { isKneeling: false, isHeadOnly: false, isHead: false };
        expect(readBossHitCap(51, open)).toBe(51 - pineBossFloor);
        expect(readBossHitCap(pineBossFloor, open)).toBe(0);
        expect(readBossHitCap(51, { ...open, isKneeling: true })).toBe(0);
        expect(readBossHitCap(51, { ...open, isHeadOnly: true })).toBe(0);
        expect(
            readBossHitCap(51, { ...open, isHeadOnly: true, isHead: true }),
        ).toBe(51 - pineBossFloor);
    });
});

describe("the last round's waves", () => {
    it("brings the third wave's hunters with twice its flame-biters and runners and no heavies, then twice its throwers with its heavies", () => {
        for (const counted of [1, 4, 13, 40]) {
            const third = composePineWave(3, counted);
            expect(composePineWave(4, counted)).toEqual({
                ...third,
                biters: 2 * third.biters,
                runners: 2 * third.runners,
                heavies: 0,
            });
            expect(composePineWave(5, counted)).toEqual({
                ...third,
                throwers: 2 * third.throwers,
            });
        }
    });
});

describe("the Warden's strike and blow", () => {
    it("takes 4% of the full flame each 12 s after a 3 s wind-up, whatever the roads: a fifth a minute unstopped", () => {
        expect(pineBossBite.share.start).toBe(0.04);
        expect(pineBossBite.intervalSeconds).toBe(12);
        expect(pineBossStrike.windUpSeconds).toBe(3);
        expect(
            (pineBossBite.share.start * 60) / pineBossBite.intervalSeconds,
        ).toBeCloseTo(0.2);
        expect(readBossBite(100)).toBeCloseTo(4);
        expect(readBossBite(2575)).toBeCloseTo(103);
        expect(readBossBite(100, 0.06)).toBeCloseTo(6);
    });

    it("deals 40 within 4 m after a 1.2 s tell", () => {
        expect(pineBossBlow).toMatchObject({
            damage: 40,
            reach: 4,
            windUpSeconds: 1.2,
        });
    });

    it("exports its knobs in order with their ranges", () => {
        expect(Object.keys(pineBossKnobs)).toEqual([
            "biteShare",
            "staggerFireSeconds",
            "kneelFireSeconds",
            "openingPerPlayers",
            "openingMost",
            "streamFireSeconds",
            "commonsMost",
        ]);
        expect(pineBossKnobs.biteShare).toEqual({
            start: 0.04,
            min: 0.02,
            max: 0.06,
        });
        expect(pineBossKnobs.staggerFireSeconds.start).toBe(1.5);
        expect(pineBossKnobs.kneelFireSeconds.start).toBe(5);
        expect(pineBossKnobs.openingPerPlayers).toEqual({
            start: 4,
            min: 0,
            max: 8,
        });
        expect(pineBossKnobs.openingMost).toEqual({
            start: 8,
            min: 2,
            max: 16,
        });
        expect(pineBossKnobs.streamFireSeconds.start).toBe(0);
        expect(pineBossKnobs.commonsMost).toEqual({
            start: 150,
            min: 6,
            max: 150,
        });
    });
});

describe("the boss's slam's tell on the ground", () => {
    it("draws the slam's reach from the tell's start, and a ring that grows to it as the tell ends", () => {
        expect(readSlamTell(0)).toEqual({
            edgeRadius: pineBossBlow.reach,
            fillRadius: 0,
            opacity: slamTellLook.leastOpacity,
        });
        expect(readSlamTell(0.5).fillRadius).toBeCloseTo(
            pineBossBlow.reach / 2,
        );
        expect(readSlamTell(1)).toEqual({
            edgeRadius: pineBossBlow.reach,
            fillRadius: pineBossBlow.reach,
            opacity: 1,
        });
        //  Its progress read off the streamed clock stays within the tell.
        expect(readSlamTell(1.4)).toEqual(readSlamTell(1));
        expect(readSlamTell(-0.2)).toEqual(readSlamTell(0));
    });
});

describe("the strike's embers", () => {
    it("scatter as many a minute as the design's 10 s strikes did", () => {
        //  A small crowd's: two a 10 s strike, twelve a minute, at five
        //  12 s strikes a minute.
        expect(readStrikeEmbers(4, 8) * 5).toBeCloseTo(12);
        //  A crowd's 4% of 2575 each 12 s is 85.8 flame each 10 s, 11
        //  embers a 10 s strike, 66 a minute.
        expect(readStrikeEmbers(103, 8) * 5).toBeCloseTo(66);
    });
});

describe("the Warden between its strikes", () => {
    it("turns by whole quarters, each a turn clip's length, and roars for its roar clip's", () => {
        const end = (name: "turn-left" | "turn-right" | "roar") =>
            wardenZoneData.timelines[name].at(-1)?.[0];
        expect(pineBossBetween.quarterSeconds).toBe(end("turn-left"));
        expect(pineBossBetween.quarterSeconds).toBe(end("turn-right"));
        expect(pineBossBetween.roarSeconds).toBe(end("roar"));
    });

    it.each([
        [0, 0],
        [44, 0],
        [-45, 0],
        [46, 1],
        [-90, -1],
        [135, 1],
        [136, 2],
        [-170, 2],
        [180, 2],
        [270, -1],
    ])("turns %s degrees as %s quarters", (degrees, quarters) => {
        expect(readQuarters((degrees * Math.PI) / 180)).toBe(quarters);
    });

    it("fits its recovery, a half turn there and back, its roar and its wind-up in one gap", () => {
        expect(
            pineBossTree.recoverSeconds +
                readTurnSeconds(Math.PI) +
                pineBossBetween.roarSeconds +
                readReturnLead(true, Math.PI) +
                pineBossStrike.windUpSeconds,
        ).toBeLessThanOrEqual(pineBossBite.intervalSeconds + 1e-9);
    });

    it("starts back for its strike a walk ahead when away from the trunk, and a turn ahead beside it", () => {
        expect(readReturnLead(false, Math.PI)).toBe(pineBossTree.returnSeconds);
        //  Two quarters, and the margin.
        expect(readReturnLead(true, Math.PI)).toBeCloseTo(
            2 * pineBossBetween.quarterSeconds +
                pineBossBetween.leadMarginSeconds,
        );
        //  A small turn back runs at its turn rate.
        expect(readReturnLead(true, Math.PI / 8)).toBeCloseTo(
            Math.PI / 8 / pineBossBetween.turnRadiansPerSecond +
                pineBossBetween.leadMarginSeconds,
        );
        expect(readReturnLead(true, 0)).toBeCloseTo(
            pineBossBetween.leadMarginSeconds,
        );
    });

    //  A lone defender: the strike's recovery, the turn there, a roar and
    //  a second where the gap has room, the turn back and the wind-up,
    //  against the 12-second strike clock. A lone defender within 45
    //  degrees keeps it the least busy, about half a gap.
    it.each([
        [0, 2, 0.52],
        [1, 2, 0.62],
        [2, 1, 0.61],
    ])(
        "keeps a lone defender %s quarters off the trunk in %s roars a gap, busy at least %s of it",
        (quarters, roars, busy) => {
            const turn = quarters * pineBossBetween.quarterSeconds;
            const work =
                pineBossTree.recoverSeconds +
                turn +
                roars * pineBossBetween.roarSeconds +
                turn +
                pineBossStrike.windUpSeconds;
            const gap = pineBossBite.intervalSeconds;
            //  The roars fit with the lead's margin.
            expect(
                work + pineBossBetween.leadMarginSeconds,
            ).toBeLessThanOrEqual(gap);
            expect(work / gap).toBeGreaterThanOrEqual(busy);
        },
    );

    it("takes a turn's whole quarters at a clip each and what is left at its turn rate", () => {
        const degrees = (value: number) => (value * Math.PI) / 180;
        //  A quarter and 10 degrees more.
        expect(readTurnSeconds(degrees(100))).toBeCloseTo(
            pineBossBetween.quarterSeconds +
                degrees(10) / pineBossBetween.turnRadiansPerSecond,
        );
        //  Two quarters, and 44 degrees back.
        expect(readTurnSeconds(degrees(-136))).toBeCloseTo(
            2 * pineBossBetween.quarterSeconds +
                degrees(44) / pineBossBetween.turnRadiansPerSecond,
        );
    });

    it("roars once a gap, only where the roar ends before it must turn back", () => {
        const windUp = pineBossStrike.windUpSeconds;
        const due = 100;
        const lastStrike = due - pineBossBite.intervalSeconds;
        const ask = {
            nowSeconds: lastStrike + 1,
            dueAtSeconds: due,
            roaredAtSeconds: -1,
            leadSeconds: 1,
            windUpSeconds: windUp,
        };
        expect(isWardenRoarDue(ask)).toBe(true);
        //  It roared in this gap already.
        expect(
            isWardenRoarDue({ ...ask, roaredAtSeconds: lastStrike + 0.5 }),
        ).toBe(false);
        //  A roar in the gap before counts for nothing.
        expect(
            isWardenRoarDue({ ...ask, roaredAtSeconds: lastStrike - 1 }),
        ).toBe(true);
        //  Too late: its roar would run into the turn back.
        expect(
            isWardenRoarDue({
                ...ask,
                nowSeconds:
                    due - windUp - 1 - pineBossBetween.roarSeconds + 0.01,
            }),
        ).toBe(false);
    });
});
