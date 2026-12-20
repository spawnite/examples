import { formatHudLength } from "@spawnite/engine";
import type { CSSProperties } from "react";

//  The HUD's type on a Text: a size in HUD units, so it scales with the
//  screen's height as the equipment bar does, and a colour from the HUD's
//  tokens. Inline, since a Text's own size class would race a class here.

/** A Text's style at `size` HUD units in `color`. */
export function hudType(size: number, color = "var(--hud-ink)"): CSSProperties {
    return { fontSize: formatHudLength(size), lineHeight: 1.15, color };
}

/** The roles of the HUD's in-play type scale, the `--ll-play-*` sizes in
 *  src/styles.css. */
export enum PlayType {
    /** A night's result: "Night held". */
    Title = "title",
    /** What a night's result raised or kept: "Level 2". */
    Headline = "headline",
    /** A line over the fight: "Wave 1 cleared". */
    Banner = "banner",
    /** A number that leads a strip: the wave, the creatures left. */
    Number = "number",
    /** The step to do now. */
    Lead = "lead",
    /** A line the player reads in play: a lesson, a notice, a step ahead. */
    Body = "body",
    /** A how-to under a step, a note. */
    Fine = "fine",
    /** A small capital label over or beside a value. */
    Label = "label",
}

/** A Text's style at the in-play `role`'s size in `color`. */
export function playType(
    role: PlayType,
    color = "var(--hud-ink)",
): CSSProperties {
    return { fontSize: `var(--ll-play-${role})`, lineHeight: 1.15, color };
}
