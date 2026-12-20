import {
    defineCommand,
    defineEvent,
    definePlugin,
    defineSystem,
    emitEvent,
    EventScope,
    number,
    oneOf,
    Phase,
    readCommands,
    readPlayerId,
    readPlayerName,
    readPlayers,
    type AuthoritativeStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { isOnMap } from "../lantern/claims";

//  A ping: a mark a player sends their group from the map or the world, a
//  place and what it means, which every member's map and view shows for a
//  few seconds. Rust's pings last ten seconds and Valheim's carry from the
//  map into the world (Facepunch's and the Valheim wiki's pages, read
//  2026-11-08). The room tells the sender's group alone, since a place is
//  the group's own in a world where players fight.

/** What a ping means, as the ping's chooser offers it. */
export enum PingKind {
    /** Go here, or look here. */
    Go = "go",
    /** Danger here: shades, a breaker, a player. */
    Danger = "danger",
    /** Hold here: a lantern or a home to defend. */
    Defend = "defend",
}

/** Why the room refused a ping, which its sender's page reads from the
 *  command's result. */
export enum PingRefusal {
    /** The point lies off the map: past a round map's edge, or its
     *  square's. */
    OffMap = "off-map",
}

/** Metres a ping's point may stand from the map's middle. */
const mostMetres = 2_000;

/** A ping the room told the sender's group: who sent it, by player id
 *  and name, what it means and where, in metres. */
export const PingSentEvent = defineEvent(
    "pingSent",
    () => ({
        sender: "",
        senderName: "",
        kind: PingKind.Go as PingKind,
        x: 0,
        z: 0,
    }),
    { scope: EventScope.Global },
);

/** The players who hear a ping `sender` sends: the members of the
 *  sender's group who are in the room, the sender among them, or the
 *  sender alone where they are in no group. */
export function readPingRecipients(
    world: World,
    sender: PlayerEntity,
): PlayerEntity[] {
    const group = findPlayerGroup(world, readPlayerId(sender));
    const members = group?.get(GroupTrait)?.members;
    if (!members) return [sender];
    return readPlayers(world).filter((player) =>
        members.includes(readPlayerId(player)),
    );
}

/** The pings: one command a page sends with its point and kind, and the
 *  event the room tells the sender's group. */
export const pings = definePlugin(() => ({
    name: "pings",
    description:
        "Pings a player sends their group from the map or the world: a point and what it means, shown to the group for a few seconds.",
    commands: {
        ping: defineCommand(
            {
                x: number(-mostMetres, mostMetres),
                z: number(-mostMetres, mostMetres),
                kind: oneOf(PingKind),
            },
            {
                refusals: Object.values(PingRefusal),
                perSecond: 2,
                burst: 3,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "tellPings",
            phase: Phase.Rules,
            description:
                "Tells each ping a player sends to the members of the player's group, and refuses one off the map.",
            answers: ["ping"],
            run: tellPings,
        }),
    ],
}));

function tellPings(step: AuthoritativeStep) {
    for (const command of readCommands(step, pings.commands.ping)) {
        const { x, z, kind } = command.payload;
        if (!isOnMap(x, z)) {
            command.refuse(PingRefusal.OffMap);
            continue;
        }
        emitEvent(
            step,
            PingSentEvent,
            {
                sender: readPlayerId(command.player),
                senderName: readPlayerName(command.player),
                kind,
                x,
                z,
            },
            { to: readPingRecipients(step.world, command.player) },
        );
        command.accept();
    }
}
