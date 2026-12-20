import { useSyncExternalStore } from "react";

//  Tailwind's sm breakpoint, which the HUD's max-sm classes read.
const phone = "(width < 40rem)";

function subscribeToPhone(onChange: () => void) {
    const query = matchMedia(phone);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

/** Whether the page is as narrow as a phone, where the HUD's top row is
 *  full. */
export function useIsPhone(): boolean {
    return useSyncExternalStore(
        subscribeToPhone,
        () => matchMedia(phone).matches,
        () => false,
    );
}
