import { expect, it } from "vitest";
import { damageStages } from "../../src/farm/dummyBreaking";
import {
    dummyClips,
    readDummyClip,
    type DummyDamage,
} from "../../src/farm/dummyClips";
import { postRestSeconds } from "../../src/farm/postTraining";

const damage = (changes: Partial<DummyDamage> = {}): DummyDamage => ({
    stage: 0,
    hits: 0,
    isBroken: false,
    ...changes,
});

it.each([
    ["its hat off at the first cut", {}, { stage: 1, hits: 1 }, "break-1"],
    [
        "the next piece off at the next cut",
        { stage: 3, hits: 3 },
        { stage: 4, hits: 4 },
        "break-4",
    ],
    [
        "its pieces back on, from the stage it was cut to",
        { stage: 3, hits: 3 },
        { stage: 0, hits: 3 },
        "mend-3",
    ],
    [
        "its burst at the string's last cut",
        { stage: 2, hits: 2 },
        { stage: 3, hits: 3, isBroken: true },
        "burst",
    ],
    [
        "the bare post at once where a save loads past the lesson",
        {},
        { isBroken: true },
        "broken",
    ],
])("shows %s", (_name, was, now, clip) => {
    expect(readDummyClip(damage(was), damage(now))).toBe(clip);
});

it.each([
    ["nothing changed", { stage: 2, hits: 2 }, { stage: 2, hits: 2 }],
    [
        "a cut finds no piece left to lose, and the jolt plays over it",
        { stage: 4, hits: 4 },
        { stage: 4, hits: 5 },
    ],
    [
        "a cut meets the bare post",
        { isBroken: true, hits: 3 },
        { isBroken: true, hits: 4 },
    ],
])("keeps its clip where %s", (_name, was, now) => {
    expect(readDummyClip(damage(was), damage(now))).toBeNull();
});

const stages = Array.from({ length: damageStages }, (_, index) => index + 1);

it.each(stages)("mends stage %i by its breaks played backwards", (stage) => {
    const broken = stages
        .slice(0, stage)
        .flatMap((each) => dummyClips[`break-${each}`].frames);
    expect(dummyClips[`mend-${stage}`].frames).toEqual([
        ...broken.slice(0, -1).reverse(),
        ...dummyClips["stage-0"].frames,
    ]);
});

it("drops the hat on the bare post after the reward has started, before the goal moves on", () => {
    const { frames, durationSeconds } = dummyClips.burst;
    const hat = frames.indexOf("break-hat-0");
    const seconds = (durationSeconds as readonly number[]).reduce(
        (sums: number[], each) => [...sums, (sums.at(-1) ?? 0) + each],
        [],
    );
    expect(seconds[hat - 1]).toBeGreaterThan(postRestSeconds / 2);
    expect(seconds[hat]).toBeLessThan(postRestSeconds);
    expect(frames.at(-1)).toBe(dummyClips.broken.frames[0]);
});
