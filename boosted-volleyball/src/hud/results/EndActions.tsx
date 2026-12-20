import { Row, takeInput, Text } from "@spawnite/engine";
import { useEffect, useRef, type RefObject } from "react";
import type { Side } from "../../rules/sides";
import {
    EndButton,
    PrivateEndRole,
    readEndFooter,
    type EndFooterFacts,
} from "../endFooter";
import {
    MainButton,
    MainState,
    QuietButton,
    SearchStrip,
    MenuPress,
    menuPresses,
} from "../kit/menu";
import { LeaveAsk } from "../private/LeaveAsk";
import { teamClass } from "../teams";
import { useArrowFocus } from "./arrowFocus";
import { useFocusMemory, useHoldParkedSelect } from "./focusMemory";
import { handOffMilliseconds, useFooterPress } from "./footerPress";
import "./results.css";

/** The buttons that take the way on, drawn as the page's main button
 *  whether open or closed, so a button never changes kind under the
 *  focus. A lone Back to lobby, the lobby court's, is the main button
 *  too, since it is the screen's one action. */
const wayOnButtons: ReadonlySet<EndButton> = new Set([
    EndButton.PlayAgain,
    EndButton.Rematch,
]);

/** The props of the results' way out. */
export type EndActionsProps = EndFooterFacts & { side: Side | null };

/** The results' way out: the search's status with its one Cancel at the
 *  top, the buttons at the bottom center and the time or the private
 *  match's status under them. */
export function EndActions({ side, ...facts }: EndActionsProps) {
    const { search, countdown, isWaiting, buttons, status } =
        readEndFooter(facts);
    const isMember = facts.privateMatch?.role === PrivateEndRole.Member;
    const { row, canPress } = useFooterPress(menuPresses[MenuPress.Select].pad);
    const cancel = search?.cancel ?? null;
    const canCancel = cancel?.isEnabled === true;
    useCancelKey(canCancel ? (cancel?.press ?? null) : null);
    const firstOpen = buttons.find((button) => button.isEnabled)?.key ?? null;
    //  A button that closes while it holds the focus keeps its ring.
    //  Before the focus hook, so the memory hears the focus it places.
    //  The leader's way on, closed for a missing member, keeps the focus's
    //  place: a Select meant for it never takes the party to the setup.
    const awaited = buttons.find((button) => button.isAwaited)?.key ?? null;
    const { refFor, focused } = useFocusMemory<EndButton | "cancel">(awaited);
    //  While a search is live the focus waits for its Cancel: a second
    //  press on a closing Play again never lands on Back to lobby.
    //  From a pressed Play again the move waits a moment; a Cancel that
    //  reopens under the focus takes it back at once.
    useEndFocus(
        row,
        canCancel ? "cancel" : search || awaited ? null : firstOpen,
        focused === EndButton.PlayAgain ? handOffMilliseconds : 0,
    );
    const isParked =
        focused === "cancel"
            ? cancel !== null && !cancel.isEnabled
            : buttons.some(
                  (button) => button.key === focused && !button.isEnabled,
              );
    useHoldParkedSelect(isParked, menuPresses[MenuPress.Select].pad);
    //  The arrows walk from the focused button, or from where a closed one
    //  keeps the focus's place.
    useArrowFocus(row, () => {
        const root = row.current?.closest(".ss-res");
        const active = document.activeElement;
        if (active instanceof HTMLButtonElement && root?.contains(active))
            return active;
        if (focused === null || !root) return null;
        return root.querySelector(
            focused === "cancel"
                ? ".ss-strip button"
                : `.ss-res-buttons .is-${focused}`,
        );
    });
    const parked = (key: EndButton | "cancel", isEnabled: boolean) =>
        !isEnabled && focused === key ? " is-parked" : "";
    return (
        <>
            {search ? (
                <SearchStrip
                    ref={refFor("cancel")}
                    strip={{ ...search, isWorking: !search.isFound, canCancel }}
                    isPending={cancel !== null && !canCancel}
                    isParked={isParked && focused === "cancel"}
                    onCancel={() => cancel?.press()}
                />
            ) : null}
            <Text as="div" className="ss-res-rail">
                <Text
                    as="div"
                    className={`ss-res-actions${side === null ? "" : ` ${teamClass[side]}`}`}
                >
                    <Row ref={row} className="ss-k ss-res-buttons">
                        {buttons.map((button) => {
                            const className = `ss-res-button is-${button.key}${parked(button.key, button.isEnabled)}`;
                            const press = () => {
                                if (canPress()) button.press?.();
                            };
                            return wayOnButtons.has(button.key) ||
                                buttons.length === 1 ? (
                                <MainButton
                                    key={button.key}
                                    ref={refFor(button.key)}
                                    label={button.label}
                                    state={
                                        button.isEnabled
                                            ? MainState.Ready
                                            : search
                                              ? MainState.Searching
                                              : MainState.Busy
                                    }
                                    //  A member's slot for the leader's
                                    //  press never outweighs the member's
                                    //  own way back.
                                    isCompact={isMember}
                                    onPress={press}
                                    className={className}
                                />
                            ) : (
                                <QuietButton
                                    key={button.key}
                                    ref={refFor(button.key)}
                                    label={button.label}
                                    isBusy={!button.isEnabled}
                                    onPress={press}
                                    className={className}
                                />
                            );
                        })}
                    </Row>
                    <Text
                        className={`ss-res-note${status === null ? " is-empty" : ""}`}
                    >
                        {status ?? ""}
                    </Text>
                </Text>
                {/* The time or the status, centered under the buttons. */}
                <Text
                    className={`ss-res-countdown${countdown === null ? " is-empty" : ""}`}
                >
                    {countdown !== null && isWaiting ? (
                        <Text className="ss-res-ring" aria-hidden>
                            {null}
                        </Text>
                    ) : null}
                    {countdown ?? ""}
                </Text>
            </Text>
            {facts.privateMatch?.leaveAsk ? (
                <LeaveAsk {...facts.privateMatch.leaveAsk} />
            ) : null}
        </>
    );
}

