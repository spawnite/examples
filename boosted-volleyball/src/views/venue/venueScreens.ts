import type { World } from "@spawnite/engine/core";
import { isOnPrivateCourt } from "../../arena/courts";
import { findLobby, LobbyTrait, LobbyView } from "../../lobby/lobbyRecord";
import {
    PracticeActivity,
    readPracticeActivity,
} from "../../practice/activity";
import { isMatchActive } from "../../rules/matchState";

//  One map and one set of pieces on every screen. A piece of the dressing
//  names the screens that switch it on; one that names none shows on all
//  of them. A piece the match leaves out is one that costs frame time at
//  Low on the laptop target, or would draw the eye in a rally.

/** The screens a page shows the map on. */
export enum VenueScreen {
    /** The lobby's menu, its camera on the party's cars. */
    Home = "home",
    /** A flight course circuit, from start deck to end deck. */
    Course = "course",
    /** Free play, the drills and the lesson on the lobby's court. */
    Practice = "practice",
    /** A match, its private setup, and any world with no lobby. */
    Match = "match",
}

export const everyScreen: readonly VenueScreen[] = Object.values(VenueScreen);

/** What a page's screen is read from: the lobby's view, whether the page's
 *  court is a player's own, whether a flight course runs on it and whether
 *  a match plays on it. */
export interface VenueFacts {
    view: LobbyView | undefined;
    isPrivateCourt: boolean;
    isCourseRunning: boolean;
    isMatchLive: boolean;
}

/** The screen for the lobby's view, whether the page's court is a player's
 *  own, whether a circuit runs on it and whether a match plays on it. A
 *  match wins over the view, since one played on the lobby's court can leave
 *  its menu's view set. The menu covers the shared court alone, so a
 *  player's own court reads by what runs on it. A world with no lobby is a
 *  match room's. */
export function pickVenueScreen({
    view,
    isPrivateCourt,
    isCourseRunning,
    isMatchLive,
}: VenueFacts): VenueScreen {
    if (isMatchLive) return VenueScreen.Match;
    if (isPrivateCourt || view === LobbyView.Practice)
        return isCourseRunning ? VenueScreen.Course : VenueScreen.Practice;
    if (view === LobbyView.Menu) return VenueScreen.Home;
    return VenueScreen.Match;
}

/** What this world says of where its page stands. */
export function readVenueFacts(world: World): VenueFacts {
    return {
        view: findLobby(world)?.get(LobbyTrait)?.view,
        isPrivateCourt: isOnPrivateCourt(world),
        isCourseRunning:
            readPracticeActivity(world).activity ===
            PracticeActivity.FlightCourse,
        isMatchLive: isMatchActive(world),
    };
}

/** The world's own screen. The cars read this one, since they stay in play
 *  after a player leaves. The scenery reads `useBeachScreen`. */
export function readVenueScreen(world: World): VenueScreen {
    return pickVenueScreen(readVenueFacts(world));
}

/** A leaver sees the home camera while the world still shows the match.
 *  Private setup keeps the match's screen. The venue and the sky read
 *  `useSceneWhere` too, which gives setup the beach's pieces and light. */
export function pickBeachScreen(screen: VenueScreen, isLeaverHome: boolean) {
    return isLeaverHome ? VenueScreen.Home : screen;
}

/** Whether `screen` shows the court with a ball in play, where the world
 *  past the walls keeps quiet. */
export function isBallScreen(screen: VenueScreen): boolean {
    return screen === VenueScreen.Match || screen === VenueScreen.Practice;
}

/** The pieces that show on the same screens, and those screens. */
export interface ScreenGroup<Piece> {
    screens: readonly VenueScreen[];
    members: Piece[];
}

/** The pieces by the screens that switch them on: the first group holds
 *  every piece that shows everywhere, even when it is empty, and each other
 *  group one set of screens, in the order the set first appears. */
export function groupByScreens<
    Piece extends { screens?: readonly VenueScreen[] },
>(pieces: readonly Piece[]): ScreenGroup<Piece>[] {
    const everywhere: ScreenGroup<Piece> = {
        screens: everyScreen,
        members: [],
    };
    const others = new Map<string, ScreenGroup<Piece>>();
    for (const piece of pieces) {
        const screens = everyScreen.filter(
            (screen) => !piece.screens || piece.screens.includes(screen),
        );
        if (screens.length === everyScreen.length) {
            everywhere.members.push(piece);
            continue;
        }
        const key = screens.join(",");
        const group = others.get(key) ?? { screens, members: [] };
        group.members.push(piece);
        others.set(key, group);
    }
    return [everywhere, ...others.values()];
}
