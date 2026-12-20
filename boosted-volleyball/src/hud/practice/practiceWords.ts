import { DrillKind, DrillRefusal } from "../../practice/drills";
import { TileExtra, type TileKind } from "./tileKind";

//  Practice's words, as data, so a look pass replaces the layout and keeps
//  them. Each drill's name is `drillWords` in `lobby/menuContent.ts`, and
//  the flight course's is `courseWords`.

/** Under a tile the room would refuse now. */
const soloOnly = "Solo only";
const tryAgain = "Try again";
const refused: Readonly<Partial<Record<DrillRefusal, string>>> = {
    [DrillRefusal.NotAlone]: soloOnly,
    [DrillRefusal.Busy]: "The court is busy. Try again soon.",
    [DrillRefusal.NotLeader]: "Leader starts it",
    [DrillRefusal.StaleActivity]: tryAgain,
};

/** Each pack: every drill but free play. */
type PackKind = Exclude<DrillKind, DrillKind.FreePlay>;

/** What each tile of the Training page teaches, read out after its
 *  name. */
const about: Readonly<Record<TileKind, string>> = {
    [DrillKind.FreePlay]:
        "An open court and a ball, with no score and no clock.",
    [TileExtra.Learn]: "The controls, one step at a time.",
    [TileExtra.Course]: "Fly through rings from pad to pad against the clock.",
    [DrillKind.Serve]: "Serve the held ball over the net, as in a match.",
    [DrillKind.Dig]: "A ball drops toward you. Get under it and lift it over.",
    [DrillKind.Smash]: "The set rises by the net. Climb and drive it down.",
    [DrillKind.Hang]: "Reach a ball hanging in the air and hit it over.",
    [DrillKind.WallRead]:
        "The ball banks off the side wall. Read it and send it over.",
};

/** What counts as made in each pack, under its plate as it starts: the
 *  room makes a shot when the ball the player last hit lands past the
 *  net. */
const packGoal: Readonly<Record<PackKind, string>> = {
    [DrillKind.Serve]: "A shot counts when your serve lands past the net",
    [DrillKind.Dig]: "A shot counts when your dig lands past the net",
    [DrillKind.Smash]: "A shot counts when your smash lands past the net",
    [DrillKind.Hang]: "A shot counts when your hit lands past the net",
    [DrillKind.WallRead]: "A shot counts when your return lands past the net",
};

/** The move each shot asks for, by its drill and its shot's key, over
 *  the make rule while the ball waits: a mirrored shot reads its shot's. */
const shotCues: Readonly<
    Partial<Record<PackKind, Readonly<Record<string, string>>>>
> = {
    [DrillKind.Smash]: {
        still: "Jump, then jump again to flip into it",
    },
    [DrillKind.Hang]: {
        high: "Lift up, boost in, flip into it",
        wide: "Turn in, lift, then flip into it",
        deep: "Boost, jump, lift, flip into it",
    },
};

/** Every sentence practice's screens show. */
export const practiceWords = {
    /** The Training page's title, and the court's row and key's word
     *  back to it. */
    trainingMenu: "Practice",
    trainingMenuRow: "Practice menu",
    /** The Training page's two sections. */
    modesHead: "Modes",
    packsHead: "Drills",
    learnToPlay: "Learn to play",
    about,
    packGoal,
    shotCues,
    /** A shot's move again after a miss, as "Again: jump and flip into
     *  it". */
    againWith: (cue: string) =>
        `Again: ${cue.charAt(0).toLowerCase()}${cue.slice(1)}`,
    /** A pack's size on its tile, such as "6 shots". */
    shots: (count: number) => (count === 1 ? "1 shot" : `${count} shots`),
    /** A card's foot, beside the keys that move up and down its list. */
    move: "Move",
    /** The end plate's foot, beside the pick's key. */
    select: "Select",
    /** The end plate's press to the next pack, by its name, and the last
     *  pack's, which goes back to the first. */
    nextPackTo: (name: string) => `Next: ${name}`,
    firstPackTo: (name: string) => `First pack: ${name}`,
    /** The Escape menu's way back to the home. */
    leave: "Leave practice",
    /** For a member, whose leader picks. */
    leaderPicks: (name: string) => `${name} picks`,
    refused,
    soloOnly,
    /** On the course's tile while the room answers its start. */
    starting: "Starting",
    tryAgain,
    busy: refused[DrillRefusal.Busy],
    /** A busy refusal while the player can cancel the party's search. */
    searchFirst: "Cancel the search first",
    /** The keys' words, in free play and in a pack. */
    reset: "Reset",
    /** The Escape menu's row that starts the pack again from its first shot. */
    restartPack: "Restart pack",
    shot: "Shot",
    /** The pack plate's count, read out: "Shot 3 of 6". */
    shotOf: (number: number, length: number) => `Shot ${number} of ${length}`,
    /** Under the plate while the shot waits for the first input. */
    launchCue: "Move to launch the ball",
    /** The cue on a shot missed and not made since, which the pack
     *  repeats, and its word alone in a pack the player hits from rest. */
    retryCue: "Again: move to launch the ball",
    retry: "Again",
    /** The callout of the rep just judged. */
    made: "Made",
    missed: "Missed",
    /** The machine held its feed: the shot cannot fit the court. */
    feedBlocked: "This shot does not fit the court. Try another.",
    /** The end plate. */
    packDone: "Pack done",
    /** The end plate's count, beside a pip in the first try's tone. */
    firstTry: "Made first try",
    again: "Again",
};
