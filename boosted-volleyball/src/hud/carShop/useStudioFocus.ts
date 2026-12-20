import { useCallback, useRef } from "react";
import { isDialogInFront } from "../home/dialog";

function hasDialog() {
    // A second dialog can hold the page even while focus is on the body.
    return isDialogInFront() || document.querySelector("dialog[open]") !== null;
}

/** Hand focus to the new screen once, after its draw and the last dialog.
 * A native dialog can restore the opening tab or leave focus on the body
 * when the poster that opened the inspection has gone. */
export function useStudioFocus(pending: boolean, isStudio = true) {
    const opener = useRef<Element | null>(null);
    return useCallback(
        (focus: () => void) => {
            if (pending) {
                opener.current = document.activeElement;
                return;
            }
            const trigger = opener.current;
            opener.current = null;
            // Ordinary tab changes and returns to the posters have no draw to await.
            if (!trigger || !isStudio) {
                if (!isDialogInFront()) focus();
                return;
            }
            const handOver = () => {
                const active = document.activeElement;
                if (
                    !active ||
                    active === document.body ||
                    active === trigger ||
                    active.matches(".ss-rail .is-current")
                )
                    focus();
            };
            if (!hasDialog()) return handOver();
            const observer = new MutationObserver(() => {
                if (hasDialog()) return;
                observer.disconnect();
                handOver();
            });
            observer.observe(document.body, {
                subtree: true,
                childList: true,
                attributeFilter: ["open"],
            });
            return () => observer.disconnect();
        },
        [pending, isStudio],
    );
}
