import type { World } from "@spawnite/engine";
import { LobbyView } from "../../lobby/lobbyRecord";
import {
    pickVenueScreen,
    readVenueFacts,
    type VenueFacts,
    VenueScreen,
} from "./venueScreens";

//  The scene's detail, one table: what the world past the court draws for
//  the player's quality setting and where the page stands. The lobby spends
//  more on the beach and the sea than a match, which keeps the frame it
//  had. The venue's pieces pick their screens in the venue's layout.

/** Where the page stands, as the scene's detail reads it. */
export enum SceneWhere {
    /** The menu's home, a private match's setup, and the home a player sees
     *  who left a custom match that still plays. */
    Lobby = "lobby",
    /** A flight course circuit. */
    Course = "course",
    /** A match, practice, a player's own court, and any world with no
     *  lobby. */
    Match = "match",
}

/** What the scene draws. */
export interface SceneDetail {
    /** The sea's breaking surf and the shore's wash at their lobby finish. */
    surf: boolean;
    /** The court's photographed sand carried onto the beach. */
    photographedSand: boolean;
    /** The land's grid's cells along each side. */
    landCells: number;
}

/** The scene's detail for a quality setting, `isLow` for Low and Minimum,
 *  and where the page stands. */
export function pickSceneDetail({
    isLow,
    where,
}: {
    isLow: boolean;
    where: SceneWhere;
}): SceneDetail {
    return {
        surf: where === SceneWhere.Lobby,
        photographedSand: where === SceneWhere.Lobby,
        landCells: isLow ? 84 : 120,
    };
}

/** Where the page stands, from the lobby's view, whether the page's court
 *  is a player's own, whether a flight course runs on it and whether a
 *  match plays on it. A live match wins over a view it left set. */
export function pickSceneWhere(facts: VenueFacts): SceneWhere {
    const screen = pickVenueScreen(facts);
    if (screen === VenueScreen.Course) return SceneWhere.Course;
    if (screen === VenueScreen.Home) return SceneWhere.Lobby;
    const isSetup =
        facts.view === LobbyView.PrivateSetup &&
        !facts.isPrivateCourt &&
        !facts.isMatchLive;
    return isSetup ? SceneWhere.Lobby : SceneWhere.Match;
}

/** Which screen's pieces the venue draws, and whether the party's cars
 *  stand parked on the beach, for the beach's screen and where the page
 *  stands. A setup sees the home's grove and lookout over the glass, with
 *  its cars on the court. A leaver sees only a local model on the beach.
 *  Its shadow is in the foreground, so neither view casts party shadows. */
export function pickVenueDress(
    view: VenueScreen,
    where: SceneWhere,
    isLeaverHome: boolean,
) {
    return {
        kit: where === SceneWhere.Lobby ? VenueScreen.Home : view,
        isParked: view === VenueScreen.Home && !isLeaverHome,
    };
}

/** Where this world's page stands. */
export function readSceneWhere(world: World): SceneWhere {
    return pickSceneWhere(readVenueFacts(world));
}
