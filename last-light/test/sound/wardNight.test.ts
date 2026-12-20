// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SiegeStage } from "../../src/night/siege";
import {
    bellFreshSeconds,
    createHeardBlow,
    createHeardSiege,
    createHearingStart,
    lowFlameRearmShare,
    lowFlameShare,
    readWardPoint,
    stepHeardBlow,
    stepHeardSiege,
    stepHearingStart,
    WardCue,
    type SiegeHearing,
} from "../../src/sound/wardNight";

//  The cues a page owes a ward night, read from the siege's record frame
//  by frame: the bell as the night is called, each wave as it shows, the
//  low flame once under its share, the night held or lost, and a heavy's
//  blow on the ward as it lands. A page that first sees a night mid-way
//  plays nothing for what came before.

const rungAt = 1_000;

/** A siege's record as a page hears it, its bell rung at `rungAt`. */
const record = (fields: Partial<SiegeHearing> = {}): SiegeHearing => ({
    stage: SiegeStage.Ready,
    wave: 0,
    waves: 0,
    flame: 100,
    fullFlame: 100,
    rungAtSeconds: rungAt,
    ...fields,
});

describe("the cues a siege's record owes", () => {
    it("strikes the bell once as a night just rung first shows, and never again", () => {
        const heard = createHeardSiege();
        expect(stepHeardSiege(heard, record(), rungAt + 0.2)).toEqual([
            WardCue.Bell,
        ]);
        expect(stepHeardSiege(heard, record(), rungAt + 0.3)).toEqual([]);
        expect(stepHeardSiege(heard, record(), rungAt + 1)).toEqual([]);
    });

    it("strikes no bell for a night the page first sees long after its bell", () => {
        const heard = createHeardSiege();
        expect(
            stepHeardSiege(heard, record(), rungAt + bellFreshSeconds + 0.5),
        ).toEqual([]);
        //  Nor for one that joined mid-wave, its flame already low.
        const late = createHeardSiege();
        expect(
            stepHeardSiege(
                late,
                record({ stage: SiegeStage.Wave, flame: 10 }),
                rungAt + 0.5,
            ),
        ).toEqual([]);
        expect(
            stepHeardSiege(
                late,
                record({ stage: SiegeStage.Wave, flame: 9 }),
                rungAt + 1,
            ),
        ).toEqual([]);
    });

    it("strikes no bell for a night the page held from its first frame, however fresh", () => {
        const heard = createHeardSiege();
        expect(stepHeardSiege(heard, record(), rungAt + 0.2, true)).toEqual([]);
        expect(stepHeardSiege(heard, record(), rungAt + 0.3)).toEqual([]);
    });

    it("strikes the bell for a new night whose record reached the page seconds late", () => {
        const heard = createHeardSiege();
        expect(stepHeardSiege(heard, record(), rungAt + 3)).toEqual([
            WardCue.Bell,
        ]);
    });

    it("plays nothing for a flare, a change of the flame above its share, or a pot", () => {
        const heard = createHeardSiege();
        stepHeardSiege(heard, record({ stage: SiegeStage.Wave }), 0);
        expect(
            stepHeardSiege(
                heard,
                record({ stage: SiegeStage.Wave, flame: 60 }),
                1,
            ),
        ).toEqual([]);
    });

    it("plays no wave or side call from the record, which the room's event carries", () => {
        const heard = createHeardSiege();
        stepHeardSiege(heard, record(), rungAt + 10);
        const wave = record({ stage: SiegeStage.Wave });
        expect(stepHeardSiege(heard, wave, rungAt + 30)).toEqual([]);
        expect(stepHeardSiege(heard, wave, rungAt + 31)).toEqual([]);
    });

    it("calls nothing between waves", () => {
        const heard = createHeardSiege();
        stepHeardSiege(heard, record({ stage: SiegeStage.Wave }), 0, true);
        const settle = record({ stage: SiegeStage.Gap, wave: 1, waves: 3 });
        expect(stepHeardSiege(heard, settle, 0)).toEqual([]);
    });

    it("rings the held cue at the final wave's fall and leaves settlement quiet", () => {
        const heard = createHeardSiege();
        const lastWave = { wave: 3, waves: 3 };
        stepHeardSiege(
            heard,
            record({ ...lastWave, stage: SiegeStage.Wave }),
            0,
        );
        const settle = record({ ...lastWave, stage: SiegeStage.Gap });
        expect(stepHeardSiege(heard, settle, 1)).toEqual([WardCue.Held]);
        expect(stepHeardSiege(heard, settle, 2)).toEqual([]);
        expect(
            stepHeardSiege(
                heard,
                record({ ...lastWave, stage: SiegeStage.Held }),
                4,
            ),
        ).toEqual([]);
    });

    it("warns once as the flame falls under its share, and again only after it rose past the rearm", () => {
        const heard = createHeardSiege();
        const wave = (flame: number, fullFlame = 100) =>
            stepHeardSiege(
                heard,
                record({ stage: SiegeStage.Wave, flame, fullFlame }),
                0,
            );
        wave(80);
        expect(wave(lowFlameShare * 100 + 1)).toEqual([]);
        expect(wave(lowFlameShare * 100 - 1)).toEqual([WardCue.LowFlame]);
        expect(wave(10)).toEqual([]);
        //  An ember banked lifts it over the share, under the rearm.
        expect(wave(lowFlameShare * 100 + 5)).toEqual([]);
        expect(wave(lowFlameShare * 100 - 1)).toEqual([]);
        expect(wave(lowFlameRearmShare * 100 + 1)).toEqual([]);
        expect(wave(lowFlameShare * 100 - 1)).toEqual([WardCue.LowFlame]);
        //  A recount that keeps the share keeps the warning given.
        expect(wave((lowFlameShare - 0.01) * 175, 175)).toEqual([]);
    });

    it("stings a night held or lost as it ends, once, and not a retreat", () => {
        const held = createHeardSiege();
        stepHeardSiege(held, record({ stage: SiegeStage.Wave }), 0);
        expect(
            stepHeardSiege(held, record({ stage: SiegeStage.Held }), 0),
        ).toEqual([WardCue.Held]);
        expect(
            stepHeardSiege(held, record({ stage: SiegeStage.Held }), 0),
        ).toEqual([]);
        const lost = createHeardSiege();
        stepHeardSiege(lost, record({ stage: SiegeStage.Wave, flame: 5 }), 0);
        //  The flame's last fall ends the night: the loss, no warning.
        expect(
            stepHeardSiege(
                lost,
                record({ stage: SiegeStage.Lost, flame: 0 }),
                0,
            ),
        ).toEqual([WardCue.Lost]);
        const retreat = createHeardSiege();
        stepHeardSiege(retreat, record({ stage: SiegeStage.Gap }), 0);
        expect(
            stepHeardSiege(retreat, record({ stage: SiegeStage.Retreat }), 0),
        ).toEqual([]);
    });

    it("stings no end the page first saw ended", () => {
        const heard = createHeardSiege();
        expect(
            stepHeardSiege(heard, record({ stage: SiegeStage.Held }), 0),
        ).toEqual([]);
    });
});

