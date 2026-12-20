// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readCasualMain, readRowLine } from "../../../src/hud/home/ModeColumn";
import { MainState } from "../../../src/hud/kit/menu";
import { modeWords } from "../../../src/lobby/homeContent";
import {
    HomeMode,
    readHomeColumn,
    type HomeFacts,
} from "../../../src/lobby/homeModes";
import { Onboarding } from "../../../src/practice/progress";

// The disabled Quick Play row includes the reason for a wait.
// A search already has a strip so the row stays quiet.

/** A solo leader, connected, idle, the lesson done. */
function facts(change: Partial<HomeFacts> = {}): HomeFacts {
    return {
        partySize: 1,
        isLeader: true,
        leaderName: "Jamie",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: Onboarding.Done,
        ...change,
    };
}

describe("readCasualMain", () => {
    it.each([
        ["an idle leader", facts(), { state: MainState.Ready }],
        [
            "a leader searching Casual",
            facts({ isSearching: true, canCancelSearch: true }),
            { state: MainState.Muted },
        ],
        [
            "a leader searching Ranked",
            facts({
                isSearching: true,
                canCancelSearch: true,
                searchMode: HomeMode.Ranked,
            }),
            { state: MainState.Muted },
        ],
        [
            "a member while the leader searches",
            facts({ isLeader: false, isSearching: true }),
            { state: MainState.Muted },
        ],
        [
            "a member, idle",
            facts({ isLeader: false }),
            { state: MainState.Muted, reason: modeWords.memberLine("Jamie") },
        ],
        [
            "a lost link",
            facts({ isConnected: false }),
            { state: MainState.Muted, reason: modeWords.offline },
        ],
        [
            "a lobby over the queues' cap",
            facts({ partySize: 3 }),
            { state: MainState.Muted, reason: modeWords.partyCap },
        ],
    ])("%s", (_name, state, expected) => {
        expect(readCasualMain(readHomeColumn(state))).toEqual(expected);
    });

    it("explains a closed Casual when there is no search strip", () => {
        const states = [
            facts({ isLeader: false }),
            facts({ isConnected: false }),
            facts({ partySize: 4 }),
            facts({ searchWaitSeconds: 30 }),
            facts({ awayName: "Sam" }),
        ];
        for (const state of states) {
            const main = readCasualMain(readHomeColumn(state));
            expect(main.state).toBe(MainState.Muted);
            expect(main.reason).toBeTruthy();
        }
    });
});

describe("readRowLine", () => {
    /** Each row's line for `state`, by mode, Casual left out. */
    function lines(state: HomeFacts) {
        const column = readHomeColumn(state);
        const casual = readCasualMain(column);
        return Object.fromEntries(
            column.buttons
                .filter((button) => button.mode !== HomeMode.Casual)
                .map((button) => [button.mode, readRowLine(button, casual)]),
        );
    }

    it("gives a row with nothing to say no line, so its title stands at the row's middle", () => {
        const solo = lines(facts());
        expect(solo[HomeMode.Practice]).toBeNull();
        expect(solo[HomeMode.Learn]).toBeNull();
        expect(solo[HomeMode.Private]).toBeNull();
    });

    it("keeps a line only for a fact the title cannot say: a rank, a count, why it is closed", () => {
        const party = lines(facts({ partySize: 2 }));
        expect(party[HomeMode.Practice]).toBeNull();
        expect(party[HomeMode.Learn]).toBeNull();
        expect(party[HomeMode.Ranked]).toBe("Gold II");
        expect(party[HomeMode.Private]).toBeNull();
        //  A member's plate says who picks once, so the rows do not.
        const member = lines(facts({ partySize: 2, isLeader: false }));
        expect(member[HomeMode.Practice]).toBeNull();
        expect(member[HomeMode.Private]).toBeNull();
        expect(
            lines(facts({ isSearching: true, canCancelSearch: true }))[
                HomeMode.Learn
            ],
        ).toBeNull();
    });

    it("says the queues' cap once, as a reason, not again on Ranked", () => {
        const state = facts({ partySize: 3 });
        expect(readCasualMain(readHomeColumn(state)).reason).toBe(
            modeWords.partyCap,
        );
        expect(lines(state)[HomeMode.Ranked]).toBeNull();
    });
});
