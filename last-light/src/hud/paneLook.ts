//  Last Light's pane in the inventory window on the HUD's tokens, so its
//  bench rows and its stash's button sit in the engine's window as one
//  system: a heading with a hairline, a plate control, a muted line.

/** The inventory window's pane, in HUD units, one size on every tab: as
 *  tall as the bag column beside it under the pane's heading, so the window
 *  grows no taller for it. */
export const paneSize = { width: 440, height: 770 } as const;

/** A section's heading: the name in capitals, a hairline, and a figure. */
export const paneHeading = {
    row: "flex items-center gap-[calc(var(--hud-unit)*8)]",
    name: "hud-label leading-none",
    rule: "block h-px min-w-[calc(var(--hud-unit)*12)] flex-1 bg-(--hud-edge)",
    figure: "hud-number leading-none",
};

/** A plate control in capitals, lifted under a fine pointer's hover. */
export const paneControl =
    "hud-label hud-text-13 inline-flex min-h-[max(32px,calc(var(--hud-unit)*32))] items-center gap-[calc(var(--hud-unit)*8)] rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_8%)] px-[calc(var(--hud-unit)*12)] text-(--hud-ink) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--hud-ink) pointer-fine:hover:border-[color-mix(in_srgb,var(--hud-ink)_55%,transparent)] pointer-fine:hover:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_16%)] active:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_22%)] pointer-coarse:min-h-11";

/** A line of words in the pane, in the HUD's face; its size and colour go
 *  inline with `hudType`, as every Text's here, since a Text's own size
 *  class would race a size class. */
export const paneLine =
    "font-(family-name:--hud-font) font-medium [text-shadow:none]";

/** What every Text in the pane starts from: the HUD's face with no
 *  outline, in place of the Text's outlined white for the world. */
export const paneText = "font-(family-name:--hud-font) [text-shadow:none]";

/** A cooldown ring's corner and its fill in the HUD's accent, on
 *  `CooldownRim`, whose fill colour is the variable this class sets. */
export const paneRing = ["rounded-[2px]", "[--rim:var(--hud-accent)]"].join(
    " ",
);

/** A round cooldown ring in the HUD's accent, on `CooldownRim`. */
export const chipRing = ["rounded-full", "[--rim:var(--hud-accent)]"].join(" ");

/** A round cooldown ring in the HUD's harm colour, on `CooldownRim`. */
export const chipHarmRing = [
    "rounded-full",
    "[--rim:var(--hud-harm-ink)]",
].join(" ");
