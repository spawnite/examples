import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    ArmPart,
    Carry,
    isArmRead,
    readItemPart,
    Target,
    type GaitCase,
    type PassThroughRead,
} from "./passThrough";

//  The pass-through measure's ratchet: today's deepest read of each part
//  into each target, by gait and carry, at each rate a file reads, and each
//  case a player would notice that an issue accepts. A read that grows past
//  its figure fails, one that shrinks fails until the baseline is written
//  again, so a fix tightens it in its own pull request. A read at or past
//  the noticeable line fails unless the baseline accepts it by its exact
//  key at that rate, at a depth it does not pass: a write lowers or drops
//  an acceptance and never adds or raises one, so no write can let a row
//  grow past what a person accepted.

/** Metres a read may move from its figure either way: the reads move
 *  under 0.2 cm between runs of one tree. */
const toleranceMetres = 0.005;
const baselineFile = join(import.meta.dirname, "passThrough.baseline.json");

/** What each issue the baseline cites is; each noticeable case accepted,
 *  by the frames a second it was read at, with its depth in centimetres
 *  and the issues that accept it, comma-separated; and the deepest read
 *  of each key in centimetres, by rate. */
export interface Baseline {
    issues: Record<string, string>;
    accepted: Record<string, Record<string, [number, string]>>;
    depths: Record<string, Record<string, number>>;
}

/** A read's key, such as `strafe-left revolver right forearm body`. */
export const readKey = (read: PassThroughRead) =>
    `${read.clip} ${read.carry} ${read.side} ${read.part} ${read.target}`;

/** Metres past which a player notices a part in a target, from
 *  play: the jog's gun forearm at 6.1 cm read
 *  as out of the body, the side jogs' hands at 6.7 to 9.6 cm read as
 *  buried, and the sprint's forearm at 5.9 cm in the lantern was seen.
 *  An elbow or a shoulder against the coat is contact; the shoulder's half
 *  wears the pack's strap, and is read only into the gun. The gun's and
 *  the tool's 4 cm in the body is provisional: no play has yet judged a
 *  barrel or a blade at that depth. */
export function readNoticeableDepth({ part, target }: PassThroughRead) {
    //  Any part of the arm 4 cm in the gun it holds is through it.
    if (target === Target.Gun) return 0.04;
    if (part === ArmPart.Shoulder) return Infinity;
    if (target !== Target.Body) return 0.04;
    //  A hand reads whole against his body, cloth included, and a player
    //  sees a hand 1.5 cm into the coat.
    if (part === ArmPart.Hand) return 0.015;
    if (part === ArmPart.Forearm) return 0.08;
    if (part === ArmPart.Gun || part === ArmPart.Tool) return 0.04;
    return Infinity;
}

/** The baseline as committed. */
export const readBaseline = (file = baselineFile) =>
    JSON.parse(readFileSync(file, "utf8")) as Baseline;

/** A read's depth in centimetres as the baseline records it: rounded
 *  down, so a read under the line never records a figure that meets it. */
const recorded = (read: PassThroughRead) => Math.floor(read.depth * 1000) / 10;

/** `baseline` with `reads` as its figures at `rate` frames a second, each
 *  acceptance at that rate lowered to its read, or dropped where the read
 *  has gone under the noticeable line, and its other rates kept. */
export function mergeReads(
    baseline: Baseline,
    reads: readonly PassThroughRead[],
    rate: number,
): Baseline {
    const merged = structuredClone(baseline);
    merged.depths[rate] = Object.fromEntries(
        reads
            .filter((read) => read.depth > toleranceMetres)
            .map((read) => [readKey(read), recorded(read)])
            .sort(([one], [two]) => String(one).localeCompare(String(two))),
    );
    const byKey = new Map(reads.map((read) => [readKey(read), read]));
    merged.accepted[rate] = Object.fromEntries(
        Object.entries(baseline.accepted[rate] ?? {}).flatMap(
            ([key, [centimetres, issue]]) => {
                const read = byKey.get(key);
                //  A row no read covers keeps its acceptance, and
                //  `writeBaseline` refuses the write.
                if (!read) return [[key, [centimetres, issue]]];
                if (read.depth < readNoticeableDepth(read)) return [];
                return [[key, [Math.min(centimetres, recorded(read)), issue]]];
            },
        ),
    );
    return merged;
}

/** One rate's reads and the cases they were read over. */
export interface PassThroughRun {
    reads: readonly PassThroughRead[];
    cases: readonly GaitCase[];
}

/** Writes each rate's reads of `runs` into the baseline file, as
 *  `mergeReads` merges them, only where the reads cover every row of their
 *  rate's cases and every row the file records at that rate, and the merged
 *  baseline passes every noticeable read at every rate: otherwise it writes
 *  nothing and throws with each fault, so the run that asked for the write
 *  fails. */
export function writeBaseline(
    runs: ReadonlyMap<number, PassThroughRun>,
    file = baselineFile,
) {
    const committed = readBaseline(file);
    let merged = committed;
    for (const [rate, { reads }] of runs)
        merged = mergeReads(merged, reads, rate);
    const faults = [...runs].flatMap(([rate, { reads, cases }]) => {
        //  A row the run did not read would lose or never gain its figure.
        const read = new Set(reads.map(readKey));
        const unread = new Set([
            ...findMissingReads(reads, cases),
            ...[
                ...Object.keys(committed.depths[rate] ?? {}),
                ...Object.keys(committed.accepted[rate] ?? {}),
            ].filter((key) => !read.has(key)),
        ]);
        return [
            ...[...unread].map((key) => `${key}: no read`),
            ...findUnlistedNoticeable(reads, rate, merged),
        ].map((fault) => `${rate} a second: ${fault}`);
    });
    if (faults.length > 0)
        throw new Error(
            `The pass-through baseline was not written:\n${faults.join("\n")}`,
        );
    //  Each acceptance on one line where it fits prettier's 80 columns,
    //  as prettier keeps a short array, and wrapped where it does not.
    const text = JSON.stringify(merged, null, 4).replace(
        /\[\n\s+([^[\]\n]+),\n\s+([^[\]\n]+)\n\s+\](,?)/g,
        (wrapped, depth, issue, comma, at: number, whole: string) => {
            const line = `[${depth}, ${issue}]${comma}`;
            const start = whole.lastIndexOf("\n", at) + 1;
            return at - start + line.length <= 80 ? line : wrapped;
        },
    );
    writeFileSync(file, `${text}\n`);
}

