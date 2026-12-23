// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { expect, it } from "vitest";
import { comboTuning } from "../../../src/combat/combo";
import { findSwing, SwingName } from "../../../src/combat/swordplay";
import {
    ComboExit,
    readComboIcon,
    measureWeaponCueSwing,
    readSpinChargeRate,
    readSpinChargeShare,
    readSpinChargeStep,
    spinChargeLook,
    readWeaponCue,
    trackCombo,
    type ComboSeen,
} from "../../../src/combat/views/Combo";

holdTestTempo();

const combo = (stacks: number, breaks = 0, runOuts = 0, spends = 0) => ({
    stacks,
    blows: stacks,
    breaks,
    runOuts,
    spends,
});

/** The combo before the counter's first read. */
const unseen = (): ComboSeen => ({
    stacks: 0,
    blows: 0,
    breaks: -1,
    runOuts: -1,
    spends: -1,
});

it("shows the count from the first stack, and each loss its own way", () => {
    const seen = unseen();
    const read = (next: ReturnType<typeof combo>) => trackCombo(seen, next);
    expect(read(combo(0))).toBeNull();
    expect(read(combo(0))).toBeNull();
    expect(read(combo(1))).toEqual({ stacks: 1, exit: ComboExit.None });
    //  Nothing new to draw while the count holds.
    expect(read(combo(1))).toBeNull();
    expect(read(combo(3))).toEqual({ stacks: 3, exit: ComboExit.None });
    expect(read(combo(0, 1))).toEqual({ stacks: 3, exit: ComboExit.Broken });
    expect(read(combo(0, 1))).toBeNull();
    expect(read(combo(2, 1))).toEqual({ stacks: 2, exit: ComboExit.None });
    expect(read(combo(0, 1, 1))).toEqual({
        stacks: 2,
        exit: ComboExit.RunOut,
    });
    //  A skill spends them, such as the burst.
    expect(read(combo(6, 1, 1))).toEqual({ stacks: 6, exit: ComboExit.None });
    expect(read(combo(0, 1, 1, 1))).toEqual({
        stacks: 6,
        exit: ComboExit.Spent,
    });
});

it("shows a blow landed at the lock's last stack, whose moment starts over", () => {
    const seen = unseen();
    const held = { ...combo(4), blows: 4 };
    expect(trackCombo(seen, held)?.stacks).toBe(4);
    expect(trackCombo(seen, held)).toBeNull();
    expect(trackCombo(seen, { ...held, blows: 5 })).toEqual({
        stacks: 4,
        exit: ComboExit.None,
    });
});

it("shows no loss the page opened on", () => {
    const seen = unseen();
    expect(trackCombo(seen, combo(0, 4, 2))).toBeNull();
    expect(trackCombo(seen, combo(0, 4, 2))).toBeNull();
});

//  The adventurer's lit blade, a warm cream the cue must stand apart from.
const bladeCream = { r: 0xff, g: 0xf4, b: 0xd6 };
const toRgb = (hex: string) => ({
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
});
const distance = (a: typeof bladeCream, b: typeof bladeCream) =>
    Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

it("marks the weapon from the first stack, livelier at each level", () => {
    expect(readWeaponCue(0, 0)).toBeNull();
    const cues = [1, 5, 10, 15].map((stacks) =>
        readWeaponCue(stacks, comboTuning.stackSeconds),
    );
    const colors = cues.map((cue) => cue?.color ?? "");
    //  Each step its own colour, every one far from the blade's cream.
    expect(new Set(colors).size).toBe(4);
    for (const color of colors)
        expect(distance(toRgb(color), bladeCream)).toBeGreaterThan(90);
    for (let step = 1; step < cues.length; step++) {
        expect(cues[step]!.pulseSeconds).toBeLessThan(
            cues[step - 1]!.pulseSeconds,
        );
        expect(cues[step]!.embers).toBeGreaterThan(cues[step - 1]!.embers);
    }
    //  Embers from the first stack, so the cue shows with the blade at rest.
    expect(cues[0]!.embers).toBeGreaterThan(0);
    expect(readWeaponCue(comboTuning.levelStacks * 9, 1)?.color).toBe(
        colors[3],
    );
});

