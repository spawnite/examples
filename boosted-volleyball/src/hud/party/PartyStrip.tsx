import { Button, ButtonVariant, Text, useSpeaking } from "@spawnite/engine";
import { useRef } from "react";
import { cardWords } from "../../lobby/homeContent";
import { canOpenMemberCard } from "../../lobby/memberCard";
import { partyWords } from "../../lobby/menuContent";
import { usePartyRole } from "../../lobby/partyRole";
import type { HomeMember, HomeModel } from "../../lobby/useHome";
import { homeStage } from "../../views/lobby/lobbyStage";
import { withModifiers } from "../home/modifiers";
import { PressGlyph } from "../kit/glyphs";
import { QuietButton } from "../kit/menu";
import { Crown } from "./MemberPlate";
import { useMemberCard } from "./memberCardStore";
import { partyPress } from "./partyFocus";

//  The party at the bottom right of the home: how full it is, each member
//  as a small mark, and Friends, the app's sheet of friends and invites.
//  It holds the party where a friend's car is off the sand, and a mark
//  opens the member's card, as the tag does. A player alone sees Friends
//  alone, so the way to friends never leaves the home.

/** The most a party holds: the stage's four spots. */
const partyMost = homeStage.lineups.length;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** A name's first character as a reader sees it, a flag or an emoji
 *  with a skin tone whole. */
function readInitial(name: string): string {
    const first = graphemes.segment(name)[Symbol.iterator]().next();
    return first.done ? "" : first.value.segment.toUpperCase();
}

/** One member's mark: the initial, the crown for the leader, a ring while
 *  they speak, faded while their seat waits for a reconnect or they are
 *  in another room. */
function MemberMark({ member }: { member: HomeMember }) {
    const isSpeaking = useSpeaking(member.player);
    const isOpen = useMemberCard((state) => state.openId === member.id);
    const role = usePartyRole();
    const markRef = useRef<HTMLButtonElement>(null);
    const name = member.card.name;
    const className = withModifiers("ss-party-mark", {
        you: member.isYou,
        speaking: isSpeaking,
        away: member.card.isAway || member.isAbsent === true,
    });
    const face = (
        <>
            <Text className="ss-party-initial" aria-hidden>
                {readInitial(name)}
            </Text>
            {member.plate.isLeader ? <Crown /> : null}
        </>
    );
    //  The card stands by the member's tag: a member whose tag is not on
    //  the sand yet, such as a car still arriving, or a tag that opens no
    //  card, opens nothing.
    if (
        (member.car === null && !member.isPracticing) ||
        !canOpenMemberCard({ role, isYou: member.isYou })
    )
        return (
            <Text className={className} aria-label={name}>
                {face}
            </Text>
        );
    return (
        <Button
            ref={markRef}
            variant={ButtonVariant.Plain}
            onPress={() => {
                const store = useMemberCard.getState();
                //  The mark itself, as a pointer press focuses nothing in
                //  some browsers.
                //  The card held the focus, so it comes back to the mark.
                if (isOpen) {
                    store.close();
                    markRef.current?.focus({ preventScroll: true });
                } else store.open(member.id, markRef.current);
            }}
            label={cardWords.open(name)}
            className={className}
        >
            {face}
        </Button>
    );
}

/** The props of the party strip. */
export interface PartyStripProps {
    home: Pick<HomeModel, "members">;
    onFriends: () => void;
}

/** The strip: the party's count and marks in a party of two or more, and
 *  Friends always. */
export function PartyStrip({ home, onFriends }: PartyStripProps) {
    const isParty = home.members.length >= 2;
    return (
        <Text as="div" className="ss-party-strip ss-k">
            <Text className="ss-party-count">
                <PressGlyph
                    code={partyPress.code}
                    pad={partyPress.pad}
                    className="ss-k-cap"
                />
                {isParty
                    ? partyWords.count(home.members.length, partyMost)
                    : null}
            </Text>
            {isParty ? (
                <Text as="div" className="ss-party-marks">
                    {home.members.map((member) => (
                        <MemberMark key={member.id} member={member} />
                    ))}
                </Text>
            ) : null}
            <QuietButton
                label={partyWords.friends}
                isCompact
                onPress={onFriends}
                className="ss-party-friends"
            />
        </Text>
    );
}
