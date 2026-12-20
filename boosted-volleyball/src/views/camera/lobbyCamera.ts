import type { World } from "@spawnite/engine";
import { MathUtils } from "three";
import { readPageLobbyView, LobbyView } from "../../lobby/lobbyRecord";
import { createLobbyShot, type LobbyShot } from "./lobbyShot";
import { isPracticeShot } from "./heldShot";
import {
    homeStage,
    placeStageShot,
    practiceStep,
    stageFrame,
} from "../lobby/lobbyStage";

const driftRate = 3.5;
const practiceMoveSeconds = 0.5;

/** The Home's lift on a short screen, in 1080p pixels, at most: what the
 *  smallest supported 16:9 frame, 360 pixels tall, needs to clear the party
 *  strip. Below it the lift stops growing, since more would push the rear
 *  tag toward the top bar. */
const mostLift = 80 / (360 / 1080) - 94;

/** Accelerate for a quarter of the move and coast through the middle.
 * This caps the speed of the long diagonal move past the parked cars. */
function easePracticeMove(time: number) {
    if (time < 0.25) return (8 * time ** 2) / 3;
    if (time > 0.75) return 1 - (8 * (1 - time) ** 2) / 3;
    return (4 * time - 0.5) / 3;
}

const pixelAtTarget =
    (2 *
        homeStage.eye.distanceTo(homeStage.target) *
        Math.tan(MathUtils.degToRad(homeStage.fieldOfView / 2))) /
    1920;

/** The camera's state across frames: where it stands now, whether the
 *  home showed last frame, and whether a held shot covers it, so its
 *  return cuts to the current framing rather than easing from a stale one. */
export interface LobbyCameraHold {
    isShown: boolean;
    isCovered: boolean;
    /** From Home (0) to Practice (1), reversible even mid-move. */
    practice: number;
    now: LobbyShot;
}

export function createLobbyCameraHold(): LobbyCameraHold {
    return {
        isShown: false,
        isCovered: false,
        practice: 0,
        now: createLobbyShot(),
    };
}

/** Marks a frame a held shot takes the camera, `isHome` whether the lobby
 *  still shows its home under it. Answers whether the home held the
 *  camera the frame before, so the chase's eased state is cleared then. */
export function coverLobbyCamera(hold: LobbyCameraHold, isHome: boolean) {
    const wasHome = hold.isShown && !hold.isCovered;
    if (!isHome) hold.isShown = false;
    hold.isCovered = hold.isShown;
    return wasHome;
}

//  Scratch, written in place each frame.
const shot = createLobbyShot();
const axes = ["x", "y", "z"] as const;

//  The stage reads whether the home shows through the lobby's own code,
//  from the world it draws.
stageFrame.isShownIn = isLobbyHome;

/** Whether this world shows the lobby's home: its menu, with no match on
 *  the lobby's own court. */
export function isLobbyHome(world: World): boolean {
    return readPageLobbyView(world) === LobbyView.Menu;
}

/** The camera and ball cues follow the local player. A player back at
 *  Home while a private match runs skips its end shot. A leader who
 *  left still sees the results to choose whether to play again. */
export function readPageHome(
    world: World,
    isLeaverHome: boolean,
): { isHome: boolean; isEndShown: boolean } {
    return {
        isHome: isLeaverHome || isLobbyHome(world),
        isEndShown: !isLeaverHome,
    };
}

/** Writes the Home shot's eye and target into `out` for this frame, eased
 *  from `hold`, and answers true; false where the home does not show.
 *  `isLeaverHome` says this page's player left a private match the lobby
 *  still plays. Their page draws a local car on the beach while the
 *  match cars stay on the court. */
