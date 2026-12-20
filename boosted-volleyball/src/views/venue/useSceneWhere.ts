import { usePlayer, useWorldRead } from "@spawnite/engine";
import { readPlayerBody } from "../../car/carLook";
import { useIsPrivateLeaverOnMenu } from "../../lobby/useLobbyMenu";
import { pickBeachScreen, readVenueScreen, VenueScreen } from "./venueScreens";
import { readSceneWhere, SceneWhere } from "./sceneDetail";

/** Where the page stands for the scene's detail: the lobby too for a
 *  player who left a custom match that still plays, whose page shows the
 *  home while the court's screen stays the match. */
export function useSceneWhere(): SceneWhere {
    const where = useWorldRead(readSceneWhere);
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    return isLeaverHome ? SceneWhere.Lobby : where;
}

/** The screen the beach is dressed for. A player who left a private
 *  match sees Home while the cars stay on the court. */
export function useBeachView() {
    const screen = useWorldRead(readVenueScreen);
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    return { screen: pickBeachScreen(screen, isLeaverHome), isLeaverHome };
}

export function useBeachScreen(): VenueScreen {
    return useBeachView().screen;
}

export function useIsHomeShown(): boolean {
    return useBeachScreen() === VenueScreen.Home;
}

/** The party's cars normally stand on the stage. Only a player who left
 *  the ongoing contest needs a model of their own in the solo slot. */
export function useHomeStage() {
    const { screen, isLeaverHome } = useBeachView();
    const me = usePlayer();
    const localBody = useWorldRead((world) =>
        isLeaverHome && me ? readPlayerBody(world, me) : null,
    );
    return { isShown: screen === VenueScreen.Home, localBody };
}
