import type {
    HidingBandAcceptance,
    HidingSweepResult,
} from "@spawnite/testing/e2e";

export const expectedHidingLevels = ["0", "1", "2", "3"] as const;
export const expectedHidingRenderScales = [1, 0.5] as const;
export const minimumHeadBandPixels = 50;

/** Levels whose decoration grass stands sparse behind a character, and
 *  levels where it stands dense. */
export const sparseLevels = ["0", "1"];
export const denseLevels = ["2", "3"];

/** A quarter fault accepted on the player's character, whose key the sweep
 *  gives. */
export type PlayerBandAcceptance = Omit<HidingBandAcceptance, "key">;

/** Each sparse level against each dense one, split by Minimum and Low,
 *  and Medium against High, whose grass stands denser still. */
export const minimumDense: [string, string][] = denseLevels.map((dense) => [
    "0",
    dense,
]);
export const lowDense: [string, string][] = denseLevels.map((dense) => [
    "1",
    dense,
]);
export const sparseDense: [string, string][] = [...minimumDense, ...lowDense];
export const denserPairs: [string, string][] = [...sparseDense, ["2", "3"]];

/** The grass's quarter faults while the dark-ground look needs a fix, keyed on the
 *  quarter's own sides: what stands behind it rose by more than it moved,
 *  it moved 2.5 levels or less by default, and it read darker at the level
 *  that draws the denser grass. Holding the foliage group at Minimum's
 *  cleared every one. Each bound is its largest reading over three or four
 *  sessions and about a step and a half, and a pair within a step of its
 *  tolerance on one read is listed too. Entries with no card or date of
 *  their own were read on an RTX 4070 SUPER on 2026-11-04. */
export const edgeGrass = (
    scenario: string,
    band: number,
    pairs: [string, string][],
    bound: number,
    renderScales = [1, 0.5],
): PlayerBandAcceptance => ({
    scenario,
    band,
    renderScales,
    pairs,
    bound,
    moved: "ground-rose",
    held: 2.5,
    darker: true,
    issue: "#9190",
});

export const lastLightBandAccepted: PlayerBandAcceptance[] = [
    //  The night edge's head and shoulders read lighter than the ground at
    //  every level, by more at Minimum and Low, where the sparse grass leaves
    //  the ground behind the head dark. The home post lamp's cue
    //  PointLight lights the head alike at every level. No level draws live
    //  cascades, so the blades cast no shade and the gap is the grass's
    //  alone. At render scale 1, Minimum against High reads 25.0 to 25.1
    //  over three sessions on an RTX 2070 and 26.5 on the Mac mini, and the
    //  other pairs up to 21.9 on the RTX 2070 (2026-11-27). Read again when
    //  the dense levels' point lights settle, or when Medium or
    //  High draws live cascades again.
    edgeGrass("night-edge", 0, [["0", "3"]], 28, [1]),
    edgeGrass("night-edge", 0, [["0", "2"], ...lowDense], 25.5, [1]),
    edgeGrass("night-edge", 0, lowDense, 25.5, [0.5]),
    //  ponytail: Minimum's 480x270 image at half scale blends dark ground
    //  into the head's silhouette pixels, moving `shown` up to 2.308 on an
    //  RTX 2070 (2026-11-21), so `held` sits at 3.0 on Minimum's pairs until
    //  the dark ground behind it is lifted and the interior band is measured
    //  or coverage-weighted silhouette light.
    { ...edgeGrass("night-edge", 0, minimumDense, 25.5, [0.5]), held: 3.0 },
    edgeGrass("night-edge", 2, [["0", "3"]], 9, [1]),
    //  The twilight's head and shoulders, up to 24.2, and 27.9 at Low
    //  against High over two sessions on an RTX 3070 (2026-11-06), its
    //  third quarter up to 10.3, and its second within a step at Low
    //  against High.
    edgeGrass("twilight-edge", 0, denserPairs, 29.5, [1]),
    edgeGrass("twilight-edge", 0, [...lowDense, ["2", "3"]], 29.5, [0.5]),
    //  ponytail: Minimum's 480x270 image at half scale blends dark ground
    //  into the head's silhouette pixels, moving `shown` up to 2.401 on an
    //  RTX 2070 (2026-11-21), so `held` sits at 3.0 on Minimum's pairs until
    //  the dark ground behind it is lifted and the interior band is measured
    //  or coverage-weighted silhouette light.
    { ...edgeGrass("twilight-edge", 0, minimumDense, 29.5, [0.5]), held: 3.0 },
    edgeGrass("twilight-edge", 1, [["1", "3"]], 9),
    edgeGrass("twilight-edge", 2, sparseDense, 12),
];

