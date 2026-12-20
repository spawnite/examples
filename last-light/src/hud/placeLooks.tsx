import { HomeGlyph } from "../map/mapGlyphs";
import { burntCampPath, roadPostPath, watchpostPath } from "../landmarks/glyph";
import { Material, materialNames } from "../gathering/kinds";
import { StepPlace } from "./stepPlace";

//  How each place a starter step names is marked: one icon and one colour
//  for the tracker's step, the world marker, the compass strip and the
//  map, so the player matches the line to the mark at a glance. The HUD's
//  accent, which no ping, waypoint or member takes.

/** The class every objective mark takes: the HUD's accent. */
export const objectiveClass = "text-(--hud-accent)";

/** A hatchet, the stand of wood to cut, as a path in a 24 px box: an
 *  act rather than a tree, so it never reads as the Pine's own spruce on
 *  the map or as any tree of the stand. */
const woodPath =
    "M 3.2 19.8 L 13.6 9.4 L 15.6 11.4 L 5.2 21.8 Z M 12 7.5 L 16 3.5 C 18.6 4.2 20.6 6.2 21.4 8.8 L 17.4 12.8 C 16.2 10.6 14.2 8.7 12 7.5 Z";

/** A pick, the outcrop to mine, on the hatchet's own handle. */
const orePath =
    "M 3.2 19.8 L 13.4 9.6 L 15 11.2 L 4.8 21.4 Z M 5.8 4.4 C 11 2.6 16.4 3.8 18.4 5.8 C 20.4 7.8 21.6 13.2 19.8 18.4 C 19 14.6 17.4 11.4 15.2 9 C 12.8 6.8 9.6 5.2 5.8 4.4 Z";

/** What the map's card and the marker's label call each place. */
export const placeNames: Readonly<Record<StepPlace, string>> = {
    [StepPlace.Plot]: "Open ground",
    [StepPlace.Home]: "Home",
    [StepPlace.Wood]: materialNames[Material.Wood].displayName,
    [StepPlace.Ore]: "Ore",
    [StepPlace.Camp]: "Burnt camp",
    [StepPlace.Fort]: "Guardian",
    [StepPlace.Pine]: "Your stash",
};

/** The word over each place's world mark where its glyph alone does not
 *  say what to walk to. */
export const placeMarkLabels: Readonly<Partial<Record<StepPlace, string>>> = {
    [StepPlace.Plot]: "Open ground",
    [StepPlace.Wood]: "Tree",
    [StepPlace.Ore]: "Ore",
};

/** The path of each place's icon past the home's, the site kit's own glyph
 *  for a site. */
const placePaths: Readonly<
    Record<Exclude<StepPlace, StepPlace.Home | StepPlace.Plot>, string>
> = {
    [StepPlace.Wood]: woodPath,
    [StepPlace.Ore]: orePath,
    [StepPlace.Camp]: burntCampPath,
    [StepPlace.Fort]: watchpostPath,
    //  The road post's glyph, the other stash a player opens.
    [StepPlace.Pine]: roadPostPath,
};

/** The world's badge behind a place's icon in a 24 px box: a dark disc
 *  ringed in the mark's colour, so the icon holds against sunlit bark and
 *  bright grass, as The Division 2 frames its objective's diamond. */
export function PlaceBadge() {
    return (
        <circle
            cx={12}
            cy={12}
            r={11.5}
            style={{
                fill: "rgb(8 10 9 / 62%)",
                stroke: "currentColor",
                strokeWidth: 1.4,
            }}
        />
    );
}

/** The icon of `place` in a 24 px box, drawn in `currentColor`, so each
 *  surface sets its colour with `objectiveClass`. A lit home, as the step
 *  leads to it; the map's own home mark keeps its lantern's state. */
export function PlaceIcon({ place }: { place: StepPlace }) {
    if (place === StepPlace.Home || place === StepPlace.Plot)
        return (
            <HomeGlyph
                lantern={{ isLit: true, isLow: false }}
                color="currentColor"
            />
        );
    return (
        <path
            d={placePaths[place]}
            style={{
                fill: "currentColor",
                stroke: "#0b0c0a",
                strokeWidth: 1.2,
                strokeLinejoin: "round",
            }}
        />
    );
}
