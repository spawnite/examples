import {
    takeInput,
    Text,
    usePlayerVoice,
    WorldRequestOutcome,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { cardWords, privateWords } from "../../lobby/homeContent";
import { readAppAnswer } from "../../lobby/invite";
import {
    MemberCardAction,
    readMemberCardActions,
} from "../../lobby/memberCard";
import { usePartyRole } from "../../lobby/partyRole";
import type { HomeMember } from "../../lobby/useHome";
import { MenuRow } from "../kit/menu";
import { EmblemSize } from "../rank/emblemTier";
import { RankEmblem } from "../rank/RankEmblem";
import { PartyAskKind, usePartyAsk } from "./partyAsk";
import { Crown } from "./MemberPlate";
import { openProfile, useMakeLeader } from "./partyVerbs";
import { useIsLinked } from "./useIsLinked";

//  A party member's card, by the member's plate on the home: the name,
//  the leader's crown, the tier and what the member is doing, then what
//  this page's player may do to them. It holds the pad's focus while it
//  shows, and Back, a press outside it or Close puts it away.

/** The props of a member's card. */
export interface MemberCardProps {
    member: HomeMember;
    /** Puts the card away; `isReturning` gives the focus back to the
     *  plate, as Back and Close do. */
    onClose: (isReturning: boolean) => void;
    /** The plate that opened it, which a press on does not count as
     *  outside the card. */
    plateRef: RefObject<HTMLElement | null>;
}

/** The arrows walk the card's rows, wrapping at either end. */
function stepRows(root: HTMLElement, step: 1 | -1) {
    const buttons = [...root.querySelectorAll("button")].filter(
        (button) => !button.disabled,
    );
    const at = buttons.findIndex((button) => button === document.activeElement);
    //  From no row, Down takes the first and Up the last.
    const from = at === -1 ? (step > 0 ? -1 : 0) : at;
    const next =
        buttons[(from + step + buttons.length) % buttons.length] ?? buttons[0];
    next?.focus({ preventScroll: true });
}

/** `member`'s card. */
export function MemberCard({ member, onClose, plateRef }: MemberCardProps) {
    const { card, plate } = member;
    const role = usePartyRole();
    const isLinked = useIsLinked();
    const voice = usePlayerVoice(member.player);
    //  Mute shows where voice reaches the page from this member, or once
    //  muted, as only Settings takes a mute back. The voice channels
    //  outside the app read as on with no voice at all, so they cannot
    //  say it.
    const isVoiceOn = voice.isHeard || voice.isMuted;
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const makeLeader = useMakeLeader();
    const [notice, setNotice] = useState<string | null>(null);
    //  This card's own class, which the engine's Text carries where a ref
    //  cannot go.
    const rootClass = `ss-member-card-${useId().replace(/[^\w-]/g, "")}`;
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    const actions = readMemberCardActions({
        role,
        isYou: member.isYou,
        isLinked,
        isVoiceOn,
        isAway: card.isAway,
    });

    //  The pad's focus stays in the card, and Back closes it.
    useEffect(() => {
        const root = document.querySelector<HTMLElement>(`.${rootClass}`);
        if (!root) return;
        root.querySelector("button")?.focus({ preventScroll: true });
        const release = takeInput({
            root,
            onCancel: () => closeRef.current(true),
            onKey: (event) => {
                if (event.type !== "keydown") return false;
                if (event.code === "ArrowDown") stepRows(root, 1);
                else if (event.code === "ArrowUp") stepRows(root, -1);
                else return false;
                return true;
            },
        });
        //  A press anywhere but the card, its plate and the strip's mark
        //  buttons puts it away, and the focus goes where the press goes. A
        //  mark decides by its own press, so a second press puts the card
        //  away; a mark drawn as text opens nothing, so it is outside.
        const pressOutside = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Element)) return;
            if (
                root.contains(target) ||
                plateRef.current?.contains(target) ||
                target.closest("button.ss-party-mark") !== null
            )
                return;
            closeRef.current(false);
        };
        document.addEventListener("pointerdown", pressOutside, true);
        return () => {
            release();
            document.removeEventListener("pointerdown", pressOutside, true);
        };
    }, [plateRef, rootClass]);

    //  The app's sheet or confirm shows over the game. Where it did what
    //  was asked, the card goes and the focus waits on the plate for the
    //  sheet to close. A cancel in the app leaves the card as it was.
    const answerApp = (answer: WorldRequestResult, failed: string) => {
        if (answer.outcome === WorldRequestOutcome.Done) closeRef.current(true);
        else
            setNotice(
                readAppAnswer(answer, { byPress: cardWords.byPress, failed }),
            );
    };
    const press = (action: MemberCardAction) => {
        switch (action) {
            case MemberCardAction.ViewProfile:
                void openProfile(member.id).then(
                    (answer) => answerApp(answer, cardWords.profileFailed),
                    () => setNotice(cardWords.profileFailed),
                );
                return;
            case MemberCardAction.MakeLeader:
                void makeLeader(member.id).then(
                    (answer) => answerApp(answer, cardWords.leaderFailed),
                    () => setNotice(cardWords.leaderFailed),
                );
                return;
            case MemberCardAction.Remove:
                onClose(true);
                openAsk({
                    kind: PartyAskKind.Remove,
                    targetId: member.id,
                    targetName: card.name,
                });
                return;
            case MemberCardAction.LeaveParty:
                onClose(true);
                openAsk({ kind: PartyAskKind.LeaveParty });
                return;
            case MemberCardAction.Mute:
                voice.mute();
                return;
        }
    };

    const line = [member.isYou ? cardWords.you : card.tier, card.state]
        .filter((part) => part !== null)
        .join(" · ");
    return (
        <Text
            as="section"
            aria-label={card.name}
            className={`ss-member-card ${rootClass} ss-k ss-k-plate`}
        >
            <Text className="ss-member-card-name">
                {plate.isLeader ? <Crown /> : null}
                <Text className="ss-plate-name-text">{card.name}</Text>
            </Text>
            <Text className="ss-member-card-line">
                {card.emblem && !member.isYou ? (
                    <RankEmblem
                        tier={card.emblem}
                        size={EmblemSize.Small}
                        className="ss-plate-emblem"
                    />
                ) : null}
                {line}
            </Text>
            {notice ? (
                <Text as="p" className="ss-member-card-notice">
                    {notice}
                </Text>
            ) : null}
            <Text as="div" className="ss-member-card-rows">
                {actions.map((action) =>
                    action === MemberCardAction.Mute && voice.isMuted ? (
                        <MenuRow
                            key={action}
                            title={cardWords.muted}
                            line={cardWords.mutedLine}
                            isLocked
                            onPress={() => undefined}
                        />
                    ) : (
                        <MenuRow
                            key={action}
                            title={readActionTitle(action)}
                            className={
                                action === MemberCardAction.Remove ||
                                action === MemberCardAction.LeaveParty
                                    ? "ss-member-card-fault"
                                    : undefined
                            }
                            onPress={() => press(action)}
                        />
                    ),
                )}
                <MenuRow
                    title={cardWords.close}
                    className="ss-member-card-close"
                    onPress={() => onClose(true)}
                />
            </Text>
        </Text>
    );
}

/** A row's words. */
function readActionTitle(action: MemberCardAction): string {
    switch (action) {
        case MemberCardAction.ViewProfile:
            return cardWords.viewProfile;
        case MemberCardAction.MakeLeader:
            return cardWords.makeLeader;
        case MemberCardAction.Remove:
            return cardWords.remove;
        case MemberCardAction.Mute:
            return cardWords.mute;
        case MemberCardAction.LeaveParty:
            return privateWords.leaveParty;
    }
}
