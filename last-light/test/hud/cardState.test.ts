// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    EndFate,
    readCardState,
    readPineDefender,
    type CardFacts,
    type CardState,
    type EndFacts,
} from "../../src/hud/cardState";

/** Nights by name, the table's own entities. */
type Night = "own" | "helped" | "older" | "next" | "pine";

/** A night with a card on the page, the player its defender. */
const held = (
    night: Night,
    endedAtSeconds = 100,
    fields: Partial<EndFacts<Night>> = {},
): EndFacts<Night> => ({
    night,
    endedAtSeconds,
    fate: EndFate.Recorded,
    isDefender: true,
    isLate: false,
    isRungAgain: false,
    ...fields,
});

/** A night that has just ended, which the page has not judged. */
const fresh = (
    night: Night,
    isDefender: boolean | null,
    fields: Partial<EndFacts<Night>> = {},
): EndFacts<Night> =>
    held(night, 100, { fate: EndFate.Undecided, isDefender, ...fields });

const quiet: CardFacts<Night> = {
    ends: [],
    seen: null,
    shown: null,
    isOwnNightRunning: false,
    isWindowOpen: false,
    isMenuOpen: false,
    isCovered: false,
    isDowned: false,
};

const empty: CardState<Night> = {
    recorded: [],
    dismissed: [],
    owed: [],
    card: null,
    seen: null,
    isShown: false,
};

const rows: readonly {
    name: string;
    facts: Partial<CardFacts<Night>>;
    state: Partial<CardState<Night>>;
}[] = [
    { name: "no night ended", facts: {}, state: {} },
    {
        name: "a bystander's night shows no card, for good",
        facts: { ends: [fresh("helped", false)], shown: "helped" },
        state: { dismissed: ["helped"] },
    },
    {
        name: "a defender's night records its card and shows it",
        facts: { ends: [fresh("own", true)], shown: "own" },
        state: { recorded: ["own"], card: "own", seen: "own", isShown: true },
    },
    {
        name: "a defender's night past the late seconds, never seen fought",
        facts: { ends: [fresh("own", true, { isLate: true })] },
        state: { dismissed: ["own"] },
    },
    {
        name: "a join before its player, roster or character stays undecided",
        facts: { ends: [fresh("own", null)], shown: "own" },
        state: {},
    },
    {
        name: "undecided past the late seconds is not dismissed",
        facts: { ends: [fresh("own", null, { isLate: true })] },
        state: {},
    },
    {
        name: "a night still undecided when a later one stands at its lantern",
        facts: {
            ends: [fresh("own", null, { isRungAgain: true })],
            shown: "next",
        },
        state: { dismissed: ["own"] },
    },
    {
        name: "a defender's night first judged with a later one at its lantern",
        facts: {
            ends: [fresh("own", true, { isRungAgain: true })],
            shown: "next",
        },
        state: { dismissed: ["own"] },
    },
    {
        name: "the Pine's night before the character arrives",
        facts: { ends: [fresh("pine", null)], shown: "pine" },
        state: {},
    },
    {
        name: "the Pine's night with the player in its dark",
        facts: { ends: [fresh("pine", true)], shown: "pine" },
        state: {
            recorded: ["pine"],
            card: "pine",
            seen: "pine",
            isShown: true,
        },
    },
    {
        name: "a card the player has seen stands",
        facts: { ends: [held("own")], seen: "own" },
        state: { card: "own", seen: "own", isShown: true },
    },
    {
        name: "a card yields to a window",
        facts: {
            ends: [held("own")],
            seen: "own",
            isWindowOpen: true,
        },
        state: { card: "own", seen: "own", isShown: false },
    },
    {
        name: "a card yields to the knockout",
        facts: {
            ends: [held("own")],
            seen: "own",
            isDowned: true,
        },
        state: { card: "own", seen: "own", isShown: false },
    },
    {
        name: "a card yields to the game's menu",
        facts: {
            ends: [held("own")],
            seen: "own",
            isMenuOpen: true,
        },
        state: { card: "own", seen: "own", isShown: false },
    },
    {
        name: "a card yields while the loading cover stands, so no key takes it unseen",
        facts: {
            ends: [held("own")],
            seen: "own",
            isCovered: true,
        },
        state: { card: "own", seen: "own", isShown: false },
    },
    {
        name: "a night that ends under the loading cover waits for it to lift",
        facts: { ends: [fresh("own", true)], shown: "own", isCovered: true },
        state: { recorded: ["own"], card: "own", isShown: false },
    },
    {
        name: "a card chosen behind the menu counts as unseen, so it is chosen again",
        facts: {
            ends: [held("older", 50)],
            shown: "next",
            isMenuOpen: true,
        },
        state: { card: "older", isShown: false },
    },
    {
        name: "two ended nights: the newest opens first",
        facts: { ends: [held("older", 50), held("helped", 90)] },
        state: { card: "helped", seen: "helped", isShown: true },
    },
    {
        name: "two ended nights: a card stands while a newer one ends",
        facts: {
            ends: [held("older", 50), held("helped", 90)],
            seen: "older",
        },
        state: { card: "older", seen: "older", isShown: true },
    },
    {
        name: "the shown night's card opens before a newer one waiting",
        facts: {
            ends: [held("own", 50), held("helped", 90)],
            shown: "own",
        },
        state: { card: "own", seen: "own", isShown: true },
    },
    {
        name: "the shown night's unseen card waits while a night of the player's own runs",
        facts: {
            ends: [held("pine", 90)],
            shown: "pine",
            isOwnNightRunning: true,
        },
        state: {},
    },
    {
        name: "a night the track shows while it runs is not a card seen",
        facts: { shown: "pine", isOwnNightRunning: true },
        state: {},
    },
    {
        name: "a night that ends on the track while the player's own runs waits unseen",
        facts: {
            ends: [fresh("pine", true)],
            shown: "pine",
            isOwnNightRunning: true,
        },
        state: { recorded: ["pine"] },
    },
    {
        name: "a night of the player's own running elsewhere holds a waiting card back",
        facts: {
            ends: [held("helped", 50)],
            shown: "pine",
            isOwnNightRunning: true,
        },
        state: {},
    },
    {
        name: "a groupmate's ring in its lead holds an older card back",
        facts: {
            ends: [held("older", 50)],
            shown: "next",
            isOwnNightRunning: true,
        },
        state: {},
    },
    {
        name: "a neighbour's running night does not hold a helped card back",
        facts: { ends: [held("helped", 50)], shown: "next" },
        state: { card: "helped", seen: "helped", isShown: true },
    },
    {
        name: "a card that stands stays through a live night elsewhere",
        facts: {
            ends: [held("own", 50)],
            seen: "own",
            shown: "next",
            isOwnNightRunning: true,
        },
        state: { card: "own", seen: "own", isShown: true },
    },
    {
        name: "a new night rung at its lantern takes the standing card down",
        facts: {
            ends: [held("own", 50, { isRungAgain: true })],
            seen: "own",
            shown: "next",
            isOwnNightRunning: true,
        },
        state: { dismissed: ["own"] },
    },
    {
        name: "a new night takes the card down and the next waiting one opens",
        facts: {
            ends: [held("own", 90, { isRungAgain: true }), held("older", 50)],
            seen: "own",
            shown: "own",
        },
        state: {
            dismissed: ["own"],
            card: "older",
            seen: "older",
            isShown: true,
        },
    },
];

