import { Devtools, type DevtoolsPanel } from "@spawnite/devtools";

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it.

//  Where `spawnite add panel` has a panel's entry pasted.
const panels: DevtoolsPanel[] = [];

export default function ExampleDevtools() {
    return <Devtools panels={panels} />;
}
