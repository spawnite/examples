import {
    ConnectionState,
    ConnectionTrait,
    createQuery,
    createRemoved,
    defineEvent,
    emitEvent,
    readEach,
    readPlayerId,
    readPlayers,
    readTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { GroupTrait } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { LanternPieceTrait } from "../lantern/save";
import { HomeGoneTrait } from "./traits";

//  The dawn line: when a home's own night is over and its last piece has
//  returned, the room tells each member connected to the room once, an
//  event on the home's lantern. An event and no record, so a page that
//  joins after the return hears nothing of it, a seat held for a rejoin is
//  not told, and a home that wakes from its sleep, which its own pass
//  restores, never sends it.

/** A home stood whole again after its night, told to its members in the
 *  room, on its lantern. */
export const HomeStandsEvent = defineEvent("homeStands");

const Removed = createRemoved();
//  Each piece that came back from its night since the last read.
const returned = createQuery(
    Removed(HomeGoneTrait),
    PieceTrait,
    LanternPieceTrait,
);
const gone = createQuery(HomeGoneTrait, LanternPieceTrait);

//  Scratch, filled at each read.
const homes = new Set<Entity>();

/** Tells each home whose last gone piece returned this step that it stands
 *  again, to its members in the room. Runs after the night's return, in
 *  the same step. */
export function tellHomesStanding(step: AuthoritativeStep) {
    homes.clear();
    readEach(step.world, returned, (_traits, piece) => {
        const lantern = piece.get(LanternPieceTrait)?.lantern;
        if (lantern) homes.add(lantern);
    });
    if (homes.size === 0) return;
    //  A home with a piece still gone stands only when that piece returns.
    readEach(step.world, gone, ([, link]) => {
        if (link.lantern) homes.delete(link.lantern);
    });
    for (const lantern of homes) {
        if (!lantern.isAlive()) continue;
        const members =
            lantern.get(LanternTrait)?.group?.get(GroupTrait)?.members ?? [];
        const seated = readPlayers(step.world).filter(
            (player) =>
                members.includes(readPlayerId(player)) &&
                readTrait(player, ConnectionTrait)?.state !==
                    ConnectionState.Held,
        );
        if (seated.length > 0)
            emitEvent(step, HomeStandsEvent, { entity: lantern, to: seated });
    }
    homes.clear();
}
