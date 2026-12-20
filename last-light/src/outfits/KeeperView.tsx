import { CharacterView, type CharacterViewProps } from "@spawnite/engine";
import { useOutfitLook } from "./useOutfitLook";

/** Every character as the engine draws it, a keeper in the coat of the
 *  outfit its player wears: the outfit's colours over his coat's parts
 *  (`parts.ts`), or its repainted map over his material, for this page's
 *  draw alone. A character no player is behind draws as its file paints
 *  it. */
export function KeeperView({ entity, children, ...view }: CharacterViewProps) {
    const { bodyColors, surfaces } = useOutfitLook(entity);
    return (
        <CharacterView
            {...view}
            entity={entity}
            bodyColors={bodyColors}
            surfaces={surfaces}
        >
            {children}
        </CharacterView>
    );
}
