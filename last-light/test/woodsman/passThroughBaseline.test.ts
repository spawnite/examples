// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";
import {
    ArmPart,
    Carry,
    Target,
    type PassThroughRead,
    type Side,
} from "./passThrough";
import {
    findRatchetFaults,
    findUnlistedNoticeable,
    mergeReads,
    readBaseline,
    writeBaseline,
    type Baseline,
} from "./passThroughBaseline";

/** The committed baseline, whose prettier options a written one takes. */
const baselineFile = join(import.meta.dirname, "passThrough.baseline.json");

/** A read of `key`, such as `jog empty left hand body`, at `centimetres`. */
function read(key: string, centimetres: number): PassThroughRead {
    const [clip, carry, side, part, target] = key.split(" ");
    return {
        clip,
        carry: carry as Carry,
        side: side as Side,
        part: part as ArmPart,
        target: target as Target,
        depth: centimetres / 100,
        seconds: 0,
        point: [0, 0, 0],
        framesIn: 1,
        frames: 1,
    };
}

const hand = "strafe-left revolver left hand body";
//  A reason named by a pattern over keys, as the baseline once named them,
//  which a write must not turn into an acceptance.
const baseline = (accepted: Baseline["accepted"][string]): Baseline => ({
    issues: {
        "coat-hands": "the side jogs' hands in the coat",
        "^strafe-left \\w+ left hand body": "coat-hands",
    },
    accepted: { 30: accepted },
    depths: { 30: { [hand]: 3.7 } },
});