describe("the night's result card state", () => {
    it.each(rows)("$name", ({ facts, state }) => {
        expect(readCardState({ ...quiet, ...facts })).toEqual({
            ...empty,
            //  A night that shows no card owes none, and every other one
            //  does, decided or not, shown, yielding or waiting.
            owed: (facts.ends ?? [])
                .map(({ night }) => night)
                .filter((night) => !state.dismissed?.includes(night)),
            ...state,
        });
    });

    it.each([
        ["before the page can tell its defenders", fresh("own", null), true],
        [
            "late, before it can tell",
            fresh("own", null, { isLate: true }),
            true,
        ],
        ["as its card opens", fresh("own", true), true],
        ["while its card stands or waits", held("own"), true],
        ["for a bystander", fresh("own", false), false],
        ["too late to show", fresh("own", true, { isLate: true }), false],
        [
            "rung again undecided",
            fresh("own", null, { isRungAgain: true }),
            false,
        ],
        [
            "rung again with its card",
            held("own", 100, { isRungAgain: true }),
            false,
        ],
    ] as const)("owes a night's result %s: %o, %s", (_when, end, isOwed) => {
        for (const isOwnNightRunning of [false, true])
            expect(
                readCardState({ ...quiet, ends: [end], isOwnNightRunning })
                    .owed,
            ).toEqual(isOwed ? ["own"] : []);
    });
});

describe("whether the page's player defended the Pine's ended event", () => {
    it.each([
        {
            case: "in the fight, before its settlement",
            facts: { isInFight: true, isPaid: false, isCounted: false },
            is: null,
        },
        {
            case: "counted beyond the dark, before its settlement",
            facts: { isInFight: false, isPaid: false, isCounted: false },
            is: null,
        },
        {
            case: "before the character's place arrives",
            facts: { isInFight: null, isPaid: true, isCounted: true },
            is: null,
        },
        {
            case: "in the fight, uncounted",
            facts: { isInFight: true, isPaid: true, isCounted: false },
            is: true,
        },
        {
            case: "counted beyond the dark",
            facts: { isInFight: false, isPaid: true, isCounted: true },
            is: true,
        },
        {
            case: "beyond the dark, uncounted",
            facts: { isInFight: false, isPaid: true, isCounted: false },
            is: false,
        },
    ])("$case: $is", ({ facts, is }) => {
        expect(readPineDefender(facts)).toBe(is);
    });
});