/** Each read past its figure at `rate` by more than the tolerance, and
 *  each figure the reads have dropped below. */
export function findRatchetFaults(
    reads: readonly PassThroughRead[],
    rate: number,
    baseline = readBaseline(),
) {
    const figures = baseline.depths[rate] ?? {};
    const faults: string[] = [];
    const read = new Map(reads.map((each) => [readKey(each), each]));
    for (const [key, each] of read) {
        const listed = (figures[key] ?? 0) / 100;
        if (each.depth > listed + toleranceMetres)
            faults.push(
                `${key}: ${(each.depth * 100).toFixed(1)} cm at ${each.seconds.toFixed(3)} s, where the baseline lists ${(listed * 100).toFixed(1)}`,
            );
    }
    for (const [key, centimetres] of Object.entries(figures)) {
        const depth = read.get(key)?.depth ?? 0;
        if (depth < centimetres / 100 - toleranceMetres)
            faults.push(
                `${key}: ${(depth * 100).toFixed(1)} cm, under the baseline's ${centimetres}: write the baseline again with PASS_THROUGH_BASELINE=write`,
            );
    }
    return faults;
}

/** Each read past the depth a player notices that the baseline does not
 *  accept at `rate`: one with no acceptance of its exact key, or one past
 *  its accepted depth by more than the tolerance. */
export function findUnlistedNoticeable(
    reads: readonly PassThroughRead[],
    rate: number,
    baseline = readBaseline(),
) {
    const accepted = baseline.accepted[rate] ?? {};
    return reads
        .filter((read) => read.depth >= readNoticeableDepth(read))
        .flatMap((read) => {
            const [centimetres, issue] = accepted[readKey(read)] ?? [];
            const at = `${readKey(read)}: ${(read.depth * 100).toFixed(1)} cm on ${read.framesIn} of ${read.frames} frames`;
            if (centimetres === undefined)
                return [`${at}, accepted by no issue`];
            if (read.depth > centimetres / 100 + toleranceMetres)
                return [`${at}, past the ${centimetres} cm ${issue} accepts`];
            return [];
        });
}

/** The reads as a table a run prints: each gait and carry's deepest part
 *  in each target, in centimetres, and the frames past 1 cm. */
export function formatReads(reads: readonly PassThroughRead[]) {
    const rows = new Map<string, Map<Target, PassThroughRead>>();
    for (const read of reads) {
        if (read.part === ArmPart.Shoulder && read.target !== Target.Gun)
            continue;
        const row = rows.get(`${read.clip} ${read.carry}`) ?? new Map();
        const best = row.get(read.target);
        if (!best || read.depth > best.depth) row.set(read.target, read);
        rows.set(`${read.clip} ${read.carry}`, row);
    }
    const targets = Object.values(Target);
    const cell = (read?: PassThroughRead) =>
        read && read.depth >= 0.005
            ? `${(read.depth * 100).toFixed(1)} ${read.side} ${read.part} ${read.framesIn}/${read.frames}`
            : "-";
    return [
        ["gait and carry", ...targets].join(" | "),
        ...[...rows].map(([label, row]) =>
            [label, ...targets.map((target) => cell(row.get(target)))].join(
                " | ",
            ),
        ),
    ].join("\n");
}

/** Each row a read of `cases` under `carries` should hold and does not:
 *  every side's every part against every target, the gun's under a gun,
 *  and the hatchet's and the right arm's under it, 0 where it stays clear. The shoulder is read against the pack,
 *  the loads and the lantern alone: against the body it is the joint. */
export function findMissingReads(
    reads: readonly PassThroughRead[],
    cases: readonly GaitCase[],
    carries: readonly Carry[] = Object.values(Carry),
) {
    const keys = new Set(reads.map(readKey));
    const parts = Object.values(ArmPart).filter(
        (part) => part !== ArmPart.Gun && part !== ArmPart.Tool,
    );
    return cases.flatMap(({ clip }) =>
        carries.flatMap((carry) =>
            Object.values(Target)
                //  An arm reads into the gun it holds, and only a gun.
                .filter(
                    (target) =>
                        target !== Target.Gun ||
                        carry === Carry.Revolver ||
                        carry === Carry.Rifle,
                )
                .flatMap((target) =>
                    [
                        ...(["left", "right"] as const)
                            .filter((side) => isArmRead(carry, side))
                            .flatMap((side) =>
                                parts.map((part) => `${side} ${part}`),
                            ),
                        ...(carry === Carry.Empty || target === Target.Gun
                            ? []
                            : [`right ${readItemPart(carry)}`]),
                    ]
                        .filter(
                            (part) =>
                                target !== Target.Body ||
                                !part.endsWith(ArmPart.Shoulder),
                        )
                        .map((part) => `${clip} ${carry} ${part} ${target}`)
                        .filter((key) => !keys.has(key)),
                ),
        ),
    );
}
