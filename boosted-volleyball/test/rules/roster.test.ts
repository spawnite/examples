// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readBotSeats,
    readLeavingBots,
    readRoster,
    readTeamRoster,
    type RosterArrival,
} from "../../src/rules/roster";
import { Side } from "../../src/rules/sides";

//  The match's roster as a pure function: each party on one side where it
//  fits, the larger party first, and the seats left for the fillers.

const { Orange, Blue } = Side;

/** Arrivals named by letter, each with its party, in the order listed. */
function arrive(...parties: [player: string, party: string][]) {
    return parties.map(([player, party]): RosterArrival<string> => ({
        player,
        party,
    }));
}

/** The roster as "player side seat" lines, sorted, for a readable table. */
function seatsOf(arrivals: RosterArrival<string>[]) {
    return readRoster(arrivals)
        .map(({ player, side, seat }) => `${player} ${side} ${seat}`)
        .sort();
}

describe("readRoster", () => {
    it.each([
        {
            name: "a party of one takes orange's first seat",
            arrivals: arrive(["a", "x"]),
            seats: ["a orange 0"],
        },
        {
            name: "a party of two shares one side",
            arrivals: arrive(["a", "x"], ["b", "x"]),
            seats: ["a orange 0", "b orange 1"],
        },
        {
            name: "two parties of two face each other",
            arrivals: arrive(["a", "x"], ["c", "y"], ["b", "x"], ["d", "y"]),
            seats: ["a orange 0", "b orange 1", "c blue 0", "d blue 1"],
        },
        {
            name: "the larger party seats first, whatever its order",
            arrivals: arrive(["s", "solo"], ["a", "x"], ["b", "x"]),
            seats: ["a orange 0", "b orange 1", "s blue 0"],
        },
        {
            name: "two parties of one stand apart, one a side",
            arrivals: arrive(["a", "x"], ["b", "y"]),
            seats: ["a orange 0", "b blue 0"],
        },
        {
            name: "a party of two and two of one fill the room",
            arrivals: arrive(["s", "p"], ["a", "x"], ["t", "q"], ["b", "x"]),
            seats: ["a orange 0", "b orange 1", "s blue 0", "t blue 1"],
        },
        {
            name: "a party of four splits two a side, in arrival order",
            arrivals: arrive(["a", "x"], ["b", "x"], ["c", "x"], ["d", "x"]),
            seats: ["a orange 0", "b blue 0", "c orange 1", "d blue 1"],
        },
        {
            name: "a party of three keeps two together",
            arrivals: arrive(["a", "x"], ["b", "x"], ["c", "x"]),
            seats: ["a orange 0", "b blue 0", "c orange 1"],
        },
        {
            name: "no arrivals seat nobody",
            arrivals: arrive(),
            seats: [],
        },
    ])("$name", ({ arrivals, seats }) => {
        expect(seatsOf(arrivals)).toEqual(seats);
    });

    it("leaves out an arrival past the four seats", () => {
        const arrivals = arrive(
            ["a", "x"],
            ["b", "x"],
            ["c", "y"],
            ["d", "y"],
            ["e", "z"],
        );
        expect(readRoster(arrivals).map(({ player }) => player)).not.toContain(
            "e",
        );
    });

    it("seats each player once", () => {
        const roster = readRoster(
            arrive(["a", "x"], ["b", "y"], ["c", "y"], ["d", "z"]),
        );
        const places = roster.map(({ side, seat }) => `${side}${seat}`);
        expect(new Set(places).size).toBe(roster.length);
        expect(roster.filter(({ side }) => side === Orange)).toHaveLength(2);
        expect(roster.filter(({ side }) => side === Blue)).toHaveLength(2);
    });
});

describe("readTeamRoster", () => {
    /** The team roster as "player side seat" lines, sorted. */
    function teamSeatsOf(...arrivals: [player: string, team: string | null][]) {
        return readTeamRoster(
            arrivals.map(([player, team]) => ({ player, team })),
        )
            .map(({ player, side, seat }) => `${player} ${side} ${seat}`)
            .sort();
    }

    it("seats each player on the side its team names, in arrival order", () => {
        expect(
            teamSeatsOf(
                ["a", "blue"],
                ["b", "orange"],
                ["c", "blue"],
                ["d", "orange"],
            ),
        ).toEqual([
            `a ${Blue} 0`,
            `b ${Orange} 0`,
            `c ${Blue} 1`,
            `d ${Orange} 1`,
        ]);
    });

    it("leaves out a player on no team, on a team the court has no side for, or past a side's two seats", () => {
        expect(
            teamSeatsOf(
                ["a", "orange"],
                ["b", null],
                ["c", "red"],
                ["d", "orange"],
                ["e", "orange"],
            ),
        ).toEqual([`a ${Orange} 0`, `d ${Orange} 1`]);
    });
});

