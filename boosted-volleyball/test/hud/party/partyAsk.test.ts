import { afterEach, describe, expect, it, vi } from "vitest";
import { privateWords } from "../../../src/lobby/homeContent";
import { PartyRole } from "../../../src/lobby/partyRole";
import { MenuScreen } from "../../../src/lobby/useLobbyMenu";

vi.mock("../../../src/lobby/party", () => ({ leaveParty: vi.fn() }));

const {
    AskOutcome,
    PartyAskKind,
    readAskScreen,
    readShownPartyAsk,
    usePartyAsk,
} = await import("../../../src/hud/party/partyAsk");
type PartyAskContext =
    import("../../../src/hud/party/partyAsk").PartyAskContext;
type OpenPartyAsk = import("../../../src/hud/party/partyAsk").OpenPartyAsk;
type AskAnswer = import("../../../src/hud/party/partyAsk").AskAnswer;
type ShownPartyAsk = import("../../../src/hud/party/partyAsk").ShownPartyAsk;

const member: PartyAskContext = {
    screen: "setup",
    role: PartyRole.Member,
    playerId: "me",
    memberIds: ["ada", "me", "bo"],
};
const leader: PartyAskContext = {
    ...member,
    role: PartyRole.Leader,
};

function opened(
    kind: OpenPartyAsk["kind"],
    change: Partial<OpenPartyAsk> = {},
): OpenPartyAsk {
    return {
        kind,
        targetId: null,
        targetName: null,
        screen: "setup",
        opening: 1,
        line: null,
        ...change,
    };
}

/** The leader's Remove of Bo, as the store opens it. */
const removeBo = {
    kind: PartyAskKind.Remove,
    targetId: "bo",
    targetName: "Bo",
} as const;

/** A press whose answer the test hands back when it chooses. */
function heldPress() {
    const calls: ((answer: AskAnswer) => void)[] = [];
    return {
        calls,
        go: vi.fn(
            (_shown: ShownPartyAsk) =>
                new Promise<AskAnswer>((resolve) => calls.push(resolve)),
        ),
    };
}

