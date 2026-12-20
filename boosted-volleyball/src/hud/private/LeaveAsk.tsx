import {
    Heading,
    Modal,
    ModalVariant,
    takeCancel,
    Text,
} from "@spawnite/engine";
import { useCallback, useEffect, useRef, type RefObject } from "react";
import { privateWords } from "../../lobby/homeContent";
import { MenuPress, QuietButton } from "../kit/menu";
import { useHoldsPartyAsks } from "../party/partyAsk";

//  The one ask before a way out of the private match: Stay focused, so a
//  second press of Backspace or the pad's B keeps the player where
//  they are.

export interface LeaveAskProps {
    isOpen: boolean;
    /** The question, such as whether to end the match for everyone. */
    title: string;
    /** The button that goes, named for what it does, such as "Leave
     *  party". */
    leaveLabel: string;
    /** Under the question: what the press does, as where it takes the
     *  player; none when left out. */
    detail?: string;
    /** Under that: that the press is on its way, or why it did not go;
     *  none when left out. */
    line?: string | null;
    /** While the press is answered both buttons are shut, and Back too,
     *  as `onStay` does nothing meanwhile. */
    isPending?: boolean;
    /** The party's own ask, which keeps no other party ask shut. Any other
     *  ask keeps every party ask shut while it is open. */
    isPartyAsk?: boolean;
    onLeave: () => void;
    onStay: () => void;
}

/** Gives `focusRef` the focus as the ask opens and as a pending press is
 *  refused, since shutting the buttons drops it. Drawn inside the dialog:
 *  the engine's Hud carries the buttons to the page after the ask's own
 *  effects, which would reach them while they are still shut. */
function FocusOnceAnswered({
    isPending,
    focusRef,
}: {
    isPending: boolean;
    focusRef: RefObject<HTMLButtonElement | null>;
}) {
    useEffect(() => {
        if (!isPending) focusRef.current?.focus({ preventScroll: true });
    }, [isPending, focusRef]);
    return null;
}

/** The ask, open while `isOpen`. */
export function LeaveAsk({
    isOpen,
    title,
    leaveLabel,
    detail,
    line = null,
    isPending = false,
    isPartyAsk = false,
    onLeave,
    onStay,
}: LeaveAskProps) {
    const stayRef = useRef<HTMLButtonElement | null>(null);
    useHoldsPartyAsks(isOpen && !isPartyAsk);
    //  Mark Stay as the autofocus control before showModal() runs.
    //  Enter or the pad's A on the opened ask stays.
    const markStay = useCallback((element: HTMLButtonElement | null) => {
        stayRef.current = element;
        element?.setAttribute("autofocus", "");
    }, []);
    useEffect(
        () =>
            isOpen ? takeCancel(onStay, { root: stayRef.current }) : undefined,
        [isOpen, onStay],
    );
    return (
        <Modal
            open={isOpen}
            variant={ModalVariant.Bare}
            title={title}
            onClose={onStay}
            dialogClassName="ss-dialog"
            classNames={{ hint: "hidden" }}
        >
            <Text as="div" className="ss-prompt is-ask">
                <Heading level={2} className="ss-prompt-title">
                    {title}
                </Heading>
                {detail ? (
                    <Text as="p" className="ss-prompt-line">
                        {detail}
                    </Text>
                ) : null}
                {line ? (
                    <Text as="p" className="ss-prompt-line">
                        {line}
                    </Text>
                ) : null}
                {/* The kit's answers: navy at rest, gold where the focus
                    is, Stay first and focused, as the kit asks a question. */}
                <Text as="div" className="ss-k ss-k-answers">
                    <FocusOnceAnswered
                        isPending={isPending}
                        focusRef={stayRef}
                    />
                    <QuietButton
                        ref={markStay}
                        shortcut={MenuPress.Back}
                        label={privateWords.leaveNo}
                        isBusy={isPending}
                        onPress={onStay}
                    />
                    <QuietButton
                        label={leaveLabel}
                        isBusy={isPending}
                        //  The safe answer holds the focus from the press
                        //  on: a refusal can come before the buttons shut,
                        //  and the ask then stays open.
                        onPress={() => {
                            stayRef.current?.focus({ preventScroll: true });
                            onLeave();
                        }}
                    />
                </Text>
            </Text>
        </Modal>
    );
}
