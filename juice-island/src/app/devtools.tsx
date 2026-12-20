import { Devtools } from "@spawnite/devtools";
import { playtestActions } from "../devtools/playtestActions";

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it.
export default function IslandDevtools() {
    return <Devtools playtestActions={playtestActions} />;
}
