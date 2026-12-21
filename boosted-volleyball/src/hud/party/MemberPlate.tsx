import { Button, ButtonVariant, Text, useSpeaking } from "@spawnite/engine";
import { useCallback, useLayoutEffect, useRef } from "react";
import { cardWords } from "../../lobby/homeContent";
import { canOpenMemberCard } from "../../lobby/memberCard";
import { usePartyRole } from "../../lobby/partyRole";
import type { HomeMember } from "../../lobby/useHome";
import { PlateLine } from "../home/PlateLine";
import { withModifiers } from "../home/modifiers";
import { MemberCard } from "./MemberCard";
import { useMemberCard } from "./memberCardStore";
import { restoreStripFocus } from "./partyFocus";

//  A party member's name tag on the home, which a press opens into the
//  member's card: the name, the leader's crown, and one line with the
//  tier and the member's state. A lone player's own tag holds nothing to
//  open, so it is no button.

/** The leader's crown, before the leader's name. */
export function Crown() {
    return (
        <svg
            className="ss-crown"
            role="img"
            aria-label={cardWords.leader}
            viewBox="0 0 20 16"
            fill="currentColor"
        >
            <path d="M0 3l5.8 4L10 0l4.2 7L20 3l-2.4 9H2.4zM3 14h14v2H3z" />
        </svg>
    );
}

/** Three bars that rise while the member speaks: the mark Discord's ring
 *  and Fortnite's speaker icon give, in the plate's ink. */
function SpeakingMark() {
    return (
        <svg
            className="ss-speaking"
            role="img"
            aria-label={cardWords.speaking}
            viewBox="0 0 14 14"
            fill="currentColor"
        >
            <rect
                className="ss-speaking-bar"
                x="1"
                y="5"
                width="3"
                height="4"
                rx="1"
            />
            <rect
                className="ss-speaking-bar"
                x="5.5"
                y="2"
                width="3"
                height="10"
                rx="1"
            />
            <rect
                className="ss-speaking-bar"
                x="10"
                y="4"
                width="3"
                height="6"
                rx="1"
            />
        </svg>
    );
}

/** The tag's face: the name, the crown, the speaking mark and the line.
 *  The engine says nothing speaks while voice is off, so the mark draws
 *  only with voice on. */
function PlateFace({ member }: { member: HomeMember }) {
    const { plate } = member;
    const isSpeaking = useSpeaking(member.player);
    return (
        <Text
            as="div"
            className={withModifiers("ss-plate", {
                you: member.isYou,
                marked: plate.isMarked,
                speaking: isSpeaking,
            })}
        >
            <Text className="ss-plate-name">
                {plate.isLeader ? <Crown /> : null}
                <Text className="ss-plate-name-text">{plate.name}</Text>
                {isSpeaking ? <SpeakingMark /> : null}
            </Text>
            <PlateLine plate={plate} />
        </Text>
    );
}

/** `member`'s tag, and the card it opens. */
export function MemberPlate({ member }: { member: HomeMember }) {
    const role = usePartyRole();
    const isOpen = useMemberCard((state) => state.openId === member.id);
    const plateRef = useRef<HTMLButtonElement>(null);
    const close = useCallback(
        (isReturning: boolean) => {
            //  Another card opened meanwhile keeps its place.
            if (useMemberCard.getState().openId !== member.id) return;
            const { opener } = useMemberCard.getState();
            useMemberCard.getState().close();
            if (!isReturning) return;
            //  Back to what opened it: the strip's mark, or the tag.
            const back = opener?.isConnected ? opener : plateRef.current;
            back?.focus({ preventScroll: true });
        },
        [member.id],
    );
    const canOpen =
        !member.isAbsent && canOpenMemberCard({ role, isYou: member.isYou });
    // The same tag stays on the beach when the last teammate leaves.
    // Release its card even when only the button goes away.
    useLayoutEffect(() => {
        if (!canOpen) return;
        return () => {
            const { openId, opener, close } = useMemberCard.getState();
            if (openId !== member.id) return;
            close();
            if (opener) queueMicrotask(() => restoreStripFocus(opener));
        };
    }, [member.id, canOpen]);
    //  A member in another room has nothing here for the card to act on.
    if (!canOpen) return <PlateFace member={member} />;
    return (
        <>
            <Button
                ref={plateRef}
                variant={ButtonVariant.Plain}
                onPress={() => {
                    const store = useMemberCard.getState();
                    if (isOpen) close(false);
                    else store.open(member.id);
                }}
                label={cardWords.open(member.card.name)}
                className="ss-plate-button"
            >
                <PlateFace member={member} />
            </Button>
            {isOpen ? (
                <MemberCard
                    member={member}
                    onClose={close}
                    plateRef={plateRef}
                />
            ) : null}
        </>
    );
}
