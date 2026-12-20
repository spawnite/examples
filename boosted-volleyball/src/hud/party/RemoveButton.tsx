import { Button, ButtonVariant, usePlayer } from "@spawnite/engine";
import { isPlayer, readPlayerId } from "@spawnite/engine/core";
import { menuWords } from "../../lobby/menuContent";
import { canRemove, usePartyRole } from "../../lobby/partyRole";
import { PartyAskKind, usePartyAsk } from "./partyAsk";
import { useIsLinked } from "./useIsLinked";

/** The props of a member's row's Remove. */
export interface RemoveButtonProps {
    /** The id of the member the row names. */
    playerId: string;
    /** The name the row shows, which the ask repeats. */
    name: string;
}

/** The leader's Remove on another member's row, which opens the page's
 *  one party ask: never on the leader's own row, never for a member,
 *  and never while the page's link is lost. */
export function RemoveButton({ playerId, name }: RemoveButtonProps) {
    const me = usePlayer();
    const role = usePartyRole();
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const isLinked = useIsLinked();
    const isShown =
        isLinked &&
        canRemove({
            role,
            playerId: me && isPlayer(me) ? readPlayerId(me) : null,
            targetId: playerId,
        });
    if (!isShown) return null;
    return (
        <Button
            variant={ButtonVariant.Plain}
            onPress={() =>
                openAsk({
                    kind: PartyAskKind.Remove,
                    targetId: playerId,
                    targetName: name,
                })
            }
            className="ss-plate-remove"
            label={`${menuWords.remove} ${name}`}
        >
            {menuWords.remove}
        </Button>
    );
}
