import {
    Hud,
    PlayerTrait,
    Text,
    usePlayer,
    useQueryFirst,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    isPlayer,
    readPartyId,
    readPlayerId,
    readTrait,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { menuWords, partyWords } from "../../lobby/menuContent";
import {
    readLeadChange,
    useLeadNow,
    type LeadSeen,
} from "../../lobby/partyRole";
import { MatchRoomTrait } from "../../lobby/matchRoomRecord";
import { useLobbyParty } from "../../lobby/party";
import {
    readPartyNotices,
    type PartyNoticeNow,
    type PartyNoticeSeen,
} from "../../lobby/partyNotice";
import { Toasts, useToasts, type ToastsProps } from "../home/Toasts";
import { useCornerRowStyle } from "../home/useCornerRowEnd";

/** The line for a lead that passed to `passedTo`, null for none: the new
 *  leader, `isYou`, hears that they lead, and the others who leads. */
export function readLeadNoticeLine(
    passedTo: string | null,
    isYou: boolean,
    isMatchRoom = false,
): string | null {
    //  A queue match room's lead is the match group's, not the lobby's.
    if (passedTo === null || isMatchRoom) return null;
    return isYou ? menuWords.leadPassedToYou : partyWords.leads(passedTo);
}

/** Everyone the page has seen in its party since it opened. Page state
 *  that outlives a room change, so the party's return from a match says
 *  nothing. */
let knownMembers: ReadonlySet<string> = new Set();

/** The party's members as one value that changes when any joins, leaves
 *  or gets a name: a line of id and name each. */
function readMemberLines(members: readonly PlayerEntity[]) {
    return members
        .map(
            (player) =>
                `${readPlayerId(player)}\t${readTrait(player, PlayerTrait)?.name ?? ""}`,
        )
        .join("\n");
}

/** The page's party as the notices read it. */
function usePartyNoticeNow(): PartyNoticeNow {
    const world = useWorld();
    const me = usePlayer();
    const party = useLobbyParty();
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    const isMatchRoom = room !== undefined && !room.isInPlace;
    //  A match room says nothing, so it reads nothing either.
    const members = useMemo(
        () => (isMatchRoom ? [] : (party?.members ?? [])),
        [party, isMatchRoom],
    );
    const lines = useWorldRead(
        useCallback(() => readMemberLines(members), [members]),
    );
    const memberIds = party?.memberIds.join("\n") ?? "";
    const partyId = party ? readPartyId(world, party.party) : null;
    const youId = me && isPlayer(me) ? readPlayerId(me) : null;
    return useMemo(() => {
        const names = new Map(
            lines === ""
                ? []
                : lines.split("\n").map((line) => {
                      const [id = "", name = ""] = line.split("\t");
                      return [id, name] as const;
                  }),
        );
        return {
            partyId,
            youId,
            isMatchRoom,
            //  Held seats are members too; a member with no name yet
            //  waits for one.
            members: (memberIds === "" ? [] : memberIds.split("\n")).map(
                (id) => ({ id, name: names.get(id) || null }),
            ),
        };
    }, [lines, memberIds, partyId, youId, isMatchRoom]);
}

/** The party's notices on every screen of the lobby: who joined, who
 *  left and who leads now, each once. None at the page's first sight of
 *  its party. */
export function LeadNotice() {
    const now = useLeadNow();
    const party = usePartyNoticeNow();
    const toasts = useToasts();
    const seenRef = useRef<LeadSeen | null>(null);
    const partySeenRef = useRef<PartyNoticeSeen | null>(null);
    const { partyId, leaderId, leaderName, isYou } = now;
    //  First, so a leader's leave reads before who leads now.
    useEffect(() => {
        const notices = readPartyNotices({
            seen: partySeenRef.current,
            now: party,
            known: knownMembers,
        });
        partySeenRef.current = notices.seen;
        knownMembers = notices.known;
        for (const line of notices.lines) toasts.show(line);
    }, [party, toasts]);
    useEffect(() => {
        const change = readLeadChange(seenRef.current, {
            partyId,
            leaderId,
            leaderName,
        });
        seenRef.current = change.seen;
        const line = readLeadNoticeLine(
            change.passedTo,
            isYou,
            party.isMatchRoom,
        );
        if (line !== null) toasts.show(line);
    }, [partyId, leaderId, leaderName, isYou, party.isMatchRoom, toasts]);
    return toasts.list.length > 0 ? <LeadToasts toasts={toasts.list} /> : null;
}

/** Measure the corner only while a notice is on screen. */
function LeadToasts({ toasts }: ToastsProps) {
    const cornerStyle = useCornerRowStyle();
    return (
        <Hud>
            <Text as="div" className="ss-home" style={cornerStyle}>
                <Toasts toasts={toasts} className="is-lead" />
            </Text>
        </Hud>
    );
}
