import { siteGlyphs } from "../landmarks/glyph";
import type { LandmarkSite } from "../landmarks/sites";
import type { SiteMark } from "./siteMark";

//  A site's mark on the map and in its legend and its card: its kind's
//  glyph in a disc whose look says the site's state, so the map types no
//  state beside a mark. Escape from Tarkov's and The Division's maps mark a
//  spent site by dimming its icon (from memory).

/** How a site's badge looks, by its state. */
export enum SiteLook {
    /** Worth the walk: the glyph whole in a bone ring. */
    Ready = "ready",
    /** A fight stands there to join: a red ring with a red halo. */
    Fight = "fight",
    /** Cleared, or its guards on their way back: dimmed, its ring
     *  broken. */
    Away = "away",
    /** A player there called for help: the flare's orange. */
    Signal = "signal",
}

/** The look of a site whose mark is `mark`, null for an unguarded one,
 *  with help called there or not. */
export function readSiteLook(
    mark: SiteMark | null,
    isSignalled: boolean,
): SiteLook {
    if (isSignalled) return SiteLook.Signal;
    if (mark?.tone === "danger") return SiteLook.Fight;
    if (mark?.tone === "dark") return SiteLook.Away;
    return SiteLook.Ready;
}

/** The class that gives each look its colour, which its label shares. */
export const siteLookClasses: Readonly<Record<SiteLook, string>> = {
    [SiteLook.Ready]: "text-[#f0eadb]",
    [SiteLook.Fight]: "text-[var(--hud-harm-ink)]",
    [SiteLook.Away]: "text-[#8f8b80]",
    [SiteLook.Signal]: "text-[#ff9b3d]",
};

/** Each look's words in the legend. */
export const siteLookWords: Readonly<Record<SiteLook, string>> = {
    [SiteLook.Ready]: "Ready",
    [SiteLook.Fight]: "In a fight",
    [SiteLook.Away]: "Cleared",
    [SiteLook.Signal]: "Help called",
};

/** A site's badge in a 24 px box, in the colour of its text. */
export function SiteBadge({
    kind,
    look,
}: {
    kind: LandmarkSite["kind"];
    look: SiteLook;
}) {
    const isAway = look === SiteLook.Away;
    const isLoud = look === SiteLook.Fight || look === SiteLook.Signal;
    return (
        <svg
            data-site-look={look}
            viewBox="0 0 24 24"
            width="100%"
            height="100%"
            overflow="visible"
            className={siteLookClasses[look]}
        >
            {isLoud && (
                <circle
                    cx={12}
                    cy={12}
                    r={15}
                    style={{ fill: "currentColor", fillOpacity: 0.28 }}
                />
            )}
            <circle
                cx={12}
                cy={12}
                r={11.2}
                strokeDasharray={isAway ? "3.4 3" : undefined}
                style={{
                    fill: "#0d100d",
                    fillOpacity: isAway ? 0.7 : 0.92,
                    stroke: "currentColor",
                    strokeWidth: isLoud ? 2.6 : isAway ? 1.2 : 1.6,
                }}
            />
            <g
                transform="translate(4 4) scale(0.667)"
                opacity={isAway ? 0.6 : 1}
            >
                <path d={siteGlyphs[kind]} style={{ fill: "currentColor" }} />
            </g>
        </svg>
    );
}