/** The dump key of the player's character, the one character in view at
 *  each edge and at the day stand: read from the sweep, since it follows
 *  what the scene spawns before the character. */
export function readPlayerKey({
    readings,
}: HidingSweepResult): string | undefined {
    const inView = new Set(
        readings.flatMap(({ targets }) =>
            targets.filter(({ inView }) => inView > 0).map(({ key }) => key),
        ),
    );
    return inView.size === 1 ? [...inView][0] : undefined;
}

/** Whether `entryKey` names `playerKey`, whole or after its last `/`. */
function isPlayerKey(entryKey: string, playerKey: string): boolean {
    return entryKey === playerKey || entryKey.split("/").at(-1) === playerKey;
}

/** Reports every expected quality level and render scale missing from
 *  `sweep`, so no scenario can pass with an incomplete matrix. */
export function findMissingReadings(
    sweep: HidingSweepResult,
    levels: readonly string[] = expectedHidingLevels,
    renderScales: readonly number[] = expectedHidingRenderScales,
): string[] {
    const problems: string[] = [];
    for (const renderScale of renderScales) {
        for (const level of levels) {
            const reading = sweep.readings.find(
                (each) =>
                    each.level === level && each.renderScale === renderScale,
            );
            if (!reading)
                problems.push(
                    `${sweep.scenario}: missing reading at level ${level}, render scale ${renderScale}.`,
                );
        }
    }
    return problems;
}

/** Reports every expected level and render scale where the player's band 0
 *  signed contrast was missing, non-finite, undersized, or left uncompared
 *  by the CLI. */
export function findUncheckedHeadBands(
    sweep: HidingSweepResult,
    levels: readonly string[] = expectedHidingLevels,
    renderScales: readonly number[] = expectedHidingRenderScales,
): string[] {
    const playerKey = readPlayerKey(sweep);
    if (playerKey === undefined)
        return [`${sweep.scenario}: no single player character found in view.`];

    const problems = findMissingReadings(sweep, levels, renderScales);
    for (const renderScale of renderScales) {
        for (const level of levels) {
            const reading = sweep.readings.find(
                (each) =>
                    each.level === level && each.renderScale === renderScale,
            );
            if (!reading) continue;
            const target = reading.targets.find((each) =>
                isPlayerKey(each.key, playerKey),
            );
            if (!target?.contrast) {
                problems.push(
                    `${sweep.scenario}: missing contrast for ${playerKey} at level ${level}, render scale ${renderScale}.`,
                );
                continue;
            }
            const headBand = target.contrast.bands?.[0];
            if (
                !headBand ||
                !Number.isFinite(headBand.signed) ||
                !Number.isFinite(headBand.covered) ||
                headBand.covered < minimumHeadBandPixels
            )
                problems.push(
                    `${sweep.scenario}: band 0 for ${playerKey} at level ${level}, render scale ${renderScale} read signed ${String(headBand?.signed)} over ${String(headBand?.covered)} pixels (floor ${minimumHeadBandPixels}).`,
                );
        }
    }

    for (const skipped of sweep.uncomparedBands ?? []) {
        if (
            isPlayerKey(skipped.key, playerKey) &&
            skipped.measure === "band-signed-contrast" &&
            skipped.bands.includes(0) &&
            renderScales.includes(skipped.renderScale)
        )
            problems.push(
                `${sweep.scenario}: band 0 signed contrast for ${playerKey} at render scale ${skipped.renderScale} was left uncompared.`,
            );
    }

    return problems;
}
