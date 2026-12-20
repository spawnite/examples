import { ClipLoopMode, type SpriteDataClipOptions } from "@spawnite/engine/2d";
import { damageStages, joltClip } from "./dummyBreaking";

/** A clip of the dummy's, its frames by their names in its sheet. */
interface DummyClip extends SpriteDataClipOptions {
    frames: readonly string[];
}

const playOnce = (
    frames: readonly string[],
    durationSeconds?: SpriteDataClipOptions["durationSeconds"],
): DummyClip => ({ loop: ClipLoopMode.Once, frames, durationSeconds });

/** The frame each stage stands at, whole first: with its hat off it is the
 *  dodge dummy's own picture. */
const stageFrames = [
    "stage-0-0",
    "reference-down-0",
    "stage-2-0",
    "stage-3-0",
    "stage-4-0",
];
const bareFrame = "stage-5-0";

/** Seconds each frame of the mend shows, as each piece hops back on. */
const mendFrameSeconds = 0.07;

/** Seconds the heap squashes and swells, a frame each, before it bursts. */
const swellFrameSeconds = [0.09, 0.09] as const;

/** Seconds from the string's last cut to the burst. */
export const swellSeconds = swellFrameSeconds[0] + swellFrameSeconds[1];

/** Seconds the bare post stands alone once the dummy has burst, so the
 *  lesson's reward starts before the hat drops back onto it. */
const bareSeconds = 1;

/** The frames of the dummy losing the piece that takes it to `stage`, then
 *  what is left of it. */
const breakFrames = (stage: number) => [
    ...[0, 1, 2].map((index) => `break-${stage}-${index}`),
    stageFrames[stage],
];

const readDummyClips = () => {
    const clips: Record<string, DummyClip> = {
        "stage-0": playOnce([stageFrames[0]]),
        //  Played over the heap, which springs up as it ends.
        [joltClip]: playOnce(["break-5-0"]),
        burst: playOnce(
            [
                "break-5-0",
                "break-5-1",
                bareFrame,
                "break-hat-0",
                "break-hat-1",
                "break-hat-2",
            ],
            [...swellFrameSeconds, bareSeconds, 0.11, 0.09, 0.14],
        ),
        broken: playOnce(["break-hat-2"]),
    };
    const broken: string[] = [stageFrames[0]];
    for (let stage = 1; stage <= damageStages; stage += 1) {
        clips[`break-${stage}`] = playOnce(breakFrames(stage));
        broken.push(...breakFrames(stage));
        clips[`mend-${stage}`] = playOnce(
            broken.slice(0, -1).reverse(),
            mendFrameSeconds,
        );
    }
    return clips;
};

/** The breaking dummy's clips: a break and a mend for each stage, the
 *  burst, and the hatted post it leaves. */
export const dummyClips = readDummyClips();

/** What the breaking dummy's view reads to pick its clip. */
export interface DummyDamage {
    stage: number;
    /** The cuts it has taken since the scene opened. */
    hits: number;
    isBroken: boolean;
}

/** The clip the dummy starts as its damage goes from `was` to `now`, or
 *  null where it keeps the one it plays. */
export function readDummyClip(
    was: DummyDamage,
    now: DummyDamage,
): string | null {
    if (now.isBroken)
        return was.isBroken ? null : now.hits > 0 ? "burst" : "broken";
    if (now.stage > was.stage) return `break-${now.stage}`;
    if (now.stage < was.stage) return `mend-${was.stage}`;
    return null;
}
