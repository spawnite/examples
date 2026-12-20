// @vitest-environment node
import { expect, it } from "vitest";
import { type Juicery, JuiceryTrait } from "../../src/juice/upgrades";
import { countPressUpgrades } from "../../src/views/PressUpgradeMoment";
import { readTapSquash, readUpgradePop } from "../../src/views/tapSquash";

//  A press upgrade's moment: the count every press pops on, which rises
//  with each upgrade a press wears and with nothing else the Juicery
//  buys, and the pop's shape, deeper and longer than a tap's.

const fresh: Juicery = JuiceryTrait.schema;

it("counts each upgrade a press wears and nothing else", () => {
    expect(countPressUpgrades(fresh)).toBe(0);
    expect(
        countPressUpgrades({
            ...fresh,
            orangeOrchard: true,
            secondPress: true,
            citrusTwist: true,
        }),
    ).toBe(0);
    expect(
        countPressUpgrades({
            ...fresh,
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            orangeLabels: true,
            mangoLabels: true,
            premiumBottles: true,
        }),
    ).toBe(6);
});

/** The pop's shape sampled every 10 ms until it ends. */
function samplePop() {
    const samples = [];
    for (let seconds = 0; ; seconds += 0.01) {
        const pop = readUpgradePop(seconds);
        if (!pop) return { samples, seconds };
        samples.push(pop);
    }
}

it("squats, grows well past the press's height and settles", () => {
    const { samples, seconds } = samplePop();
    expect(samples[0].height).toBeLessThan(0.85);
    expect(samples[0].width).toBeGreaterThan(1);
    expect(Math.max(...samples.map(({ height }) => height))).toBeGreaterThan(
        1.12,
    );
    expect(seconds).toBeGreaterThan(0.6);
    expect(seconds).toBeLessThan(1);
});

it("reads larger and longer than a tap's squash", () => {
    const tapDepth = 1 - readTapSquash(0)!.height;
    const popDepth = 1 - readUpgradePop(0)!.height;
    expect(popDepth).toBeGreaterThan(tapDepth * 1.5);
    expect(readTapSquash(0.5)).toBeNull();
    expect(readUpgradePop(0.5)).not.toBeNull();
});
