import { addOrSetTrait, defineSave } from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
import { z } from "@spawnite/schema";
import { GunFamily, RoundKind, WeaponId } from "./arms";
import { endChoiceReloads, MagazineTrait } from "./rules";

//  The rounds loaded into each gun, kept beside the bag they left: a load
//  moves rounds out of the bag, so a record that kept the bag alone would
//  lose them on a restart.

/** A magazine record keyed by gun as version 2 kept it. */
interface KeptMagazine {
    loaded: Record<string, number>;
    kind?: Record<string, string>;
    selected?: Record<string, string>;
}

/** The guns version 2 kept that are gone, by id, and the gun each one's
 *  rounds move to, or null: the bows' drop, and the scoped rifle's go to
 *  the blackwood rifle, which its bag item comes back as. */
const retiredGuns: Readonly<Record<string, string | null>> = {
    bow: null,
    "blackwood-bow": null,
    "scoped-rifle": WeaponId.Rifle,
};

/** Version 3: the bows and the scoped rifle left the game, and the bows'
 *  family with them. A retired gun's count and its kind move together to
 *  the gun that replaces it where that gun holds no round, since a gun a
 *  refit took keeps a stale empty entry. Where it holds rounds, its own
 *  count and kind stay. */
function dropRetiredGuns({ loaded, kind, selected }: KeptMagazine) {
    const isKept = ([gun]: [string, unknown]) => !(gun in retiredGuns);
    const counts = Object.fromEntries(Object.entries(loaded).filter(isKept));
    const kinds = Object.fromEntries(Object.entries(kind ?? {}).filter(isKept));
    for (const [gun, to] of Object.entries(retiredGuns)) {
        const count = loaded[gun];
        if (!to || count === undefined || (counts[to] ?? 0) > 0) continue;
        counts[to] = count;
        const movedKind = kind?.[gun];
        if (movedKind) kinds[to] = movedKind;
        else delete kinds[to];
    }
    const { bow: _bow, ...families } = selected ?? {};
    return {
        loaded: counts,
        ...(kind && { kind: kinds }),
        ...(selected && { selected: families }),
    };
}

/** Each gun's loaded rounds and their kind, and the kind each family
 *  loads next, in the record that keeps the bag and on the same entity, so
 *  one checkpoint commits both and a trip between worlds takes both or
 *  neither. The room's loading timing and its last shot and load are its
 *  own clock's, so a restore starts the timing again, as a gun coming into
 *  the bag does, and a gun the bag no longer holds gives its rounds back
 *  on the next step. The `arms()` plugin lists it. */
export const magazineSave = defineSave({
    //  The bag's scopes, so a game that moves one moves both.
    scopes: ["entity", "player"],
    //  Restored after the bag, and refused where the bag is off or kept in
    //  another scope.
    requires: [inventory.saves.bag],
    version: 3,
    migrations: {
        //  Version 1 counted the long gun's stone shot among its loaded
        //  rounds. The free round replaced both of its rounds, so those
        //  come back as plain rounds.
        2: ({ lesser: _lesser, ...fields }: { lesser?: unknown }) => fields,
        3: dropRetiredGuns,
    },
    schema: z.object({
        //  A gun's 0 is kept, so an emptied gun stays empty: a gun with no
        //  count is new to the bag, which loads it.
        loaded: z.partialRecord(
            z.enum(WeaponId),
            z.int().check(z.nonnegative()),
        ),
        //  The kind each magazine holds; plain where left out.
        kind: z.optional(z.partialRecord(z.enum(WeaponId), z.enum(RoundKind))),
        //  The kind each family loads next; plain where left out.
        selected: z.optional(
            z.partialRecord(z.enum(GunFamily), z.enum(RoundKind)),
        ),
    }),
    read: ({ target }) => {
        const magazine = target.get(MagazineTrait);
        const loaded: Partial<Record<WeaponId, number>> = {};
        const kind: Partial<Record<WeaponId, RoundKind>> = {};
        for (const [gun, count] of Object.entries(magazine?.loaded ?? {})) {
            if (count === undefined) continue;
            loaded[gun as WeaponId] = count;
            const held = magazine?.kind[gun as WeaponId];
            if (count > 0 && held && held !== RoundKind.Plain)
                kind[gun as WeaponId] = held;
        }
        const selected = { ...magazine?.selected };
        return {
            loaded,
            ...(Object.keys(kind).length > 0 && { kind }),
            ...(Object.keys(selected).length > 0 && { selected }),
        };
    },
    //  Whole as kept, even above a magazine a later change shrank: the
    //  room's load refuses more until shots bring it down, and no round
    //  is lost.
    restore: ({ target, writer }, saved) =>
        addOrSetTrait(writer, target, MagazineTrait, {
            loaded: { ...saved.loaded },
            loadFromAtSeconds: {},
            lastShot: null,
            lastLoad: null,
            kind: { ...saved.kind },
            selected: { ...saved.selected },
            //  Not saved: a restore ends each reload a choice asked for,
            //  at a new count, so nothing chosen before it reloads.
            choiceReload: endChoiceReloads(
                target.get(MagazineTrait)?.choiceReload,
            ),
            shotKind: {},
        }),
});
