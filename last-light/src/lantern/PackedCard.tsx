import { Hud, useWorldRead } from "@spawnite/engine";
import { readLocalPlayer, readPlayerId } from "@spawnite/engine/core";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { readLocalGroupView } from "../group/view";
import { Notice, useOnceNews } from "../hud/Notice";
import {
    isPackedForRoom,
    readPackedCard,
    readPlanterLine,
    readWaitingCard,
} from "./packLines";

//  The one card a member reads on entering the world while the group's
//  home is packed, or while an old home of one waits for the player: the
//  day the light went out, what travels and who plants it (T-1). The
//  game's notice plate, shown once a visit.

/** Seconds the packed home's card stands. */
export const packedCardSeconds = 30;

/** Seconds the old home's notice stands: it shares the top with the day's
 *  clock and the bell, and the group's window keeps the fact as a row. */
export const waitingCardSeconds = 8;

/** The card's title and words for the local player, or null. */
function readCard(world: Parameters<typeof readLocalGroupView>[0]) {
    const view = readLocalGroupView(world);
    const player = readLocalPlayer(world);
    if (!view || !player) return null;
    const playerId = readPlayerId(player);
    if (view.packed) {
        const record = findPlayerGroup(world, playerId)?.get(GroupTrait);
        const leader = record?.leader;
        const leaderName =
            view.members.find((member) => member.player === leader)?.name ?? "";
        return {
            key: `packed ${record?.id ?? ""} ${view.packed.outAtSeconds}`,
            seconds: packedCardSeconds,
            title: "Your home is packed",
            line: readPackedCard(
                view.packed.outAtSeconds,
                readPlanterLine(view.packed.planter, playerId, leaderName),
                isPackedForRoom(view.log, view.packed.outAtSeconds),
            ),
        };
    }
    if (view.waiting)
        return {
            key: `waiting ${view.waiting.outAtSeconds}`,
            seconds: waitingCardSeconds,
            title: "Your old home waits",
            line: readWaitingCard(
                view.waiting.level,
                view.waiting.outAtSeconds,
                view.waiting.isInGroup,
            ),
        };
    return null;
}

/** The card, once a visit for each pack, for its seconds once its turn
 *  in the news row comes: a pack is its kind, its group and the second
 *  its light went out, so a second pack in one visit shows its own card
 *  for its full time, and a pack's card that went never comes back that
 *  visit. The current pack is the news: a card not yet shown gives way
 *  to the next pack's, or to none when the view holds no pack. */
export function PackedCard() {
    const card = useWorldRead((read) => readCard(read));
    const { due, onShown } = useOnceNews(card?.key ?? null);
    if (!card || due !== card.key) return null;
    return (
        <Hud>
            <Notice
                key={due}
                title={card.title}
                showSeconds={card.seconds}
                onShown={onShown}
            >
                {card.line}
            </Notice>
        </Hud>
    );
}
