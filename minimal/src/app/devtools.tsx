import { Devtools, type DevtoolsPanel } from "@spawnite/devtools";
import { CharacterPanel } from "../devtools/CharacterPanel";
import { playtestActions } from "../devtools/playtestActions";

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it.

//  Where `spawnite add panel` has a panel's entry pasted.
const panels: DevtoolsPanel[] = [
    { title: "Character", component: CharacterPanel },
];

export default function MinimalDevtools() {
    return <Devtools panels={panels} playtestActions={playtestActions} />;
}
