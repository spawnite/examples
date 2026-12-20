import { Devtools, type DevtoolsPanel } from "@spawnite/devtools";
import { playtestActions } from "../devtools/playtestActions";

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it. Gameplay testing sends creator commands to the world.

//  Where `spawnite add panel` has a panel's entry pasted.
const panels: DevtoolsPanel[] = [];

export default function LastLightDevtools() {
    return <Devtools panels={panels} playtestActions={playtestActions} />;
}
