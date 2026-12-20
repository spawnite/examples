import type { GroupRecord } from "../group/group";

//  The bell's three difficulties. Standard is the test that raises the
//  lantern; hard and extreme are replays of a night already held, with
//  more creatures and a bigger authored pot, never tougher ones, as Fortnite
//  Save the World opens its tiers in order and Deep Rock Galactic pays
//  more for the hazard a team picks.

/** How hard a rung night is, the ringer's choice on the bell's card. */
export enum NightDifficulty {
    Standard = "standard",
    Hard = "hard",
    Extreme = "extreme",
}

/** The difficulties in the order they open. */
export const difficultyOrder: readonly NightDifficulty[] = [
    NightDifficulty.Standard,
    NightDifficulty.Hard,
    NightDifficulty.Extreme,
];

/** How many times standard's hunters, runners and flame-biters each
 *  difficulty brings, rounded up, inside the same alive cap, so a wave
 *  runs longer. Guesses the night bench sets. The casters and heavies keep the night's count, since each
 *  is the lesson of the night it joins. */
export const difficultySteps: Readonly<Record<NightDifficulty, number>> = {
    [NightDifficulty.Standard]: 1,
    [NightDifficulty.Hard]: 1.25,
    [NightDifficulty.Extreme]: 1.5,
};

/** The group's record as the difficulties read it. */
export type DifficultyGroup = Pick<GroupRecord, "level" | "heldDifficulties">;

const rankOf = (difficulty: NightDifficulty | undefined) =>
    difficulty === undefined ? -1 : difficultyOrder.indexOf(difficulty);

/** The hardest difficulty `group` held the night to `level` at, or
 *  undefined for a night it never held. A group at a level held every
 *  night up to it at standard to get there. */
export function readHardestHeld(
    group: DifficultyGroup,
    level: number,
): NightDifficulty | undefined {
    if (level < 2 || level > group.level) return undefined;
    return group.heldDifficulties[String(level)] ?? NightDifficulty.Standard;
}

/** Whether `difficulty` is open on the night to `level` for `group`:
 *  standard always, and each harder one once the night is held at the
 *  difficulty before it. */
export function isDifficultyOpen(
    group: DifficultyGroup,
    level: number,
    difficulty: NightDifficulty,
): boolean {
    const rank = rankOf(difficulty);
    if (rank <= 0) return true;
    return rankOf(readHardestHeld(group, level)) >= rank - 1;
}

/** `group`'s held difficulties after it holds the night to `level` at
 *  `difficulty`: the harder of the two kept, so a hold never lowers one. */
export function readHeldDifficulties(
    group: DifficultyGroup,
    level: number,
    difficulty: NightDifficulty,
): Record<string, NightDifficulty> {
    const held = { ...group.heldDifficulties };
    if (
        difficulty !== NightDifficulty.Standard &&
        rankOf(difficulty) > rankOf(held[String(level)])
    )
        held[String(level)] = difficulty;
    return held;
}
