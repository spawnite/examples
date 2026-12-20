import { isPartyAskShown } from "../party/partyAsk";

/** Whether a dialog is in front of the rail and its pages: the platform
 *  menu, a prompt, a sheet or a party member's card that holds the focus,
 *  or a party ask wherever
 *  the focus went, such as to the page's body as its pressed button turns
 *  disabled. */
export function isDialogInFront(): boolean {
    return (
        isPartyAskShown() ||
        document.activeElement?.closest(
            'dialog, [role="dialog"], .ss-dialog, .ss-member-card',
        ) != null
    );
}
