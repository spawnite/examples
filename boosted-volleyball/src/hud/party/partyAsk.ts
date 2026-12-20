import { useEffect, useId } from "react";
import { create } from "zustand";
import { LobbyRefusal } from "../../lobby/lobby";
import { menuWords } from "../../lobby/menuContent";
import { privateWords } from "../../lobby/homeContent";
import {
    canLeaveParty,
    canRemove,
    type PartyRole,
} from "../../lobby/partyRole";
import type { MenuScreen } from "../../lobby/useLobbyMenu";

//  The page's one party ask: Leave party or Remove, each one confirmation
//  before an act the player cannot take back. One store holds the open ask
//  and, apart from it, the press on its way, and `readShownPartyAsk` alone
//  decides whether an ask draws, so no mount order, remount or screen
//  change shows an ask on a screen it was not opened on, and two never
//  show at once. No ask opens over another of the game's dialogs, such as
//  the leader's End match ask on the setup or the results. The page's own
//  state, which the room never sees.

/** Which party ask. */
export enum PartyAskKind {
    /** A player's way out of the party, to their own lobby. */
    LeaveParty = "leave-party",
    /** The leader's removal of one member. */
    Remove = "remove",
}

/** What says which screen of the lobby the page shows. */
export interface AskScreenFacts {
    screen: MenuScreen;
    isMatchOver: boolean;
    /** The private match's contest, which a Rematch or a Start moves on;
     *  null with no private match. */
    contestEpoch: number | null;
    /** The page's party; null with none. */
    partyId: string | null;
}

/** The key of the screen an ask belongs to: an ask draws only while it
 *  holds, so a Rematch, Back to lobby, a Start, a match found's move or
 *  another party closes it. */
export function readAskScreen({
    screen,
    isMatchOver,
    contestEpoch,
    partyId,
}: AskScreenFacts): string {
    return [
        screen,
        isMatchOver ? "over" : "on",
        contestEpoch ?? "none",
        partyId ?? "none",
    ].join(":");
}

/** The page as the asks read it now, which the host publishes. */
export interface PartyAskContext {
    /** From `readAskScreen`. */
    screen: string;
    role: PartyRole;
    /** The page's player's id; null with none. */
    playerId: string | null;
    /** The party's members, connected or held. */
    memberIds: readonly string[];
}

/** The ask a player opened. */
export interface OpenPartyAsk {
    kind: PartyAskKind;
    /** Remove's member; null for the other asks. */
    targetId: string | null;
    /** The name Remove's ask repeats; null for the other asks. */
    targetName: string | null;
    /** The screen it was opened on, from `readAskScreen`. */
    screen: string;
    /** Counts the openings, so an answer to an earlier one says nothing
     *  in a later ask. */
    opening: number;
    /** Why the press did not go, under the question. */
    line: string | null;
}

/** A press on its way: no second one goes until the answer, whether or
 *  not its ask still shows. */
export interface PartyAskLock {
    kind: PartyAskKind;
    opening: number;
}

/** What `readShownPartyAsk` reads. */
export interface ShownPartyAskOptions {
    open: OpenPartyAsk | null;
    lock: PartyAskLock | null;
    /** Null while no host draws asks. */
    context: PartyAskContext | null;
}

/** The ask to draw, as `readShownPartyAsk` gives it. */
export interface ShownPartyAsk extends Pick<
    OpenPartyAsk,
    "kind" | "targetId" | "targetName" | "opening"
> {
    /** A press is on its way: every press waits for its answer. */
    isPending: boolean;
    line: string | null;
}

/** Whether `kind` is offered to the page as it stands. */
function isAskOffered(
    open: Pick<OpenPartyAsk, "kind" | "targetId">,
    context: PartyAskContext,
): boolean {
    switch (open.kind) {
        case PartyAskKind.LeaveParty:
            return canLeaveParty(context.role);
        case PartyAskKind.Remove:
            return (
                open.targetId !== null &&
                context.memberIds.includes(open.targetId) &&
                canRemove({
                    role: context.role,
                    playerId: context.playerId,
                    targetId: open.targetId,
                })
            );
    }
}

/** The one ask the page draws, or null: the open ask, while a host draws
 *  asks, the screen it was opened on still shows and the page is still
 *  offered it. */
export function readShownPartyAsk({
    open,
    lock,
    context,
}: ShownPartyAskOptions): ShownPartyAsk | null {
    if (open === null || context === null) return null;
    if (open.screen !== context.screen || !isAskOffered(open, context))
        return null;
    const isLeaving =
        lock?.kind === PartyAskKind.LeaveParty &&
        open.kind === PartyAskKind.LeaveParty;
    return {
        kind: open.kind,
        targetId: open.targetId,
        targetName: open.targetName,
        opening: open.opening,
        isPending: lock !== null,
        line: isLeaving ? privateWords.leavingParty : open.line,
    };
}

/** How a confirmed press ended. */
export enum AskOutcome {
    /** The page leaves: the press stays locked until it goes. */
    Going = "going",
    /** It went through: the ask closes. */
    Done = "done",
    /** It did not go: the ask stays with the reason. */
    Refused = "refused",
}

