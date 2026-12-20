import { ladder, readLadderLevel } from "./ladder";
import type { GuardianBand } from "../landmarks/guardianRule";

//  A group needs a spark, materials, and a held night to rise to level 4,
//  7, 10, or 12. A spark belongs to the group and carries its source band.
//  An `any` spark, which only the playtest and the bench grant, serves
//  bands 1 to 3: level 12 is the heart's alone. A
//  group can hold several sparks and spends one on each rise that requires
//  it.

/** A spark, by the band it came from, or `any`, which only the
 *  playtest and the bench grant. */
export enum Spark {
    BandOne = "band-1",
    BandTwo = "band-2",
    BandThree = "band-3",
    BandFour = "band-4",
    Any = "any",
}

/** The spark a guardian of each band pays, the one map both ways. */
const bandSparks = {
    1: Spark.BandOne,
    2: Spark.BandTwo,
    3: Spark.BandThree,
    4: Spark.BandFour,
} as const satisfies { [Band in GuardianBand]: `${Spark}` & `band-${Band}` };

/** Each banded spark's band, read back from `bandSparks`. The cast holds
 *  because the map above pairs each band with its own spark. */
const sparkBands = Object.fromEntries(
    Object.entries(bandSparks).map(([band, spark]) => [spark, Number(band)]),
) as Record<Exclude<Spark, Spark.Any>, GuardianBand>;

/** The spark a guardian of `band` pays. */
export function readBandSpark(band: GuardianBand): Spark {
    return bandSparks[band];
}

/** The banded spark a rise to `level` asks for, null where it asks none. */
export function readRiseSpark(level: number): Spark | null {
    const band = readSparkBand(level);
    return band === 0 ? null : readBandSpark(band);
}

/** Whether `value`, such as a saved record's, is a spark. */
export function isSpark(value: unknown): value is Spark {
    return Object.values(Spark).includes(value as Spark);
}

/** The spark band a rise needs. Levels 4, 7, and 10 take bands 1 to 3.
 *  Level 12 takes the Heart's band 4. A spark of the same band or deeper serves. */
export function readSparkBand(level: number): 0 | GuardianBand {
    if (!Number.isInteger(level) || level < 2 || level > ladder.length)
        return 0;
    return readLadderLevel(level).sparkBand;
}

/** The deepest band an `any` spark serves: the heart's band 4
 *  takes the heart's own. */
const anyServesTo = 3;

/** The spark of `sparks` a rise to `level` spends: the shallowest banded
 *  one that serves, then an `any` one up to band 3. Null where the level
 *  needs none or none held serves. */
export function findSparkFor(
    sparks: readonly Spark[],
    level: number,
): Spark | null {
    const band = readSparkBand(level);
    if (band === 0) return null;
    let found: Spark | null = null;
    let foundBand = Infinity;
    for (const spark of sparks) {
        if (spark === Spark.Any) continue;
        const sparkBand = sparkBands[spark];
        if (sparkBand < band || sparkBand >= foundBand) continue;
        found = spark;
        foundBand = sparkBand;
    }
    if (found !== null) return found;
    return band <= anyServesTo && sparks.includes(Spark.Any) ? Spark.Any : null;
}

/** `sparks` less the one a rise to `level` spends, the rest in their
 *  order; as they were where it spends none. */
export function spendSpark(sparks: readonly Spark[], level: number): Spark[] {
    const spent = findSparkFor(sparks, level);
    const kept = [...sparks];
    if (spent !== null) kept.splice(kept.indexOf(spent), 1);
    return kept;
}

/** How many sparks a group at `level` has spent to lay its home's rings. */
export function readSparksSpent(level: number): number {
    let spent = 0;
    for (const row of ladder)
        if (row.level >= 2 && row.level <= level && row.sparkBand > 0) spent++;
    return spent;
}