it("pulses once a beat as the moment runs down", () => {
    const beat = readWeaponCue(5, 6)!.pulseSeconds;
    const at = (secondsLeft: number) => readWeaponCue(5, secondsLeft)!.pulse;
    expect(at(6)).toBe(at(6 - beat * 0.5));
    expect(at(6 - beat * 1.01)).not.toBe(at(6));
    expect(at(6 - beat * 2.01)).not.toBe(at(6 - beat * 1.01));
});

it("draws the blade a step brighter at each level", () => {
    expect([1, 4, 5, 10, 15, 40].map(readComboIcon)).toEqual([
        "combo/blade-0.png",
        "combo/blade-0.png",
        "combo/blade-1.png",
        "combo/blade-2.png",
        "combo/blade-3.png",
        "combo/blade-3.png",
    ]);
});

//  The weapon's pulse should be subtle enough for a player to see
//  only when looking for it.
it("beats the weapon's brightness by a few percent, no faster than 1.2 s", () => {
    for (const stacks of [1, 5, 10, 15]) {
        const cue = readWeaponCue(stacks, comboTuning.stackSeconds)!;
        const swing = measureWeaponCueSwing(cue);
        expect(swing, `${stacks} stacks`).toBeLessThan(0.06);
        expect(swing, `${stacks} stacks`).toBeGreaterThan(0.01);
        expect(cue.pulseSeconds).toBeGreaterThanOrEqual(1.2);
    }
});

//  The spin's hold is its build-up: the blade gathers its colour while R
//  is held, whether the key or the wheel holds it, up to the ready flash.
it("gathers more embers as the spin charge fills, none outside a charge", () => {
    const charge = spinSwingCharge();
    const held = (heldSeconds: number) =>
        readSpinChargeStep({ isCharging: true, swing: 0, heldSeconds });
    expect(
        readSpinChargeStep({ isCharging: false, swing: 0, heldSeconds: 0 }),
    ).toBe(0);
    //  A press in a move charges once the move ends.
    expect(
        readSpinChargeStep({ isCharging: true, swing: 2, heldSeconds: 0 }),
    ).toBe(0);
    expect(held(0)).toBeGreaterThan(0);
    expect(held(charge / 2)).toBeGreaterThan(held(0));
    expect(held(charge)).toBe(spinChargeLook.steps);
    expect(held(charge * 2)).toBe(spinChargeLook.steps);
});

//  The ring at the feet fills with the hold, so a player reads how close
//  the spin is, not only that it charges.
it("reads the charge's share from the time R is held, 0 outside a charge", () => {
    const charge = spinSwingCharge();
    const held = (heldSeconds: number) =>
        readSpinChargeShare({ isCharging: true, swing: 0, heldSeconds });
    expect(
        readSpinChargeShare({ isCharging: false, swing: 0, heldSeconds: 0.3 }),
    ).toBe(0);
    expect(
        readSpinChargeShare({ isCharging: true, swing: 2, heldSeconds: 0.3 }),
    ).toBe(0);
    expect(held(0)).toBe(0);
    expect(held(charge / 4)).toBeCloseTo(0.25);
    expect(held(charge / 2)).toBeCloseTo(0.5);
    expect(held(charge)).toBe(1);
    expect(held(charge * 2)).toBe(1);
});

//  Fewer effects dims the charge at each step, as the staff's gathers dim,
//  rather than leaving the spin no build-up to see.
it("keeps a thinner charge under reduced effects at every step", () => {
    const { steps } = spinChargeLook;
    expect(readSpinChargeRate(0, true)).toBe(0);
    for (let step = 1; step <= steps; step += 1) {
        expect(readSpinChargeRate(step, true)).toBeGreaterThan(0);
        expect(readSpinChargeRate(step, true)).toBeLessThan(
            readSpinChargeRate(step, false),
        );
    }
});

const spinSwingCharge = () =>
    findSwing(SwingName.Spin)?.chargeSeconds ?? expect.unreachable("no charge");
