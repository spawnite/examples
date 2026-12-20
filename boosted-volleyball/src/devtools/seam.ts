import type { DevtoolsPanel, PlaytestAction } from "@spawnite/devtools";

/** What one area adds to the devtools: its panels and its playtest
 *  actions, which `spawnite play action` runs by name. Each area keeps its
 *  own in its own file, and `src/app/devtools.tsx` joins them. */
export interface DevtoolsSeam {
    panels: DevtoolsPanel[];
    playtestActions: PlaytestAction[];
}