/** Lets an answer handed back reach the store. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    usePartyAsk.setState({
        open: null,
        lock: null,
        context: null,
        dialogs: [],
    });
});

describe("readAskScreen", () => {
    const home = {
        screen: MenuScreen.Menu,
        isMatchOver: false,
        contestEpoch: null,
        partyId: "p1",
    };
    const results = {
        screen: MenuScreen.None,
        isMatchOver: true,
        contestEpoch: 1,
        partyId: "p1",
    };
    const setup = {
        screen: MenuScreen.PrivateSetup,
        isMatchOver: false,
        contestEpoch: 1,
        partyId: "p1",
    };
    it.each([
        [
            "the results, on a Rematch",
            results,
            { ...results, isMatchOver: false, contestEpoch: 2 },
        ],
        ["the results, on Back to lobby", results, setup],
        [
            "the setup, on Start",
            setup,
            { ...setup, screen: MenuScreen.None, contestEpoch: 2 },
        ],
        ["the home, on Private match", home, { ...setup, contestEpoch: 0 }],
        [
            "the home, on the move to a found match",
            home,
            { ...home, screen: MenuScreen.Assembling },
        ],
        [
            "the results of a queue's match, on the way home",
            { ...results, contestEpoch: null },
            { ...home, screen: MenuScreen.GoingHome },
        ],
        [
            "the home, on joining another party",
            home,
            { ...home, partyId: "p2" },
        ],
    ])("ends the screen of %s", (_, before, after) => {
        expect(readAskScreen(after)).not.toBe(readAskScreen(before));
    });

    it.each([
        ["the home, as a search starts or is cancelled", home],
        //  A found match shows on the strip, and the lobby's screen holds
        //  until the move, so a member may still leave the party.
        ["the home, as a match is found and before the move", home],
        ["the results, as the lead passes between others", results],
    ])("keeps the screen of %s", (_, facts) => {
        expect(readAskScreen({ ...facts })).toBe(readAskScreen(facts));
    });
});

describe("readShownPartyAsk", () => {
    it.each([
        ["no ask is open", null, member, false],
        ["no host draws asks", opened(PartyAskKind.LeaveParty), null, false],
        [
            "its screen still shows, for a member",
            opened(PartyAskKind.LeaveParty),
            member,
            true,
        ],
        [
            "its screen ended",
            opened(PartyAskKind.LeaveParty),
            { ...member, screen: "results" },
            false,
        ],
        [
            "its member took the lead",
            opened(PartyAskKind.LeaveParty),
            leader,
            true,
        ],
        [
            "its member was removed",
            opened(PartyAskKind.LeaveParty),
            { ...member, role: PartyRole.None },
            false,
        ],
        [
            "the lead passed between others",
            opened(PartyAskKind.LeaveParty),
            { ...member, memberIds: ["ada", "me", "bo", "cy"] },
            true,
        ],
        [
            "Remove, on a member",
            opened(PartyAskKind.Remove, { targetId: "bo" }),
            leader,
            true,
        ],
        [
            "Remove, on a member who left",
            opened(PartyAskKind.Remove, { targetId: "bo" }),
            { ...leader, memberIds: ["ada", "me"] },
            false,
        ],
        [
            "Remove, on the leader's own row",
            opened(PartyAskKind.Remove, { targetId: "me" }),
            leader,
            false,
        ],
        [
            "Remove, after the lead passed",
            opened(PartyAskKind.Remove, { targetId: "bo" }),
            member,
            false,
        ],
    ])("draws where %s: %s", (_, open, context, isShown) => {
        expect(readShownPartyAsk({ open, lock: null, context }) !== null).toBe(
            isShown,
        );
    });

    it("says a departure is on its way, and locks the presses, while one is", () => {
        expect(
            readShownPartyAsk({
                open: opened(PartyAskKind.LeaveParty, { line: "old" }),
                lock: { kind: PartyAskKind.LeaveParty, opening: 1 },
                context: member,
            }),
        ).toMatchObject({ isPending: true, line: privateWords.leavingParty });
    });
});

describe("usePartyAsk", () => {
    const store = () => usePartyAsk.getState();
    const shown = () => readShownPartyAsk(store());
    /** The opening the dialog on screen names. */
    const opening = () => store().open?.opening ?? 0;

    it("opens nothing while no host draws asks", () => {
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        expect(store().open).toBeNull();
    });

    it("opens no ask the page is not offered", () => {
        store().publish(member);
        store().openAsk(removeBo);
        expect(store().open).toBeNull();
    });

    it("holds one ask at a time, as the pad's Start menu over it or a second Remove", () => {
        store().publish(leader);
        store().openAsk(removeBo);
        store().openAsk({
            kind: PartyAskKind.Remove,
            targetId: "ada",
            targetName: "Ada",
        });
        store().openAsk(removeBo);
        expect(shown()).toMatchObject({
            kind: PartyAskKind.Remove,
            targetId: "bo",
            opening: 1,
        });
    });

    it.each([
        ["no other dialog is open", [], [], true],
        ["the setup's End match ask is open", ["end-match"], [], false],
        [
            "the End match ask opened and closed",
            ["end-match"],
            ["end-match"],
            true,
        ],
        [
            "one of two dialogs still open",
            ["end-match", "controls"],
            ["controls"],
            false,
        ],
        [
            "a dialog marked open twice and closed once",
            ["end-match", "end-match"],
            ["end-match"],
            true,
        ],
    ])(
        "opens an ask where %s: %s",
        (_, opens: string[], closes: string[], isOpened) => {
            store().publish(leader);
            for (const id of opens) store().setDialog(id, true);
            for (const id of closes) store().setDialog(id, false);
            store().openAsk(removeBo);
            expect(shown() !== null).toBe(isOpened);
        },
    );

    it("drops an ask whose screen ended, so it never comes back with that screen", () => {
        store().publish(member);
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().publish({ ...member, screen: "match" });
        store().publish(member);
        expect(shown()).toBeNull();
    });

    it("drops the open ask, never the lock, as its host unmounts: a remount on any screen shows none", async () => {
        const press = heldPress();
        store().publish(member);
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().confirm(opening(), press.go);
        store().publish(null);
        store().publish(member);
        expect(shown()).toBeNull();
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().confirm(opening(), press.go);
        expect(press.go).toHaveBeenCalledTimes(1);
        expect(shown()).toMatchObject({
            isPending: true,
            line: privateWords.leavingParty,
        });
        press.calls[0]({ outcome: AskOutcome.Refused, line: "old" });
        await settle();
        //  The answer belongs to the opening before the remount.
        expect(shown()).toMatchObject({ isPending: false, line: null });
    });

    it("sends once and holds Stay while the answer is on its way", async () => {
        const press = heldPress();
        store().publish(leader);
        store().openAsk(removeBo);
        store().confirm(opening(), press.go);
        store().confirm(opening(), press.go);
        store().stay(opening());
        expect(press.go).toHaveBeenCalledTimes(1);
        expect(shown()).toMatchObject({ isPending: true, line: null });
        press.calls[0]({ outcome: AskOutcome.Refused, line: "busy" });
        await settle();
        expect(shown()).toMatchObject({ isPending: false, line: "busy" });
        store().stay(opening());
        expect(shown()).toBeNull();
    });

    it("closes on a press that went through, and keeps the lock on one that leaves the page", async () => {
        const press = heldPress();
        store().publish(leader);
        store().openAsk(removeBo);
        store().confirm(opening(), press.go);
        press.calls[0]({ outcome: AskOutcome.Done });
        await settle();
        expect(shown()).toBeNull();
        store().publish(member);
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().confirm(opening(), press.go);
        press.calls[1]({ outcome: AskOutcome.Going });
        await settle();
        expect(shown()).toMatchObject({ isPending: true });
    });

    it("keeps a sent press's lock through a spell alone, and its answer says nothing in a later ask", async () => {
        const press = heldPress();
        store().publish(member);
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().confirm(opening(), press.go);
        store().publish({
            ...leader,
            role: PartyRole.Alone,
            memberIds: ["me"],
        });
        store().publish(member);
        store().openAsk({ kind: PartyAskKind.LeaveParty });
        store().confirm(opening(), press.go);
        expect(press.go).toHaveBeenCalledTimes(1);
        press.calls[0]({ outcome: AskOutcome.Refused, line: "old" });
        await settle();
        expect(shown()).toMatchObject({ isPending: false, line: null });
    });

    it("hands the press the ask shown at the press, so no earlier ask's press goes", () => {
        const press = heldPress();
        store().publish(leader);
        store().openAsk({
            kind: PartyAskKind.Remove,
            targetId: "bo",
            targetName: "Bo",
        });
        store().publish({ ...leader, memberIds: ["ada", "me", "cy"] });
        store().openAsk({
            kind: PartyAskKind.Remove,
            targetId: "cy",
            targetName: "Cy",
        });
        store().confirm(opening(), press.go);
        expect(press.go).toHaveBeenCalledTimes(1);
        expect(press.go.mock.calls[0][0]).toMatchObject({
            kind: PartyAskKind.Remove,
            targetId: "cy",
        });
    });

    it("takes no press from an earlier opening's dialog, as a stale Leave or Stay", () => {
        const press = heldPress();
        store().publish(leader);
        store().openAsk({
            kind: PartyAskKind.Remove,
            targetId: "bo",
            targetName: "Bo",
        });
        const bo = opening();
        store().publish({ ...leader, memberIds: ["ada", "me", "cy"] });
        store().openAsk({
            kind: PartyAskKind.Remove,
            targetId: "cy",
            targetName: "Cy",
        });
        store().confirm(bo, press.go);
        store().stay(bo);
        expect(press.go).not.toHaveBeenCalled();
        expect(store().lock).toBeNull();
        expect(shown()).toMatchObject({ targetId: "cy" });
        store().confirm(opening(), press.go);
        expect(press.go.mock.calls[0][0]).toMatchObject({ targetId: "cy" });
    });
});
