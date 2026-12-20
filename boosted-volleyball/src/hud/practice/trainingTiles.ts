import { courseWords } from "../../practice/courseWords";
import { DrillKind, DrillRefusal, practiceDrills } from "../../practice/drills";
import { drillWords } from "../../lobby/menuContent";
import { readPackShots } from "../../practice/drillShots";
import { practiceWords } from "./practiceWords";
import { TileExtra, type TileKind } from "./tileKind";

//  The Training page as data: Free play, Learn to play and the flight
//  course in its first row, then every pack in the room's order, as Rocket
//  League's Training menu sets Free Play and its tutorial above its packs.

/** One tile of the Training page. */
export interface TrainingTile {
    kind: TileKind;
    label: string;
    /** The one line under its title: why it is off, else a pack's size,
     *  or null for an open mode, whose name says what it is, and for a
     *  pack whose row's heading says why. */
    line: string | null;
    /** What it teaches, read out after its name. */
    about: string;
    isDisabled: boolean;
    /** Whether the focus lands here as the page opens. */
    isFirstFocus: boolean;
}

/** The page's two rows of tiles: the three ways in, then the packs. */
export interface TrainingRows {
    first: readonly TrainingTile[];
    packs: readonly TrainingTile[];
}

/** What the tiles depend on. */
export interface TrainingMenuInput {
    /** Whether this player is the party's leader, connected. A player
     *  alone is their party's leader. */
    isLeader: boolean;
    /** Why the room would refuse the lesson now, or null. */
    learnRefusal: DrillRefusal | null;
    /** Whether a course start waits for the room's answer. */
    isCourseStarting: boolean;
    /** The drill the player last started, from their saved progress. */
    lastDrill?: DrillKind | null;
    /** Whether the player can cancel the party's search, the one busy
     *  state a press of theirs ends. */
    isSearchCancellable?: boolean;
    /** Whether the player has not finished the lesson, from their saved
     *  progress. */
    isNewPlayer?: boolean;
    /** Whether this player, connected, is in a party of more than one.
     *  Each member's pick opens a court of their own, so every member
     *  picks any tile, as the leader does, and moves nobody else. */
    isPartyOfMany?: boolean;
}

/** The words for the room's refusal `reason`, or null where it has none:
 *  a busy court asks to cancel the search only where the player can. */
export function readRefusalWord(
    reason: DrillRefusal,
    isSearchCancellable: boolean,
): string | null {
    if (reason === DrillRefusal.Busy && isSearchCancellable)
        return practiceWords.searchFirst;
    return practiceWords.refused[reason] ?? null;
}

/** The page's two rows: the three ways in, then the packs. */
export function readTrainingTiles({
    isLeader,
    learnRefusal,
    isCourseStarting,
    lastDrill = null,
    isSearchCancellable = false,
    isNewPlayer = false,
    isPartyOfMany = false,
}: TrainingMenuInput): TrainingRows {
    const canPick = isLeader || isPartyOfMany;
    const tile = (
        kind: TileKind,
        label: string,
        note: string | null,
        isOff = false,
    ): TrainingTile => ({
        kind,
        label,
        line: isOff ? note : readOpenLine(kind),
        about: practiceWords.about[kind],
        isDisabled: !canPick || isOff,
        isFirstFocus: false,
    });
    const learnNote = learnRefusal
        ? readRefusalWord(learnRefusal, isSearchCancellable)
        : null;
    return markFirstFocus(
        {
            first: [
                tile(
                    DrillKind.FreePlay,
                    drillWords[DrillKind.FreePlay].label,
                    null,
                ),
                tile(
                    TileExtra.Learn,
                    practiceWords.learnToPlay,
                    learnNote,
                    learnRefusal !== null,
                ),
                tile(
                    TileExtra.Course,
                    courseWords.entry,
                    isCourseStarting ? practiceWords.starting : null,
                    isCourseStarting,
                ),
            ],
            packs: packs.map((each) =>
                tile(each, drillWords[each].label, null),
            ),
        },
        { lastDrill, isNewPlayer },
    );
}

/** Only a drill needs a line under its title to give its shot count. */
function readOpenLine(kind: TileKind): string | null {
    if (
        kind === DrillKind.FreePlay ||
        kind === TileExtra.Learn ||
        kind === TileExtra.Course
    )
        return null;
    return practiceWords.shots(readPackShots(kind).length);
}

/** Marks the tile the focus lands on as the page opens: the pack last
 *  played, as a return to it is the likeliest pick, else the lesson for
 *  a new player, else Free play, each where it is open, else the first
 *  open tile. */
function markFirstFocus(
    rows: TrainingRows,
    {
        lastDrill,
        isNewPlayer,
    }: Pick<TrainingMenuInput, "lastDrill" | "isNewPlayer">,
): TrainingRows {
    const all = [...rows.first, ...rows.packs];
    const isOpen = (kind: TileKind) =>
        all.some((each) => each.kind === kind && !each.isDisabled);
    const wanted: (TileKind | null)[] = [
        lastDrill ?? null,
        isNewPlayer ? TileExtra.Learn : null,
        DrillKind.FreePlay,
    ];
    const focus =
        wanted.find((kind) => kind !== null && isOpen(kind)) ??
        all.find((each) => !each.isDisabled)?.kind ??
        null;
    const mark = (each: TrainingTile) => ({
        ...each,
        isFirstFocus: each.kind === focus,
    });
    return {
        ...rows,
        first: rows.first.map(mark),
        packs: rows.packs.map(mark),
    };
}

/** The packs in the page's order. */
const packs: readonly DrillKind[] = practiceDrills.filter(
    (each) => each !== DrillKind.FreePlay,
);

/** The pack after `drill` in the page's order, wrapping past the last. */
export function readNextPack(drill: DrillKind): DrillKind {
    const at = packs.indexOf(drill);
    return packs[(at + 1) % packs.length] ?? drill;
}

/** Whether `drill` is the page's last pack, whose next is the first. */
export function isLastPack(drill: DrillKind) {
    return packs.length > 1 && packs.at(-1) === drill;
}
