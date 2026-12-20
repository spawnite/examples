import { Vector3 } from "three";
import type { ShowroomLens } from "../../hud/carPreview/showroomShot";
import { placeShowroomCamera } from "../../hud/carPreview/showroomState";
import { HomePage, useHomePage } from "../../lobby/homePage";
import { RailTab, useRailTab } from "../../lobby/homeRail";
import { MatchPhase } from "../../rules/matchState";
import type { CarEyePlace } from "./carEye";

//  The shots that take the car's camera from the chase: the showroom's
//  while the shop or the garage shows it outside a live rally, over the
//  winners' at a match's end.

/** Practice shares Home's tab. A rail step changes the destination before
 *  the page resets, so Rank must ignore the page left behind. */
export function isPracticeShot() {
    return (
        useRailTab.getState().tab === RailTab.Home &&
        useHomePage.getState().page === HomePage.Training
    );
}

/** What the camera's held shots kept from the last frame. */
export interface HeldShot {
    /** Whether a shot held the camera the last frame. */
    isHeld: boolean;
    /** Whether this frame let go of a shot the last frame held, so the
     *  chase comes back behind the car with nothing eased from it. */
    isReleased: boolean;
    /** The showroom's eye and target, written in place. */
    showroom: CarEyePlace;
}

export function createHeldShot(): HeldShot {
    return {
        isHeld: false,
        isReleased: false,
        showroom: { eye: new Vector3(), target: new Vector3() },
    };
}

/** The phases of a live match, from the countdown to a point's flash,
 *  where the chase keeps the camera whatever page is open. */
const livePhases: ReadonlySet<MatchPhase> = new Set([
    MatchPhase.Countdown,
    MatchPhase.Playing,
    MatchPhase.Point,
]);

/** What a frame gives the held shot. */
export interface HeldShotInput {
    /** The winners' shot or the last chase view held until they draw.
     *  Null while the chase still follows play. */
    end: CarEyePlace | null;
    lens: ShowroomLens;
    /** The match's phase, `MatchPhase.Off` with no match. */
    phase: MatchPhase;
    /** The rail's open destination while the home shows, or null off the
     *  home. Only the Garage and Shop leave the stage. */
    tab: RailTab | null;
}

/** The shot that holds the camera this frame: the showroom's while it
 *  shows, `phase` is no live match's and `tab` is the Garage, Shop or null,
 *  else the match end's held chase view or winners' shot, or null for
 *  the live chase. */
export function placeHeldShot(
    held: HeldShot,
    { end, lens, phase, tab }: HeldShotInput,
): CarEyePlace | null {
    const shot =
        !livePhases.has(phase) &&
        (tab === null || tab === RailTab.Garage || tab === RailTab.Shop) &&
        placeShowroomCamera(lens, held.showroom)
            ? held.showroom
            : end;
    held.isReleased = held.isHeld && !shot;
    held.isHeld = !!shot;
    return shot;
}