describe("the page's first hearing", () => {
    it("takes the view's first frame and each welcome's frame as already there", () => {
        const start = createHearingStart();
        expect(stepHearingStart(start, 0)).toBe(true);
        expect(stepHearingStart(start, 0)).toBe(false);
        //  The join's welcome brings every night the room holds.
        expect(stepHearingStart(start, 1)).toBe(true);
        expect(stepHearingStart(start, 1)).toBe(false);
        //  A rejoin or a resync replaces the stream again.
        expect(stepHearingStart(start, 2)).toBe(true);
        expect(stepHearingStart(start, 2)).toBe(false);
    });
});

describe("a heavy's blow on the ward", () => {
    it("lands once as the page's clock reaches it, and not again as the room writes the next", () => {
        const blow = createHeardBlow();
        expect(stepHeardBlow(blow, -1, 10)).toBe(false);
        expect(stepHeardBlow(blow, 11.2, 10)).toBe(false);
        expect(stepHeardBlow(blow, 11.2, 11.1)).toBe(false);
        expect(stepHeardBlow(blow, 11.2, 11.2)).toBe(true);
        expect(stepHeardBlow(blow, 11.2, 11.3)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 11.3)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 15.25)).toBe(true);
    });

    it("lands as the room writes the next blow where the page's clock had not reached it", () => {
        const blow = createHeardBlow();
        stepHeardBlow(blow, 11.2, 10);
        expect(stepHeardBlow(blow, 15.2, 11.15)).toBe(true);
        expect(stepHeardBlow(blow, 15.2, 11.3)).toBe(false);
    });

    it("lands nothing for a run a flinch ended and a new run restarted between two frames", () => {
        const blow = createHeardBlow();
        stepHeardBlow(blow, 11.2, 10);
        //  Flinched at 9.9 and back on the rim at 11, its next 1.2 s on.
        expect(stepHeardBlow(blow, 12.2, 11)).toBe(false);
        expect(stepHeardBlow(blow, 12.2, 12.2)).toBe(true);
    });

    it("lands nothing for a run cancelled and restarted one interval on while the page drew no frame", () => {
        const blow = createHeardBlow();
        stepHeardBlow(blow, 11.2, 10);
        //  Flinched, back on the rim at 14, its next blow at 15.2.
        expect(stepHeardBlow(blow, 15.2, 14)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 15.2)).toBe(true);
    });

    it("sounds no blow the page's clock passed long ago, after a stall", () => {
        const blow = createHeardBlow();
        stepHeardBlow(blow, 11.2, 10);
        expect(stepHeardBlow(blow, 11.2, 13)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 13.1)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 15.3)).toBe(true);
    });

    it("lands nothing for a run a flinch ended before its blow", () => {
        const blow = createHeardBlow();
        stepHeardBlow(blow, 11.2, 10);
        expect(stepHeardBlow(blow, -1, 10.8)).toBe(false);
        expect(stepHeardBlow(blow, -1, 12)).toBe(false);
    });

    it("lands nothing for a blow that landed before the page first saw the heavy", () => {
        const blow = createHeardBlow();
        expect(stepHeardBlow(blow, 11.2, 11.5)).toBe(false);
        expect(stepHeardBlow(blow, 15.2, 11.6)).toBe(false);
    });
});

describe("where the cues sound from", () => {
    it("strikes the ward on the rim between the post and the heavy", () => {
        const point = readWardPoint({ x: 1, z: 1 }, { x: 1, z: 11 }, 8);
        expect(point.x).toBeCloseTo(1);
        expect(point.z).toBeCloseTo(9);
    });
});