/** What a confirmed press answered: its outcome, with the reason where it
 *  was refused. */
export interface AskAnswer {
    outcome: AskOutcome;
    line?: string | null;
}

/** A found match holds the party. Other refusals follow a roster change. */
export function describePartyRefusal(reason: string | undefined): string {
    return reason === LobbyRefusal.Busy
        ? menuWords.partyBusy
        : menuWords.partyRefused;
}

/** What `open` takes: the ask, and Remove's member. */
export interface PartyAskOpening {
    kind: PartyAskKind;
    targetId?: string;
    targetName?: string;
}

interface PartyAskStore {
    open: OpenPartyAsk | null;
    lock: PartyAskLock | null;
    context: PartyAskContext | null;
    /** The openings so far. */
    openings: number;
    /** The game's other dialogs open now, each by its own id. */
    dialogs: readonly string[];
    /** Opens an ask on the screen the host last published, where none
     *  shows, no other dialog of the game is open and the page is offered
     *  it. */
    openAsk: (opening: PartyAskOpening) => void;
    /** Marks dialog `id` open or closed. */
    setDialog: (id: string, isOpen: boolean) => void;
    /** Stay on the dialog of `opening`: closes the shown ask where it is
     *  that opening, unless a press is on its way. */
    stay: (opening: number) => void;
    /** Leave on the dialog of `opening`: where the shown ask is that
     *  opening, sends its press once with `go`, which the store hands the
     *  ask shown at the press, and locks every press until the answer. A
     *  press from an earlier opening's dialog does nothing. */
    confirm: (
        opening: number,
        go: (shown: ShownPartyAsk) => Promise<AskAnswer>,
    ) => void;
    /** The host's view of the page, or null as it unmounts, which also
     *  drops the open ask (never the lock): an ask never outlives its
     *  host, so a remount on any screen shows none. */
    publish: (context: PartyAskContext | null) => void;
}

export const usePartyAsk = create<PartyAskStore>()((set, get) => ({
    open: null,
    lock: null,
    context: null,
    openings: 0,
    dialogs: [],
    openAsk: ({ kind, targetId = null, targetName = null }) => {
        const { open, lock, context, openings, dialogs } = get();
        if (
            context === null ||
            dialogs.length > 0 ||
            readShownPartyAsk({ open, lock, context })
        )
            return;
        const next: OpenPartyAsk = {
            kind,
            targetId,
            targetName,
            screen: context.screen,
            opening: openings + 1,
            line: null,
        };
        if (!readShownPartyAsk({ open: next, lock, context })) return;
        set({ open: next, openings: next.opening });
    },
    setDialog: (id, isOpen) =>
        set((now) => ({
            dialogs: isOpen
                ? [...now.dialogs.filter((open) => open !== id), id]
                : now.dialogs.filter((open) => open !== id),
        })),
    stay: (opening) => {
        const { open, lock } = get();
        if (lock === null && open?.opening === opening) set({ open: null });
    },
    confirm: (opening, go) => {
        const { open, lock, context } = get();
        const shown = readShownPartyAsk({ open, lock, context });
        if (!shown || shown.isPending || shown.opening !== opening) return;
        const sent: PartyAskLock = {
            kind: shown.kind,
            opening: shown.opening,
        };
        set({ lock: sent });
        void go(shown).then(({ outcome, line = null }) => {
            if (outcome === AskOutcome.Going) return;
            set((now) => {
                const isSame = now.open?.opening === sent.opening;
                return {
                    lock: now.lock === sent ? null : now.lock,
                    open:
                        !isSame || now.open === null
                            ? now.open
                            : outcome === AskOutcome.Done
                              ? null
                              : { ...now.open, line },
                };
            });
        });
    },
    publish: (context) =>
        set((now) => {
            if (context === null) return { context, open: null };
            //  An ask the page no longer shows goes, so it never comes
            //  back when its screen or role does.
            const isShown = readShownPartyAsk({
                open: now.open,
                lock: now.lock,
                context,
            });
            return { context, open: isShown ? now.open : null };
        }),
}));

/** Whether a party ask shows now, read outside React, such as by a key
 *  handler that must leave the keys to it wherever the focus went. */
export function isPartyAskShown(): boolean {
    const { open, lock, context } = usePartyAsk.getState();
    return readShownPartyAsk({ open, lock, context }) !== null;
}

/** Keeps every party ask shut while a dialog of the game's own, other
 *  than the party's ask, is open: `isOpen` as the dialog draws it.
 *  ponytail: the game keeps its own list of open dialogs, since the
 *  engine's modal stack has no public read; a public read of whether a
 *  modal is open would replace the list. */
export function useHoldsPartyAsks(isOpen: boolean) {
    const id = useId();
    const setDialog = usePartyAsk((ask) => ask.setDialog);
    useEffect(() => {
        if (!isOpen) return;
        setDialog(id, true);
        return () => setDialog(id, false);
    }, [id, isOpen, setDialog]);
}
