import { useIsChristmas } from "../christmas/season";
import type { AppearanceKind } from "../kits/diorama-village";
import { HatStyle, isHatDrawn } from "../kits/diorama-village/characters";

/** The hat a character of `kind` wears in place of its own while
 *  `isSeason` holds: the Santa hat on each kind drawn in one, and none
 *  for anyone else. */
export const readSeasonHat = (kind: AppearanceKind, isSeason: boolean) =>
    isSeason && isHatDrawn(kind, HatStyle.Santa) ? HatStyle.Santa : undefined;

/** The hat a character of `kind` wears while the maps wear Christmas, by
 *  the same season and devtools hold, for its `Appearance`'s `hat`. */
export function useSeasonHat(kind: AppearanceKind) {
    return readSeasonHat(kind, useIsChristmas());
}
