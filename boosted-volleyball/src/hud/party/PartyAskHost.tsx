import {
    LeaveToHomeResult,
    usePlayer,
    usePrivateRoom,
    useQueryFirst,
    type World,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import {
    CommandStatus,
    isPlayer,
    readPartyId,
    readPartyMemberIds,
    readPlayerId,
    readPlayers,
    sendCommand,
} from "@spawnite/engine/core";
import { useParty } from "@spawnite/engine/parties";
import { useEffect } from "react";
import { MenuScreen } from "../../lobby/useLobbyMenu";
import { describeLeavePartyStay, privateWords } from "../../lobby/homeContent";
import { lobbies, LobbyRefusal } from "../../lobby/lobby";
import { PrivateMatchTrait } from "../../lobby/matchRoomRecord";
import { menuWords } from "../../lobby/menuContent";
import { leaveParty } from "../../lobby/party";
import { usePartyRole } from "../../lobby/partyRole";
import { LeaveAsk, type LeaveAskProps } from "../private/LeaveAsk";
import {
    AskOutcome,
    describePartyRefusal,
    PartyAskKind,
    readAskScreen,
    readShownPartyAsk,
    usePartyAsk,
    type AskAnswer,
    type PartyAskContext,
    type ShownPartyAsk,
} from "./partyAsk";
import { useIsLinked } from "./useIsLinked";

/** The props of `PartyAskHost`. */
export interface PartyAskHostProps {
    /** The lobby's screen, as its menu reads it. */
    screen: MenuScreen;
    isMatchOver: boolean;
}

/** How long a refused ask stays over a running match, its reason read,
 *  before it closes and hands the player back to the match. */
export const refusedAskSeconds = 3;

/** Whether `screen` is a match that plays on behind an ask. */
function isMatchRunning(screen: MenuScreen, isMatchOver: boolean): boolean {
    return (
        !isMatchOver &&
        (screen === MenuScreen.None || screen === MenuScreen.Assembling)
    );
}

/** A party command's answer as an ask's. */
function answerCommand(answer: {
    status: CommandStatus;
    reason?: string;
}): AskAnswer {
    return answer.status === CommandStatus.Accepted
        ? { outcome: AskOutcome.Done }
        : {
              outcome: AskOutcome.Refused,
              line: describePartyRefusal(answer.reason),
          };
}

/** Only a private room sends a removed member to their own lobby. */
function readAskWords(
    shown: ShownPartyAsk,
    isPrivateRoom: boolean,
): Pick<LeaveAskProps, "title" | "leaveLabel" | "detail"> {
    switch (shown.kind) {
        case PartyAskKind.LeaveParty:
            return {
                title: privateWords.leavePartyAsk,
                leaveLabel: privateWords.leaveParty,
                detail: privateWords.leavePartyDetail,
            };
        case PartyAskKind.Remove:
            return {
                title: menuWords.removeAsk(shown.targetName ?? ""),
                leaveLabel: menuWords.remove,
                detail: isPrivateRoom
                    ? menuWords.removeDetail(shown.targetName ?? "")
                    : undefined,
            };
    }
}

/** Sends the press of `shown`, the ask the store shows at the press. */
function sendPartyAsk(world: World, shown: ShownPartyAsk): Promise<AskAnswer> {
    switch (shown.kind) {
        case PartyAskKind.LeaveParty:
            return leaveParty().then((result) =>
                result === LeaveToHomeResult.Leaving
                    ? { outcome: AskOutcome.Going }
                    : {
                          outcome: AskOutcome.Refused,
                          line: describeLeavePartyStay(result),
                      },
            );
        case PartyAskKind.Remove: {
            //  The member's seat as it stands at the press, so a
            //  replaced connection's new seat is the one removed.
            const player = readPlayers(world).find(
                (seat) => readPlayerId(seat) === shown.targetId,
            );
            return player
                ? sendCommand(world, lobbies.commands.removePartyMember, {
                      player,
                  }).then(answerCommand)
                : Promise.resolve(
                      answerCommand({
                          status: CommandStatus.Refused,
                          reason: LobbyRefusal.NotPartyMember,
                      }),
                  );
        }
    }
}

/** The page's one party ask, drawn under the lobby's menu on every screen
 *  of the lobby: it publishes the page as the asks read it, and draws the
 *  ask `readShownPartyAsk` gives for the page as it renders. */
export function PartyAskHost({ screen, isMatchOver }: PartyAskHostProps) {
    const world = useWorld();
    const me = usePlayer();
    const party = useParty();
    const role = usePartyRole();
    const isLinked = useIsLinked();
    const isPrivateRoom = usePrivateRoom() !== null;
    const contestEpoch =
        useTrait(useQueryFirst(PrivateMatchTrait), PrivateMatchTrait)
            ?.contestEpoch ?? null;
    const playerId = me && isPlayer(me) ? readPlayerId(me) : null;
    const memberIds = party ? readPartyMemberIds(world, party.party) : [];
    const memberKey = memberIds.join("\n");
    const context: PartyAskContext = {
        screen: readAskScreen({
            screen,
            isMatchOver,
            contestEpoch,
            partyId: party ? readPartyId(world, party.party) : null,
        }),
        role,
        playerId,
        memberIds,
    };
    const { open, lock, publish, stay, confirm } = usePartyAsk();
    useEffect(() => {
        publish(
            isLinked
                ? {
                      screen: context.screen,
                      role,
                      playerId,
                      memberIds: memberKey === "" ? [] : memberKey.split("\n"),
                  }
                : null,
        );
    }, [publish, isLinked, context.screen, role, playerId, memberKey]);
    useEffect(() => () => publish(null), [publish]);
    //  Read against the page as it renders, so a screen that just changed
    //  draws no ask for even one frame.
    const shown = isLinked ? readShownPartyAsk({ open, lock, context }) : null;
    //  A refusal over a running match closes once read, as the match
    //  plays on behind it. On the lobby's screens it stays for a retry.
    const refusedOver =
        shown !== null &&
        !shown.isPending &&
        shown.line !== null &&
        isMatchRunning(screen, isMatchOver)
            ? shown.opening
            : null;
    useEffect(() => {
        if (refusedOver === null) return;
        const timer = setTimeout(
            () => stay(refusedOver),
            refusedAskSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [refusedOver, stay]);
    if (shown === null) return null;
    return (
        <LeaveAsk
            key={shown.opening}
            isOpen
            isPartyAsk
            isPending={shown.isPending}
            line={shown.line}
            {...readAskWords(shown, isPrivateRoom)}
            onLeave={() =>
                confirm(shown.opening, (asked) => sendPartyAsk(world, asked))
            }
            onStay={() => stay(shown.opening)}
        />
    );
}
