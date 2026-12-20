import { Game, preloadMap, Scene } from "@spawnite/engine";
import { game } from "../game";
import { Play } from "../scenes/Play";

//  The start scene's map and what its Landscape waits on, before the
//  canvas: one call, for the map the first scene shows.
preloadMap("grid");

export const app = (
    <Game game={game} devtools={() => import("./devtools")}>
        <Scene name="play" component={Play} />
    </Game>
);