export function placeLobbyCamera(
    world: World,
    hold: LobbyCameraHold,
    lens: {
        frameHeight: number;
        deltaSeconds: number;
        seconds: number;
        isLeaverHome: boolean;
        /** Reduced motion: the shot cuts in and holds, with no drift. */
        isStill: boolean;
    },
    out: LobbyShot,
): boolean {
    const isHome = isLobbyHome(world);
    if (!isHome && !lens.isLeaverHome) {
        hold.isShown = false;
        hold.isCovered = false;
        return false;
    }
    const destination = isPracticeShot() ? 1 : 0;
    if (lens.isStill || !hold.isShown || hold.isCovered) {
        hold.practice = destination;
    } else {
        const step = lens.deltaSeconds / practiceMoveSeconds;
        hold.practice = MathUtils.clamp(
            hold.practice + (destination ? step : -step),
            0,
            1,
        );
    }
    placeStageShot(shot, lens.isStill ? 0 : lens.seconds);
    // The tag and the party strip need 80 CSS pixels together at their
    // minimum font size. The full shot leaves 94 at 1080p. Aim lower on
    // small screens to lift the whole lineup without moving the sand.
    const unit = lens.frameHeight / 1080;
    const extra = MathUtils.clamp(80 / unit - 94, 0, mostLift);
    shot.target.y -= extra * pixelAtTarget;
    if (lens.isStill) {
        hold.now.eye.copy(shot.eye);
        hold.now.target.copy(shot.target);
        hold.isShown = true;
        hold.isCovered = false;
    } else easeLobbyCamera(hold, shot, lens.deltaSeconds);
    out.eye.copy(hold.now.eye);
    out.target.copy(hold.now.target);
    // Ease the page move separately from the drift so neither endpoint
    // trails the cards. The sand projection uses the same line of travel.
    const share = easePracticeMove(hold.practice);
    out.eye.addScaledVector(practiceStep, share);
    out.target.y = MathUtils.lerp(out.target.y, 4.33, share);
    out.target.z = MathUtils.lerp(out.target.z, -46.24, share);
    return true;
}

/** Cut straight to the current view on entry or return. */
export function easeLobbyCamera(
    hold: LobbyCameraHold,
    shot: Readonly<LobbyShot>,
    deltaSeconds: number,
) {
    if (!hold.isShown || hold.isCovered) {
        hold.isShown = true;
        hold.now.eye.copy(shot.eye);
        hold.now.target.copy(shot.target);
    }
    hold.isCovered = false;
    for (const axis of axes) {
        hold.now.eye[axis] = MathUtils.damp(
            hold.now.eye[axis],
            shot.eye[axis],
            driftRate,
            deltaSeconds,
        );
        hold.now.target[axis] = MathUtils.damp(
            hold.now.target[axis],
            shot.target[axis],
            driftRate,
            deltaSeconds,
        );
    }
}

/** The screen shape the home's menus and stage are composed for. */
const frameAspect = 16 / 9;

function scaleLensDegrees(degrees: number, scale: number) {
    const half = MathUtils.degToRad(degrees) / 2;
    return MathUtils.radToDeg(2 * Math.atan(Math.tan(half) * scale));
}

/** Fit the whole menu frame by widening the lens on narrow screens.
 *  Below square the engine already holds the width constant. */
function fitFrameDegrees(degrees: number, aspect: number) {
    if (!(aspect > 0) || aspect >= frameAspect) return degrees;
    return scaleLensDegrees(degrees, frameAspect / Math.max(aspect, 1));
}

/** Home and Practice show more beach on wider screens so the cars and
 *  tags keep their places inside the menus' centered 16:9 frame. */
export function readHomeLensDegrees(aspect: number) {
    return fitFrameDegrees(homeStage.fieldOfView, aspect);
}

/** Keep the Garage and Shop previews within their 2.4:1 composition. */
export function readShowroomLensDegrees(degrees: number, aspect: number) {
    const studioAspect = 2.4;
    return aspect > studioAspect
        ? scaleLensDegrees(degrees, studioAspect / aspect)
        : fitFrameDegrees(degrees, aspect);
}
