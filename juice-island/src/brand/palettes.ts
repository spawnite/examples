import rows from "../palettes.json";

//  The labels a bottle wears and the pennants the dock flies: Classic, the
//  label every island starts with, and each fair's. The colours live in
//  palettes.json, which the bottle's Blender scripts read too, as sRGB.

/** A label's colours on a bottle, and the pennant's at the dock. A row is
 *  retired, never removed, so what an island earned keeps its colours. */
export enum Palette {
    Classic = "classic",
    Lagoon = "lagoon",
    Coral = "coral",
    Hibiscus = "hibiscus",
}

export interface PaletteRow {
    name: string;
    /** The label's rim and paper; its band stays the fruit's own tone. */
    rim: string;
    paper: string;
    /** The pennant's cloth and its emblem; none for Classic. */
    pennant?: string;
    emblem?: string;
    retired?: boolean;
}

export const palettes: Record<Palette, PaletteRow> = rows;

export function isPalette(value: unknown): value is Palette {
    return Object.values(Palette).includes(value as Palette);
}
