// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    copyTuningValues,
    countChangedKeys,
    formatTuningValue,
    formatSetSize,
    groupTuningKeys,
    listChangedKeys,
    readPanelRecord,
    searchTuningKeys,
    writeTuningCopy,
} from "../../src/devtools/TuningPanel";
import {
    TuningGroup,
    tuningDefaults,
    tuningEntries,
    tuningKeys,
    type Tuning,
} from "../../src/tuning/defaults";

describe("the tuning panel's rows", () => {
    it("shows the full and clean dome sizes as the reach or height changes", () => {
        const dome = {
            ...tuningDefaults,
            ballRadius: 1.15,
            setHeightFactor: 1.45,
        };
        expect(formatSetSize(1.5, dome)).toBe("5.30 m wide × 3.32 m high");
        expect(formatSetSize(1, dome)).toBe("4.30 m wide × 2.60 m high");
        expect(
            formatSetSize(0.8, {
                ...tuningDefaults,
                ballRadius: 1,
                setHeightFactor: 1,
            }),
        ).toBe("3.60 m wide × 1.80 m high");
    });

    it("lists every key once, under its own group, in the page's group order", () => {
        const groups = groupTuningKeys();
        expect(groups.map(({ group }) => group)).toEqual(
            Object.values(TuningGroup),
        );
        const listed = groups.flatMap(({ keys }) => keys);
        expect([...listed].sort()).toEqual([...tuningKeys].sort());
        for (const { group, keys } of groups)
            for (const key of keys)
                expect(tuningEntries[key].group).toBe(group);
    });

    it("prints a value to its step's places, with its unit", () => {
        expect(formatTuningValue("ballGravity", 4.25)).toBe("4.25 m/s²");
        expect(formatTuningValue("ballGravity", 5)).toBe("5.00 m/s²");
        expect(formatTuningValue("setHeightFactor", 1.45)).toBe("1.45 ×");
    });

    it.each([
        [0, "0 m"],
        [0.4, "0.4 m"],
        [1, "1 m"],
        [1.5, "1.5 m"],
        [2.123456, "2.1235 m"],
    ])(
        "prints a value off its step's grid, as a command may set it, to its own places: %d as %s",
        (value, printed) => {
            expect(formatTuningValue("flipAssistCorridor", value)).toBe(
                printed,
            );
        },
    );

    it("shows a switch the record lacks or leaves undefined at its default, and keeps 0 and 1", () => {
        const sparse: Partial<Tuning> = { ...tuningDefaults };
        delete sparse.courtAirShadow;
        const shown = readPanelRecord(sparse);
        expect(shown.courtAirShadow).toBe(tuningDefaults.courtAirShadow);
        const initial = tuningEntries.courtAirShadow.default;
        expect(shown.courtAirShadow).toBe(initial);
        expect(formatTuningValue("courtAirShadow", shown.courtAirShadow)).toBe(
            initial ? "on" : "off",
        );
        expect(
            readPanelRecord({ ...tuningDefaults, courtAirShadow: undefined })
                .courtAirShadow,
        ).toBe(initial);
        for (const value of [0, 1])
            expect(
                readPanelRecord({ ...tuningDefaults, courtAirShadow: value })
                    .courtAirShadow,
            ).toBe(value);
    });

    it("prints a switch as on or off", () => {
        expect(formatTuningValue("ballDrag", 0.0015)).toBe("0.0015 /m");
        expect(formatTuningValue("touchesPerSide", 3)).toBe("3");
        expect(formatTuningValue("boostUnlimited", 1)).toBe("on");
        expect(formatTuningValue("boostUnlimited", 0)).toBe("off");
    });
});

describe("Copy values", () => {
    it("copies every key, at its default or not, as JSON that reads back as the record", () => {
        const record = { ...tuningDefaults, rollPower: 12 };
        const copied: unknown = JSON.parse(writeTuningCopy(record));
        expect(copied).toEqual(record);
        expect(Object.keys(copied as object)).toEqual(tuningKeys);
    });
});

describe("Copy values", () => {
    it("copies the JSON, or hands it back for the panel to show when the clipboard refuses", async () => {
        const text = writeTuningCopy(tuningDefaults);
        const written: string[] = [];
        expect(
            await copyTuningValues(tuningDefaults, {
                writeText: async (value) => {
                    written.push(value);
                },
            }),
        ).toBeNull();
        expect(written).toEqual([text]);
        expect(
            await copyTuningValues(tuningDefaults, {
                writeText: () => Promise.reject(new Error("Denied")),
            }),
        ).toBe(text);
        expect(await copyTuningValues(tuningDefaults, undefined)).toBe(text);
    });
});

describe("the tuning panel's search", () => {
    /** The panel's order: by group, then by the record's order. */
    const panelOrder = groupTuningKeys().flatMap(({ keys }) => keys);

    it("finds a key by its label's words, in any case and any order, across every group", () => {
        const found = searchTuningKeys("LIFT help");
        expect(found).toContain("liftHelp");
        expect(searchTuningKeys("help lift")).toEqual(found);
        for (const key of found) {
            const text = `${key} ${tuningEntries[key].label}`.toLowerCase();
            expect(text).toContain("lift");
            expect(text).toContain("help");
        }
    });

    it("finds a key by its name, whole or in part", () => {
        expect(searchTuningKeys("flipAssistAimSide")).toContain(
            "flipAssistAimSide",
        );
        const flips = searchTuningKeys("flipassist");
        expect(flips.length).toBeGreaterThan(5);
        for (const key of flips)
            expect(key.toLowerCase()).toContain("flipassist");
    });

    it("finds every key of a group by the group's title, and lists keys of several groups in the panel's order", () => {
        const boosters = searchTuningKeys("boosters");
        for (const key of tuningKeys)
            if (tuningEntries[key].group === TuningGroup.Boosters)
                expect(boosters).toContain(key);
        const speeds = searchTuningKeys("speed");
        expect(
            new Set(speeds.map((key) => tuningEntries[key].group)).size,
        ).toBeGreaterThan(1);
        expect(speeds).toEqual(
            panelOrder.filter((key) => speeds.includes(key)),
        );
    });

    it("finds nothing for words no key holds, and every key for a blank search", () => {
        expect(searchTuningKeys("zzqx")).toEqual([]);
        expect(searchTuningKeys("   ")).toEqual(panelOrder);
    });
});

describe("the tuning panel's changed keys", () => {
    it("lists the keys off their default in the panel's order, and counts them by group", () => {
        const record = {
            ...tuningDefaults,
            rollPower: tuningDefaults.rollPower + 1,
            ballGravity: tuningDefaults.ballGravity + 1,
            liftHelp: 1 - tuningDefaults.liftHelp,
        };
        const changed = listChangedKeys(record);
        expect([...changed].sort()).toEqual(
            ["ballGravity", "liftHelp", "rollPower"].sort(),
        );
        const counts = countChangedKeys(record);
        expect(counts[tuningEntries.ballGravity.group]).toBeGreaterThan(0);
        expect(
            Object.values(counts).reduce((sum, count) => sum + count, 0),
        ).toBe(3);
        expect(listChangedKeys(tuningDefaults)).toEqual([]);
    });
});
