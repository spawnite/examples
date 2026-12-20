import type { PlaytestAction } from "@spawnite/devtools";
import { toggleChristmas } from "../christmas/season";

/** The season's decorations on at any date, or back to the calendar's
 *  say. Held on the page alone, never saved. */
export const christmasAction: PlaytestAction = {
    name: "Christmas decorations",
    run: () =>
        toggleChristmas()
            ? "Every map wears Christmas, whatever the date."
            : "The devtools no longer hold Christmas on: the page's own season is back.",
};
