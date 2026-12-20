import { describe, expect, it } from "vitest";
import { partyWords } from "../../src/lobby/menuContent";
import {
    readPartyNotices,
    type PartyNoticeNow,
    type PartyNoticeSeen,
} from "../../src/lobby/partyNotice";

//  Who joined and who left the page's party, said once each: never for
//  the people the page first sees, a return from a match, or a reconnect.

const now = (
    members: Record<string, string | null>,
    partyId = "party-1",
): PartyNoticeNow => ({
    partyId,
    youId: "me",
    isMatchRoom: false,
    members: Object.entries(members).map(([id, name]) => ({ id, name })),
});

/** Steps the notices through `frames` from nothing, as one page sees them. */
function walk(
    frames: PartyNoticeNow[],
    known: ReadonlySet<string> = new Set(),
) {
    let seen: PartyNoticeSeen | null = null;
    let memory = known;
    const lines: string[][] = [];
    for (const frame of frames) {
        const next = readPartyNotices({ seen, now: frame, known: memory });
        seen = next.seen;
        memory = next.known;
        lines.push(next.lines);
    }
    return { lines, known: memory };
}

describe("readPartyNotices", () => {
    it("says nothing of the people the page first sees", () => {
        const { lines } = walk([now({ me: "Me", ada: "Ada", bo: "Bo" })]);
        expect(lines).toEqual([[]]);
    });

    it("says who joined and who left, once each", () => {
        const { lines } = walk([
            now({ me: "Me" }),
            now({ me: "Me", ada: "Ada" }),
            now({ me: "Me", ada: "Ada" }),
            now({ me: "Me" }),
            now({ me: "Me" }),
        ]);
        expect(lines).toEqual([
            [],
            [partyWords.joined("Ada")],
            [],
            [partyWords.left("Ada")],
            [],
        ]);
        expect(partyWords.joined("Ada")).toBe("Ada joined the party");
        expect(partyWords.left("Ada")).toBe("Ada left the party");
    });

    it("waits for a joining member's name before it says they joined", () => {
        const { lines } = walk([
            now({ me: "Me" }),
            now({ me: "Me", ada: null }),
            now({ me: "Me", ada: "Ada" }),
        ]);
        expect(lines).toEqual([[], [], [partyWords.joined("Ada")]]);
    });

    it("keeps a member whose name drops for a moment, such as a held seat", () => {
        const { lines } = walk([
            now({ me: "Me", ada: "Ada" }),
            now({ me: "Me", ada: null }),
            now({ me: "Me", ada: "Ada" }),
        ]);
        expect(lines).toEqual([[], [], []]);
    });

    it("says nothing as the party comes back from a match one page at a time", () => {
        //  Before the match: the page saw the party whole.
        const before = walk([now({ me: "Me", ada: "Ada", bo: "Bo" })]);
        //  Back on a new room: the page mounts again and sees itself first.
        const { lines } = walk(
            [
                now({ me: "Me" }),
                now({ me: "Me", ada: "Ada" }),
                now({ me: "Me", ada: "Ada", bo: "Bo" }),
            ],
            before.known,
        );
        expect(lines).toEqual([[], [], []]);
    });

    it("says a real rejoin after a leave", () => {
        const { lines } = walk([
            now({ me: "Me", ada: "Ada" }),
            now({ me: "Me" }),
            now({ me: "Me", ada: "Ada" }),
        ]);
        expect(lines).toEqual([
            [],
            [partyWords.left("Ada")],
            [partyWords.joined("Ada")],
        ]);
    });

    it("starts again, silent, on another party", () => {
        const { lines } = walk([
            now({ me: "Me", ada: "Ada" }),
            now({ me: "Me", cy: "Cy" }, "party-2"),
        ]);
        expect(lines).toEqual([[], []]);
    });

    it("says nothing while the page has no party", () => {
        const { lines } = walk([
            now({ me: "Me", ada: "Ada" }),
            { partyId: null, youId: "me", isMatchRoom: false, members: [] },
            now({ me: "Me", ada: "Ada" }),
        ]);
        expect(lines).toEqual([[], [], []]);
    });

    it("says nothing in a queue match room, where teammates go home one page at a time", () => {
        const inMatch = (members: Record<string, string>) => ({
            ...now(members),
            isMatchRoom: true,
        });
        const { lines } = walk([
            inMatch({ me: "Me", ada: "Ada", bo: "Bo" }),
            inMatch({ me: "Me", bo: "Bo" }),
        ]);
        expect(lines).toEqual([[], []]);
    });
});
