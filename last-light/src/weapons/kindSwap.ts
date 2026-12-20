import type { Entity } from "@spawnite/engine/core";
import { hasItem } from "@spawnite/engine/inventory";
import {
    readFamily,
    RoundKind,
    weaponIds,
    type GunFamily,
    type WeaponId,
} from "./arms";
import {
    countRounds,
    MagazineTrait,
    readChoiceReload,
    type ChoiceReload,
} from "./rules";

//  A gun reloads to a chosen kind once for each choice the room accepted
//  in its slot. The room writes each choice with the reload it asks for,
//  counted, in one write, and the page acts on a count it has not acted on
//  yet: at once for the drawn gun, and as it is drawn for a gun in the
//  other slot. The page reads no command's answer, so a refusal, a late
//  answer or answers out of order reload nothing.

/** Whether the page reloads `gun` for `ask`, the reload its family's last
 *  choice asks for, where `acted` is the count the page last acted on for
 *  the gun. Each new count is acted on once, by a reload where the choice
 *  named this gun, the gun is in the bag, the bag holds the kind and the
 *  hand holds another; otherwise it is only marked. */
export function decideKindReload({
    ask,
    acted,
    gun,
    handKind,
    isHeld,
    hasKind,
}: {
    ask: ChoiceReload | null;
    acted: number;
    gun: WeaponId;
    handKind: RoundKind;
    isHeld: boolean;
    hasKind: boolean;
}): { acted: number; reloadTo: RoundKind | null } {
    const count = ask?.count ?? 0;
    if (!ask || count === acted) return { acted: count, reloadTo: null };
    const isReload =
        ask.gun === gun && isHeld && hasKind && ask.kind !== handKind;
    return { acted: count, reloadTo: isReload ? ask.kind : null };
}

/** The page's record of the choices it acted on, for the one character it
 *  steers: each family's count as the page first saw it, and each gun's
 *  count acted on since. */
export interface KindReloads {
    character: Entity | null;
    baseline: Map<GunFamily, number>;
    acted: Map<WeaponId, number>;
}

export const createKindReloads = (): KindReloads => ({
    character: null,
    baseline: new Map(),
    acted: new Map(),
});

const readCount = (character: Entity, gun: WeaponId) =>
    readChoiceReload(character, gun)?.count ?? 0;

/** Brings `reloads` to `character`, the character the page steers now:
 *  a character first seen with its magazine starts from the counts it
 *  holds, so nothing it chose before reloads, and a gun not in its bag
 *  gives up any count it has not acted on. Run each frame. */
export function noteKindChoices(reloads: KindReloads, character: Entity) {
    if (reloads.character !== character) {
        if (!character.has(MagazineTrait)) return;
        reloads.character = character;
        reloads.acted.clear();
        reloads.baseline.clear();
        for (const gun of weaponIds)
            reloads.baseline.set(readFamily(gun), readCount(character, gun));
    }
    for (const gun of weaponIds)
        if (!hasItem(character, gun))
            reloads.acted.set(gun, readCount(character, gun));
}

/** The kind `character`'s drawn `gun`, whose hand holds `handKind`, reloads
 *  to now, marked acted on so it runs once; null with nothing new. */
export function takeKindReload(
    reloads: KindReloads,
    character: Entity,
    gun: WeaponId,
    handKind: RoundKind,
): RoundKind | null {
    noteKindChoices(reloads, character);
    if (reloads.character !== character) return null;
    const ask = readChoiceReload(character, gun);
    const decision = decideKindReload({
        ask,
        acted:
            reloads.acted.get(gun) ??
            reloads.baseline.get(readFamily(gun)) ??
            0,
        gun,
        handKind,
        isHeld: hasItem(character, gun),
        hasKind:
            ask !== null &&
            (ask.kind === RoundKind.Plain ||
                countRounds(character, gun, ask.kind) > 0),
    });
    reloads.acted.set(gun, decision.acted);
    return decision.reloadTo;
}
