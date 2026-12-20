import { MenuPress, menuPresses } from "../kit/menu";

/** Rank holds the pad's Select while its button is parked. */
export enum GlyphPress {
    Select = "select",
}

export const glyphPads = {
    [GlyphPress.Select]: menuPresses[MenuPress.Select].pad,
};
