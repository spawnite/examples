// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GroupLogKind, type GroupLogEntry } from "../../src/group/group";
import { formatLogEntry } from "../../src/group/lines";
import {
    findRoomPackEntry,
    isPackedForRoom,
    readPackedCard,
    readPackPreview,
    readWayBackLine,
    roomPackedLine,
    travelsLine,
} from "../../src/lantern/packLines";

//  The pack's words: the way back to an old home by whether the player is
//  in a group, and the preview a join or a leave shows, the fold named.

it("tells a player in a group to leave it, and one in none to plant", () => {
    expect(readWayBackLine(true)).toMatch(/^Leave this group/);
    expect(readWayBackLine(false)).toBe("Plant it with L to go back to it.");
});

it("names the level a leave goes back to when an old home already waits", () => {
    expect(
        readPackPreview(3, null, { isLeaving: true, hasHome: true }),
    ).toContain("You are in no group then: plant it with L");
    const folded = readPackPreview(3, 6, { isLeaving: true, hasHome: true });
    expect(folded).toContain("the two become one home at level 6");
    expect(folded).toContain("You go back to it at once, at level 6");
    expect(folded).not.toContain("no group");
    //  A waiting home of the same or a lower level folds into the one left.
    for (const waiting of [3, 2])
        expect(
            readPackPreview(3, waiting, { isLeaving: true, hasHome: true }),
        ).toContain("You are in no group then");
});

it("says a joined home waits with no time limit, and never names a valve", () => {
    const line = readPackPreview(2, null, { isLeaving: false, hasHome: true });
    expect(line).toContain("with no time limit");
    for (const words of [line, travelsLine])
        expect(words).not.toMatch(/valve/i);
});

describe("the packed card's line for a home packed for room", () => {
    const packedAt = 1_800_000_000;
    const entry = (change: Partial<GroupLogEntry> = {}): GroupLogEntry => ({
        atSeconds: packedAt,
        kind: GroupLogKind.HomePacked,
        player: "",
        by: "",
        ...change,
    });

    it.each([
        [
            "the room packed it lit, at the second its light went out",
            [entry()],
            true,
        ],
        [
            "the room packed it dry, its light out before",
            [entry({ atSeconds: packedAt + 600 })],
            false,
        ],
        [
            "a member packed it by hand",
            [entry({ player: "ada", by: "ada" })],
            false,
        ],
        [
            "a later entry is no pack",
            [
                entry(),
                entry({ kind: GroupLogKind.Joined, atSeconds: packedAt + 5 }),
            ],
            true,
        ],
        [
            "an earlier pack of the room, then a dry one",
            [
                entry({ atSeconds: packedAt - 9_000 }),
                entry({ atSeconds: packedAt + 600 }),
            ],
            false,
        ],
        ["no pack in the log", [], false],
    ] as const)("tells whether %s", (_name, log, isForRoom) => {
        expect(isPackedForRoom(log, packedAt)).toBe(isForRoom);
    });

    it("adds the room's line to the packed card, and only for a home packed for room", () => {
        const planter = "Any member in the world may plant it.";
        const card = readPackedCard(packedAt, planter, true);
        expect(card).toContain(roomPackedLine);
        expect(card.replace(` ${roomPackedLine}`, "")).toBe(
            readPackedCard(packedAt, planter, false),
        );
        expect(readPackedCard(packedAt, planter, false)).not.toContain(
            roomPackedLine,
        );
        expect(roomPackedLine).toMatch(/needed room/);
        expect(roomPackedLine).toMatch(/materials and items/);
        expect(roomPackedLine).toMatch(/crate beside the lantern/);
        expect(roomPackedLine).not.toMatch(/#\d/);
    });

    it("says in the group's log that the valley needed the room, for the pack the card reads so alone", () => {
        const log = [
            entry({ atSeconds: packedAt - 9_000, player: "ada", by: "ada" }),
            entry(),
        ];
        const found = findRoomPackEntry(log, packedAt);
        expect(found).toBe(log[1]);
        expect(findRoomPackEntry(log, null)).toBeNull();
        const readName = (player: string) => player;
        expect(formatLogEntry(log[1], readName, true)).toBe(
            "The valley needed the room, so the home was packed into its lantern",
        );
        expect(formatLogEntry(log[1], readName)).toBe(
            "The home was packed into its lantern",
        );
        expect(formatLogEntry(log[0], readName)).toBe(
            "ada packed the home into its lantern",
        );
    });
});