/** X, and the pad's left face button, cancel a live search, as the
 *  lobby's search strip does; nothing while there is none to cancel. */
function useCancelKey(cancel: (() => void) | null) {
    const cancelRef = useRef(cancel);
    cancelRef.current = cancel;
    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (
                        event.type !== "keydown" ||
                        event.repeat ||
                        event.code !== menuPresses[MenuPress.CancelSearch].code
                    )
                        return false;
                    cancelRef.current?.();
                    return cancelRef.current !== null;
                },
                onGamepad: (button) => {
                    if (button !== menuPresses[MenuPress.CancelSearch].pad)
                        return false;
                    cancelRef.current?.();
                    return cancelRef.current !== null;
                },
            }),
        [],
    );
}

/** Move focus when the available actions change. Leave typing alone and
 *  let the player keep a button they reached while waiting for Cancel. */
function useEndFocus(
    row: RefObject<HTMLElement | null>,
    target: EndButton | "cancel" | null,
    delayMilliseconds: number,
) {
    const delayRef = useRef(delayMilliseconds);
    delayRef.current = delayMilliseconds;
    useEffect(() => {
        if (target === null) return;
        const delay = target === "cancel" ? delayRef.current : 0;
        const place = () => {
            const root = row.current?.closest(".ss-res");
            if (!root) return;
            const active = document.activeElement;
            if (active?.matches("input, textarea, [contenteditable]")) return;
            if (
                active instanceof HTMLButtonElement &&
                !active.disabled &&
                root.contains(active) &&
                (target !== "cancel" || delay > 0)
            )
                return;
            const button = root.querySelector<HTMLButtonElement>(
                target === "cancel"
                    ? ".ss-strip button"
                    : `.ss-res-buttons .is-${target}`,
            );
            if (button && !button.disabled)
                button.focus({ preventScroll: true });
        };
        if (delay === 0) {
            place();
            return;
        }
        const timer = setTimeout(place, delay);
        return () => clearTimeout(timer);
    }, [row, target]);
}
