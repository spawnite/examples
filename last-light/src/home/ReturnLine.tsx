import { Text, useTrait, useWorld } from "@spawnite/engine";
import {
    readLocalPlayer,
    readPlayerId,
    type Entity,
} from "@spawnite/engine/core";
import { isGroupMember } from "../group/group";
import { LanternTrait } from "../lantern/lantern";
import { HomeReturnTrait, ReturnWait } from "./traits";

//  The lantern window's word on a home that stands again: how many of its
//  pieces still wait to return, and why where the room knows, shown to
//  the home's members.

/** The line for `waiting` pieces that wait to return for `reason`, at
 *  most 64 characters. */
export function readReturnLine(waiting: number, reason: ReturnWait): string {
    const isOne = waiting === 1;
    const count = `${waiting} ${isOne ? "piece waits" : "pieces wait"} to return`;
    switch (reason) {
        case ReturnWait.Room:
            return `${count}: the valley has no room yet`;
        case ReturnWait.HomeFull:
            return `${count}: your home is full`;
        case ReturnWait.InTheWay:
            return `${count}: something stands in the way`;
        case ReturnWait.Unheld:
            return `${count}: nothing holds ${isOne ? "it" : "them"} up yet`;
        case ReturnWait.Unreadable:
            return "Your home cannot return right now. This is not your fault.";
        case ReturnWait.None:
            return count;
    }
}

/** The line for `lantern`'s home while pieces of it wait to return, shown
 *  to its group's members. */
export function ReturnLine({ lantern }: { lantern: Entity }) {
    const world = useWorld();
    const kept = useTrait(lantern, HomeReturnTrait);
    const record = useTrait(lantern, LanternTrait);
    const player = readLocalPlayer(world);
    if (
        !kept ||
        (kept.waiting === 0 && kept.reason !== ReturnWait.Unreadable) ||
        !record ||
        !player ||
        !isGroupMember(record.group, readPlayerId(player))
    )
        return null;
    return (
        <Text as="p" className="ll-body ll-lw-line">
            {readReturnLine(kept.waiting, kept.reason)}
        </Text>
    );
}