describe("readBotSeats", () => {
    it.each([
        {
            name: "a party of two plays the returning pair",
            arrivals: arrive(["a", "x"], ["b", "x"]),
            bots: ["blue 0 front", "blue 1 back"],
        },
        {
            name: "a party of one gets a partner and the pair across",
            arrivals: arrive(["a", "x"]),
            bots: ["orange 1 partner", "blue 0 front", "blue 1 back"],
        },
        {
            name: "two parties of one each get a partner",
            arrivals: arrive(["a", "x"], ["c", "y"]),
            bots: ["orange 1 partner", "blue 1 partner"],
        },
        {
            name: "four people leave no seat",
            arrivals: arrive(["a", "x"], ["b", "x"], ["c", "y"], ["d", "y"]),
            bots: [],
        },
    ])("$name", ({ arrivals, bots }) => {
        expect(
            readBotSeats(readRoster(arrivals)).map(
                ({ side, seat, role }) => `${side} ${seat} ${role}`,
            ),
        ).toEqual(bots);
    });
});

describe("readLeavingBots", () => {
    //  Each bot is named by its seat, in the order the bots joined.
    const bots = (...names: string[]) =>
        names.map((bot) => ({
            bot,
            side: bot.startsWith("orange") ? Orange : Blue,
        }));
    it.each([
        {
            name: "a friend of the one person left gets their own side's bot",
            bots: bots("blue 0", "blue 1", "orange 0"),
            waiting: [Orange],
            people: [1, 0],
            leaving: ["orange 0"],
        },
        {
            name: "a friend against one person and a bot gets their own side's",
            bots: bots("blue 1", "orange 0"),
            waiting: [Orange],
            people: [1, 1],
            leaving: ["orange 0"],
        },
        {
            name: "two of one side at one serve get both its bots",
            bots: bots("blue 0", "blue 1", "orange 1", "orange 0"),
            waiting: [Orange, Orange],
            people: [0, 0],
            leaving: ["orange 1", "orange 0"],
        },
        {
            name: "one of each side get a bot of each",
            bots: bots("blue 0", "orange 0"),
            waiting: [Orange, Blue],
            people: [1, 1],
            leaving: ["orange 0", "blue 0"],
        },
        {
            name: "an open seat on their side sends no bot home",
            bots: bots("blue 0", "blue 1"),
            waiting: [Orange],
            open: [1, 0],
            people: [1, 0],
            leaving: [],
        },
        {
            name: "an open seat on the other side does not",
            bots: bots("orange 0"),
            waiting: [Orange],
            open: [0, 1],
            people: [1, 1],
            leaving: ["orange 0"],
        },
        {
            name: "a side full of people falls back to the side with fewer",
            bots: bots("blue 1"),
            waiting: [Orange],
            people: [2, 1],
            leaving: ["blue 1"],
        },
        {
            name: "a newcomer gets a bot of the side with fewer people",
            bots: bots("orange 0", "blue 0", "blue 1"),
            waiting: [null],
            people: [1, 0],
            leaving: ["blue 0"],
        },
        {
            name: "a newcomer takes any open seat",
            bots: bots("orange 0"),
            waiting: [null],
            open: [0, 1],
            people: [1, 1],
            leaving: [],
        },
        {
            name: "a newcomer listed first leaves the return its side's open seat",
            bots: bots("blue 0", "blue 1"),
            waiting: [null, Orange],
            open: [1, 0],
            people: [1, 0],
            leaving: ["blue 0"],
        },
        {
            name: "a side playing on short has no bot to send",
            bots: [],
            waiting: [Orange],
            open: [1, 0],
            people: [1, 2],
            leaving: [],
        },
    ])("$name", ({ bots: seated, waiting, open, people, leaving }) => {
        expect(
            readLeavingBots({
                bots: seated,
                waiting,
                open: { [Orange]: open?.[0] ?? 0, [Blue]: open?.[1] ?? 0 },
                peopleOn: { [Orange]: people[0], [Blue]: people[1] },
            }),
        ).toEqual(leaving);
    });
});
