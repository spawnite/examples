import { describe, expect, it } from "vitest";
import { practiceWords } from "../../../src/hud/practice/practiceWords";
import { TileExtra } from "../../../src/hud/practice/tileKind";
import {
    readNextPack,
    readRefusalWord,
    readTrainingTiles,
    type TrainingMenuInput,
} from "../../../src/hud/practice/trainingTiles";
import { readPackShots } from "../../../src/practice/drillShots";
import {
    DrillKind,
    DrillRefusal,
    practiceDrills,
} from "../../../src/practice/drills";

//  The Training page's tiles as data.

const alone: TrainingMenuInput = {
    isLeader: true,
    learnRefusal: null,
    isCourseStarting: false,
};

const packs = practiceDrills.filter((each) => each !== DrillKind.FreePlay);

describe("the Training page's tiles", () => {
    it("sets Free play, Learn to play and the course above every pack in the room's order, each open", () => {
        const { first, packs: tiles } = readTrainingTiles(alone);
        expect(first.map((tile) => tile.kind)).toEqual([
            DrillKind.FreePlay,
            TileExtra.Learn,
            TileExtra.Course,
        ]);
        expect(tiles.map((tile) => tile.kind)).toEqual(packs);
        expect(
            [...first, ...tiles].map(({ isDisabled }) => isDisabled),
        ).toEqual([...first, ...tiles].map(() => false));
    });

    it("gives an open mode no line, a pack its size, and each what it teaches for its spoken name", () => {
        const { first, packs: tiles } = readTrainingTiles(alone);
        expect(first.map(({ line }) => line)).toEqual([null, null, null]);
        expect(tiles.map(({ line }) => line)).toEqual(
            packs.map((each) =>
                practiceWords.shots(readPackShots(each).length),
            ),
        );
        expect([...first, ...tiles].map(({ about }) => about)).toEqual(
            [...first, ...tiles].map(({ kind }) => practiceWords.about[kind]),
        );
    });

    it("says Starting on the course while the room answers its start", () => {
        const { first } = readTrainingTiles({
            ...alone,
            isCourseStarting: true,
        });
        expect(first[2]).toMatchObject({
            kind: TileExtra.Course,
            isDisabled: true,
            line: practiceWords.starting,
        });
    });

    it.each([
        { name: "the party's leader", isLeader: true },
        { name: "a member", isLeader: false },
    ])(
        "opens every tile in a party to $name, with no Solo only",
        ({ isLeader }) => {
            const party = readTrainingTiles({
                ...alone,
                isLeader,
                isPartyOfMany: true,
            });
            const solo = readTrainingTiles(alone);
            //  Each pick opens a court of the picker's own, so a party's
            //  tiles read as a player's alone.
            expect(party).toEqual(solo);
            expect(
                [...party.first, ...party.packs].map(({ line }) => line),
            ).not.toContain(practiceWords.soloOnly);
        },
    );

    it("holds the lesson off with the room's reason for a member, and the course while it starts", () => {
        const { first } = readTrainingTiles({
            ...alone,
            isLeader: false,
            isPartyOfMany: true,
            learnRefusal: DrillRefusal.Busy,
            isCourseStarting: true,
        });
        expect(first).toMatchObject([
            { kind: DrillKind.FreePlay, isDisabled: false },
            { isDisabled: true, line: practiceWords.busy },
            { isDisabled: true, line: practiceWords.starting },
        ]);
    });

    it("asks to cancel the search only where the player can, and calls the court busy otherwise", () => {
        const learnNote = (isSearchCancellable: boolean) =>
            readTrainingTiles({
                ...alone,
                learnRefusal: DrillRefusal.Busy,
                isSearchCancellable,
            }).first[1]?.line;
        expect(learnNote(true)).toBe(practiceWords.searchFirst);
        expect(learnNote(false)).toBe(practiceWords.busy);
        expect(readRefusalWord(DrillRefusal.Busy, true)).toBe(
            practiceWords.searchFirst,
        );
        expect(readRefusalWord(DrillRefusal.NotAlone, true)).toBe(
            practiceWords.soloOnly,
        );
    });

    it("closes every tile to a player alone who is not connected as the leader, with no focus", () => {
        const { first, packs: tiles } = readTrainingTiles({
            ...alone,
            isLeader: false,
        });
        expect(
            [...first, ...tiles].map(({ isDisabled, isFirstFocus }) => ({
                isDisabled,
                isFirstFocus,
            })),
        ).toEqual(
            [...first, ...tiles].map(() => ({
                isDisabled: true,
                isFirstFocus: false,
            })),
        );
    });

    it.each([
        {
            name: "the pack last played",
            lastDrill: DrillKind.Smash,
            focus: DrillKind.Smash,
        },
        {
            name: "Learn to play for a new player",
            lastDrill: null,
            isNewPlayer: true,
            focus: TileExtra.Learn,
        },
        {
            name: "Free play for a new player whose lesson is off",
            lastDrill: null,
            isNewPlayer: true,
            learnRefusal: DrillRefusal.Busy,
            focus: DrillKind.FreePlay,
        },
        {
            name: "the pack last played over the lesson",
            lastDrill: DrillKind.WallRead,
            isNewPlayer: true,
            focus: DrillKind.WallRead,
        },
        {
            name: "Free play for a player who learned, with no pack played",
            lastDrill: null,
            focus: DrillKind.FreePlay,
        },
        {
            name: "the pack last played for a party's member",
            lastDrill: DrillKind.Dig,
            isLeader: false,
            isPartyOfMany: true,
            focus: DrillKind.Dig,
        },
    ])(
        "focuses $name first",
        ({
            lastDrill,
            focus,
            isNewPlayer = false,
            learnRefusal = null,
            isLeader = true,
            isPartyOfMany = false,
        }: {
            lastDrill: DrillKind | null;
            focus: DrillKind | TileExtra;
            isNewPlayer?: boolean;
            learnRefusal?: DrillRefusal | null;
            isLeader?: boolean;
            isPartyOfMany?: boolean;
        }) => {
            const { first, packs: tiles } = readTrainingTiles({
                ...alone,
                isLeader,
                lastDrill,
                isNewPlayer,
                learnRefusal,
                isPartyOfMany,
            });
            expect(
                [...first, ...tiles]
                    .filter((tile) => tile.isFirstFocus)
                    .map((tile) => tile.kind),
            ).toEqual([focus]);
        },
    );

    it("steps to the next pack, wrapping past the last", () => {
        expect(readNextPack(packs[0])).toBe(packs[1]);
        expect(readNextPack(packs.at(-1) ?? DrillKind.Dig)).toBe(packs[0]);
    });
});