describe("the pass-through baseline's write", () => {
    it("never accepts a row a write takes over the noticeable line", () => {
        //  A hand grown from 3.7 to 5.1 cm, over the hand's 1.5 cm, under
        //  an issue that names its gait's hands.
        const reads = [read(hand, 5.1)];
        const written = mergeReads(baseline({}), reads, 30);
        expect(findRatchetFaults(reads, 30, written)).toEqual([]);
        expect(findUnlistedNoticeable(reads, 30, written)).toHaveLength(1);
    });

    it("never raises a row's accepted depth", () => {
        const reads = [read(hand, 6.0)];
        const written = mergeReads(
            baseline({ [hand]: [5.4, "coat-hands"] }),
            reads,
            30,
        );
        expect(written.accepted[30]?.[hand]).toEqual([5.4, "coat-hands"]);
        expect(findUnlistedNoticeable(reads, 30, written)).toHaveLength(1);
    });

    it("lowers an accepted depth with the row, and drops it under the line", () => {
        const accepted = baseline({ [hand]: [6.0, "coat-hands"] });
        expect(
            mergeReads(accepted, [read(hand, 5.43)], 30).accepted[30]?.[hand],
        ).toEqual([5.4, "coat-hands"]);
        expect(
            mergeReads(accepted, [read(hand, 1.0)], 30).accepted[30]?.[hand],
        ).toBeUndefined();
    });

    it("notices an unlisted hand from 1.5 cm into his body, and from 4 cm into the pack", () => {
        const unlisted = (key: string, centimetres: number) =>
            findUnlistedNoticeable([read(key, centimetres)], 30, baseline({}));
        expect(unlisted("walk empty right hand body", 1.4)).toEqual([]);
        expect(unlisted("walk empty right hand body", 1.5)).toHaveLength(1);
        expect(unlisted("walk empty right hand pack", 3.9)).toEqual([]);
        expect(unlisted("walk empty right hand pack", 4.0)).toHaveLength(1);
        expect(unlisted("idle rifle right shoulder body", 9)).toEqual([]);
        expect(unlisted("idle rifle right shoulder gun", 3.9)).toEqual([]);
        expect(unlisted("idle rifle right shoulder gun", 4.0)).toHaveLength(1);
    });

    it("passes an accepted row within the reads' tolerance of its depth", () => {
        const accepted = baseline({ [hand]: [5.4, "coat-hands"] });
        expect(findUnlistedNoticeable([read(hand, 5.8)], 30, accepted)).toEqual(
            [],
        );
        expect(
            findUnlistedNoticeable([read(hand, 6.0)], 30, accepted),
        ).toHaveLength(1);
    });

    it("cites only issues the baseline names for each acceptance", () => {
        const { issues, accepted } = readBaseline();
        const cited = Object.values(accepted).flatMap((rows) =>
            Object.values(rows).flatMap(([, cites]) => cites.split(", ")),
        );
        expect(cited.filter((issue) => !Object.hasOwn(issues, issue))).toEqual(
            [],
        );
    });

    it("keeps an acceptance whose row no read covers", () => {
        const accepted = baseline({ [hand]: [5.4, "coat-hands"] });
        expect(mergeReads(accepted, [], 30).accepted[30]?.[hand]).toEqual([
            5.4,
            "coat-hands",
        ]);
    });

    it("writes the baseline as prettier formats it, a long acceptance wrapped", async () => {
        const folder = mkdtempSync(join(tmpdir(), "pass-through-"));
        try {
            const file = join(folder, "baseline.json");
            const long = "crouch-walk-forward-right rifle left forearm body";
            writeFileSync(
                file,
                `${JSON.stringify(baseline({ [long]: [9, "coat-hands"], [hand]: [5.4, "coat-hands"] }))}\n`,
            );
            writeBaseline(
                new Map([
                    [
                        30,
                        {
                            reads: [read(hand, 5.0), read(long, 8.6)],
                            cases: [],
                        },
                    ],
                ]),
                file,
            );
            const text = readFileSync(file, "utf8");
            const options = await resolveConfig(baselineFile, {
                editorconfig: true,
            });
            expect(text).toBe(
                await format(text, { ...options, filepath: file }),
            );
        } finally {
            rmSync(folder, { recursive: true });
        }
    });

    it("writes nothing when one rate's reads would fail, at any rate", () => {
        const folder = mkdtempSync(join(tmpdir(), "pass-through-"));
        try {
            const file = join(folder, "baseline.json");
            const text = `${JSON.stringify(baseline({}))}\n`;
            writeFileSync(file, text);
            expect(() =>
                writeBaseline(
                    new Map([
                        [5, { reads: [read(hand, 1.0)], cases: [] }],
                        [30, { reads: [read(hand, 5.1)], cases: [] }],
                    ]),
                    file,
                ),
            ).toThrow(`30 a second: ${hand}: 5.1 cm`);
            expect(readFileSync(file, "utf8")).toBe(text);
        } finally {
            rmSync(folder, { recursive: true });
        }
    });

    it("writes nothing when a recorded row has no read", () => {
        const folder = mkdtempSync(join(tmpdir(), "pass-through-"));
        try {
            const file = join(folder, "baseline.json");
            const text = `${JSON.stringify(baseline({}))}\n`;
            writeFileSync(file, text);
            expect(() =>
                writeBaseline(
                    new Map([
                        [
                            30,
                            {
                                reads: [read("jog empty left hand body", 1.0)],
                                cases: [],
                            },
                        ],
                    ]),
                    file,
                ),
            ).toThrow(`30 a second: ${hand}: no read`);
            expect(readFileSync(file, "utf8")).toBe(text);
        } finally {
            rmSync(folder, { recursive: true });
        }
    });

    it("writes nothing when a read case's row has no read", () => {
        const folder = mkdtempSync(join(tmpdir(), "pass-through-"));
        try {
            const file = join(folder, "baseline.json");
            const text = `${JSON.stringify(baseline({}))}\n`;
            writeFileSync(file, text);
            //  The hand read, the same case's other rows not.
            expect(() =>
                writeBaseline(
                    new Map([
                        [
                            30,
                            {
                                reads: [read(hand, 3.7)],
                                cases: [
                                    { clip: "strafe-left", state: "lowered" },
                                ],
                            },
                        ],
                    ]),
                    file,
                ),
            ).toThrow(
                "30 a second: strafe-left empty left forearm body: no read",
            );
            expect(readFileSync(file, "utf8")).toBe(text);
        } finally {
            rmSync(folder, { recursive: true });
        }
    });

    it("writes nothing for an acceptance with no figure and no read", () => {
        const folder = mkdtempSync(join(tmpdir(), "pass-through-"));
        try {
            const file = join(folder, "baseline.json");
            const orphan = "run empty left hand lantern";
            const text = `${JSON.stringify(baseline({ [orphan]: [4.1, "coat-hands"] }))}\n`;
            writeFileSync(file, text);
            expect(() =>
                writeBaseline(
                    new Map([[30, { reads: [read(hand, 3.7)], cases: [] }]]),
                    file,
                ),
            ).toThrow(`30 a second: ${orphan}: no read`);
            expect(readFileSync(file, "utf8")).toBe(text);
        } finally {
            rmSync(folder, { recursive: true });
        }
    });
});
