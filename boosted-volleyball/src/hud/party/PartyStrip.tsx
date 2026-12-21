import {
    Button,
    ButtonVariant,
    InputType,
    Text,
    usePreferredInput,
    useSpeaking,
} from "@spawnite/engine";
import { cardWords } from "../../lobby/homeContent";
import { canOpenMemberCard } from "../../lobby/memberCard";
import { partyWords } from "../../lobby/menuContent";
import { usePartyRole } from "../../lobby/partyRole";
import {
    HomeAction,
    type HomeMember,
    type HomeModel,
} from "../../lobby/useHome";
import { homeStage } from "../../views/lobby/lobbyStage";
import { withModifiers } from "../home/modifiers";
import { PressGlyph } from "../kit/glyphs";
import { MenuPress, menuPresses, QuietButton } from "../kit/menu";
import { Crown } from "./MemberPlate";
import { useMemberCard } from "./memberCardStore";
import { usePartyButton, usePartyFocusKey } from "./partyFocus";

// The count opens the roster. Party opens the app's friends and invites,
// so a player alone can still start a group.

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
    const { button: markRef, ref } = usePartyButton();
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
            ref={ref}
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

export interface PartyStripProps {
    home: Pick<HomeModel, "members" | "press">;
}

/** View moves through member marks and Party. The keyboard shortcut
 *  belongs to the first button, including when the last friend leaves. */
export function PartyStrip({ home }: PartyStripProps) {
    const isParty = home.members.length >= 2;
    const size = partyWords.count(home.members.length, partyMost);
    const count = usePartyButton();
    const friends = usePartyButton();
    const isPad = usePreferredInput() === InputType.Gamepad;
    const openFriends = () => home.press(HomeAction.Friends);
    const openParty = () => home.press(HomeAction.Party);
    usePartyFocusKey(isParty ? openParty : openFriends);
    return (
        <Text as="div" className="ss-party-strip ss-k">
            {isParty ? (
                <>
                    <QuietButton
                        ref={count.ref}
                        label={size}
                        spokenName={partyWords.manage(size)}
                        isCompact
                        shortcut={isPad ? undefined : MenuPress.Party}
                        onPress={openParty}
                        className="ss-party-count"
                    />
                    <Text as="div" className="ss-party-marks">
                        <PressGlyph
                            pad={menuPresses[MenuPress.Party].pad}
                            className="ss-k-cap"
                        />
                        {home.members.map((member) => (
                            <MemberMark key={member.id} member={member} />
                        ))}
                    </Text>
                </>
            ) : null}
            <QuietButton
                ref={friends.ref}
                label={partyWords.label}
                isCompact
                shortcut={isParty ? undefined : MenuPress.Party}
                onPress={openFriends}
                className="ss-party-friends"
            />
        </Text>
    );
}
