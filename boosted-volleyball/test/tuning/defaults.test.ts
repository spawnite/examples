// @vitest-environment node
import { describe, expect, it } from "vitest";
import { carFootprintRadius, carSize } from "../../src/car/car";
import {
    findTuningRecordProblems,
    findTuningValueProblem,
    readPresetTuning,
    TuningPreset,
    tuningDefaults,
    tuningEntries,
    tuningKeys,
} from "../../src/tuning/defaults";

describe("the tuning record", () => {
    it("holds every default inside its own range, a switch at 0 or 1", () => {
        const problems = tuningKeys.flatMap((key) => {
            const problem = findTuningValueProblem(key, tuningDefaults[key]);
            return problem ? [problem] : [];
        });
        expect(problems).toEqual([]);
        for (const key of tuningKeys)
            expect(tuningEntries[key].min, key).toBeLessThan(
                tuningEntries[key].max,
            );
    });

    it("holds every default on its slider's steps, so the panel can return to it", () => {
        //  A range input snaps to its minimum plus whole steps.
        const offGrid = tuningKeys.filter((key) => {
            const { min, step } = tuningEntries[key];
            const steps = (tuningDefaults[key] - min) / step;
            return Math.abs(steps - Math.round(steps)) > 1e-6;
        });
        expect(offGrid).toEqual([]);
    });

    it("restores each slider's configured default with the Default preset", () => {
        const reset = readPresetTuning(TuningPreset.Default);
        for (const key of tuningKeys)
            expect(reset[key], key).toBe(tuningEntries[key].default);
    });

    it.each(Object.values(TuningPreset))(
        "writes a whole record inside every range for the %s preset",
        (preset) => {
            const record = readPresetTuning(preset);
            expect(Object.keys(record).sort()).toEqual([...tuningKeys].sort());
            for (const key of tuningKeys)
                expect(findTuningValueProblem(key, record[key])).toBeNull();
        },
    );

    it("refuses a fraction for a count", () => {
        expect(findTuningValueProblem("touchesPerSide", 2.5)).toBe(
            "touchesPerSide takes a whole number, and was given 2.5.",
        );
        expect(findTuningValueProblem("touchesPerSide", 3)).toBeNull();
    });

    it("finds the record's ordered pairs out of order, and none in the defaults or a preset", () => {
        expect(findTuningRecordProblems(tuningDefaults)).toEqual([]);
        for (const preset of Object.values(TuningPreset))
            expect(findTuningRecordProblems(readPresetTuning(preset))).toEqual(
                [],
            );
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                rollStrikeFromSeconds: 0.3,
                rollStrikeToSeconds: 0.1,
            }),
        ).toContain(
            "rollStrikeFromSeconds, 0.3, must be under rollStrikeToSeconds, 0.1.",
        );
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                centralityFrom: tuningDefaults.centralityFull,
            }),
        ).toContain(
            `centralityFrom, ${tuningDefaults.centralityFull}, must be under centralityFull, ${tuningDefaults.centralityFull}.`,
        );
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                pointsToWin: 7,
                pointsCap: 5,
            }),
        ).toContain("pointsToWin, 7, must be at most pointsCap, 5.");
        //  The loose set, a press from farther, never rises over the clean.
        expect(
            findTuningRecordProblems({
                ...tuningDefaults,
                setRise: 8.5,
                setLooseRise: 9,
            }),
        ).toContain("setLooseRise, 9, must be at most setRise, 8.5.");
        //  The slam reads the strike window only while the flip's torque
        //  runs, so the window closes a tick and a substep inside it.
        const strike = {
            ...tuningDefaults,
            rollStrikeFromSeconds: 0,
            rollPeakSeconds: 0.15,
            rollStrikeToSeconds: 0.4,
            rollDampFromSeconds: 0.15,
            rollDampToSeconds: 0.21,
        };
        expect(
            findTuningRecordProblems({ ...strike, rollTorqueSeconds: 0.42 }),
        ).toContain(
            "Strike window to must end 0.025 s before Roll torque time.",
        );
        expect(
            findTuningRecordProblems({ ...strike, rollTorqueSeconds: 0.43 }),
        ).toEqual([]);
    });

    it("keeps the car's footprint round its box", () => {
        expect(carFootprintRadius).toBeCloseTo(
            Math.hypot(carSize[0], carSize[2]) / 2,
        );
    });

    it("refuses a value outside its key's range, and a switch that is neither 0 nor 1", () => {
        expect(findTuningValueProblem("ballGravity", 100)).toBe(
            "ballGravity takes 1 to 15 m/s², and was given 100.",
        );
        expect(findTuningValueProblem("boostUnlimited", 0.5)).toBe(
            "boostUnlimited is a switch: give 0 for off or 1 for on.",
        );
        expect(findTuningValueProblem("ballGravity", Number.NaN)).toBe(
            "ballGravity takes a finite number.",
        );
    });
});
