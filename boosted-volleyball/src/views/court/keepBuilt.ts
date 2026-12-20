import type { ArenaNumbers } from "../../arena/dimensions";

//  What a view builds once from the arena's numbers and its files. React
//  renders a view that waits on a file again from the start, its memos
//  empty, and the world's geometries take a few tenths of a second.

/** A reader that keeps the last thing `build` made, and builds again only
 *  where the arena's numbers, the level or one of the `files` is another.
 *  Three uploads a geometry or a texture again after its `dispose`, so one
 *  that was kept can be drawn again. */
export function keepBuilt<Built>() {
    let kept:
        { key: string; files: readonly unknown[]; built: Built } | undefined;
    return (
        numbers: ArenaNumbers,
        low: boolean,
        files: readonly unknown[],
        build: () => Built,
    ): Built => {
        const key = JSON.stringify([low, numbers]);
        if (
            kept?.key !== key ||
            kept.files.length !== files.length ||
            kept.files.some((file, index) => file !== files[index])
        )
            kept = { key, files: [...files], built: build() };
        return kept.built;
    };
}
