import {
    createQuery,
    defineSave,
    defineTrait,
    readEach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { LanternTrait } from "./lantern";

//  What the world keeps of its lanterns: one record for each lantern in
//  the world's own record, its trait whole, and on each piece built on a
//  lantern's land a link to that lantern, so everything anyone planted and
//  built is there tomorrow. A world holds about 250 lanterns; one record
//  each costs a checkpoint only what changed.

/** Each lantern's record in the world's record: its group, its fuel
 *  stamp, the pause on its clock and its planter. The engine keeps its prefab and its place beside them, so a lantern
 *  comes back with its look and its land. Its level, sparks and bell are
 *  its group's, kept by `groupSave`. A game lists it on `defineGame`'s
 *  `worldSaves`, under `lanterns`. */
export const lanternSave = defineSave({
    scopes: ["world"],
    each: LanternTrait,
    version: 6,
    migrations: {
        //  Version 1 kept the UTC day of the last rise; the rolling wait
        //  counts from a moment, so that day's start stands in for it.
        2: ({ roseOnDay, ...fields }: { roseOnDay: number }) => ({
            ...fields,
            roseAtSeconds: roseOnDay < 0 ? -1 : roseOnDay * 86_400,
        }),
        //  Version 2 kept a level, a rise and a bell on each lantern and a
        //  list of player ids for its group; the group's own record keeps
        //  them now. A lantern from before comes back as a home with no
        //  group, which `adoptStrayLanterns` gives a group of one at level 1
        //  on the room's first step.
        3: ({
            level: _level,
            group: _group,
            bellNight: _bellNight,
            roseAtSeconds: _roseAtSeconds,
            ...fields
        }: {
            level: number;
            group: string[];
            bellNight: number;
            roseAtSeconds: number;
        }) => ({
            ...fields,
            kind: "home",
            place: "none",
            group: null,
            darkCause: "tank",
            salvager: "",
            fuelLeftSeconds: 0,
        }),
        //  Version 3 kept who salvaged a home put out at its group of
        //  one's join, and its fuel for a take-back; such a home packs now,
        //  so one saved dark at a join comes back dry and packs.
        4: ({
            salvager: _salvager,
            fuelLeftSeconds: _fuelLeftSeconds,
            darkCause,
            ...fields
        }: {
            salvager: string;
            fuelLeftSeconds: number;
            darkCause: string;
        }) => ({
            ...fields,
            darkCause: darkCause === "joined" ? "tank" : darkCause,
        }),
        //  Version 4 had no pause on the tank's clock: it ran.
        5: (fields: { pausedAtSeconds?: number }) => ({
            pausedAtSeconds: -1,
            ...fields,
        }),
        //  Version 5 kept a lantern's kind, home or outpost, an outpost's
        //  place and why it went dark. Every lantern is a home now, dark
        //  only for its tank. A lantern saved as an outpost loads as a
        //  lantern of its group: no published world holds one.
        6: ({
            kind: _kind,
            place: _place,
            darkCause: _darkCause,
            ...fields
        }: {
            kind: string;
            place: string;
            darkCause: string;
        }) => fields,
    },
});

/** A piece built on a lantern's land, and the lantern it belongs to: the
 *  building stream puts it on each piece it places. The piece names its
 *  lantern, as a sign names its block on the saves page, so the world's
 *  record keeps one link a piece and the lantern's own record stays small.
 *  A trait's list of entities is kept as one link today, not a list. */
export const LanternPieceTrait = defineTrait(
    "lanternPiece",
    { lantern: null as Entity | null },
    { entities: ["lantern"] },
);

/** Each piece's link to its lantern in the world's record. A game lists it
 *  on `defineGame`'s `worldSaves`, under `lanternPieces`, beside the
 *  building's own save of the piece. */
export const lanternPieceSave = defineSave({
    scopes: ["world"],
    each: LanternPieceTrait,
    version: 1,
});

const pieces = createQuery(LanternPieceTrait);

/** Every piece built on `lantern`'s land. */
export function listLanternPieces(world: World, lantern: Entity): Entity[] {
    const found: Entity[] = [];
    readEach(world, pieces, ([piece], entity) => {
        if (piece.lantern === lantern) found.push(entity);
    });
    return found;
}
