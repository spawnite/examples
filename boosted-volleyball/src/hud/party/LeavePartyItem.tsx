import { MenuItem, MenuItemPlacement } from "@spawnite/engine";
import { privateWords } from "../../lobby/homeContent";
import { canLeaveParty, usePartyRole } from "../../lobby/partyRole";
import { PartyAskKind, usePartyAsk } from "./partyAsk";
import { useIsLinked } from "./useIsLinked";

/** Leave party in the game's menu on every screen of the lobby, beside
 *  the app's own in its party sheet, so the way out of a friend's lobby
 *  is where a player looks first. */
export function LeavePartyItem() {
    const canLeave = canLeaveParty(usePartyRole());
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const isLinked = useIsLinked();
    if (!canLeave || !isLinked) return null;
    return (
        <MenuItem
            label={privateWords.leaveParty}
            placement={MenuItemPlacement.Bottom}
            order={1}
            onPress={() => openAsk({ kind: PartyAskKind.LeaveParty })}
        />
    );
}
