import {
    Heading,
    Modal,
    ModalVariant,
    Row,
    runAfterLoadingScreen,
    takeCancel,
    Text,
} from "@spawnite/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { firstRunCopy, type FirstRunCopy } from "../../lobby/homeContent";
import {
    MainButton,
    MenuPress,
    Plate,
    PlateKind,
    QuietButton,
} from "../kit/menu";
import { useHoldsPartyAsks } from "../party/partyAsk";

//  The first-run card for a solo newcomer, a small prompt over the live
//  home, the lobby and its modes in view round it: a headline, one line,
//  the lesson focused and Skip beside it. Backspace or the pad's B skips.

/** A click on the card's copy can leave focus on the dialog or the
 *  document. Keep the last choice for Enter, unless another control
 *  took focus or the player dismissed the card. */
function keepChoice(row: HTMLDivElement | null) {
    if (!row) return;
    const dialog = row.closest("dialog");
    const restore = (event: FocusEvent) => {
        const choice = event.target;
        if (!(choice instanceof HTMLButtonElement)) return;
        if (event.relatedTarget && event.relatedTarget !== dialog) return;
        queueMicrotask(() => {
            const active = document.activeElement;
            if (
                choice.isConnected &&
                (active === document.body || active === dialog)
            )
                choice.focus({ preventScroll: true });
        });
    };
    row.addEventListener("focusout", restore);
    return () => row.removeEventListener("focusout", restore);
}

/** The prompt, shown over the live Home once the beach has faded. */
export function FirstRunPrompt({
    isOpen,
    onStart,
    onSkip,
    copy = firstRunCopy,
}: {
    isOpen: boolean;
    onStart: () => void;
    onSkip: () => void;
    copy?: FirstRunCopy;
}) {
    const startRef = useRef<HTMLButtonElement | null>(null);
    useHoldsPartyAsks(isOpen);
    //  The dialog opens in its own effect, which can run after the focus
    //  below. Its showModal() then focuses its autofocus control, or else
    //  the pane round the card, so Start is marked as the dialog mounts it.
    const markStart = useCallback((element: HTMLButtonElement | null) => {
        startRef.current = element;
        element?.setAttribute("autofocus", "");
    }, []);
    //  A modal draws above the cover. Wait for its exit animation too.
    const [hasLifted, setLifted] = useState(false);
    useEffect(() => runAfterLoadingScreen(() => setLifted(true)), []);
    const isShown = isOpen && hasLifted;
    useEffect(() => {
        if (!isShown) return;
        startRef.current?.focus({ preventScroll: true });
        return takeCancel(onSkip, { root: startRef.current });
    }, [isShown, onSkip]);
    return (
        <Modal
            open={isShown}
            variant={ModalVariant.Bare}
            title={copy.headline}
            onCancel={onSkip}
            dialogClassName="ss-dialog ss-k ss-first-dialog"
            classNames={{ hint: "hidden" }}
        >
            <Plate kind={PlateKind.Ask} className="ss-first-run">
                <Heading level={2} className="ss-first-run-title">
                    {copy.headline}
                </Heading>
                <Text as="p" className="ss-first-run-line">
                    {copy.line}
                </Text>
                <Row ref={keepChoice} className="ss-first-run-actions">
                    <MainButton
                        ref={markStart}
                        label={copy.start}
                        isCompact
                        onPress={onStart}
                    />
                    <QuietButton
                        label={copy.skip}
                        shortcut={MenuPress.Back}
                        onPress={onSkip}
                    />
                </Row>
            </Plate>
        </Modal>
    );
}
