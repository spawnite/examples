import { cosine, sine } from "@spawnite/engine/core";
import type { CameraFieldOfView, World } from "@spawnite/engine";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { privateSideSeats, readPrivateSeatSpot } from "../../lobby/lobby";
import models from "../../models.json";
import { findLobby, LobbyTrait, LobbyView } from "../../lobby/lobbyRecord";
import { Side } from "../../rules/sides";
import { carBody } from "../car/carBodies";
import { createLobbyShot, type LobbyShot } from "./lobbyShot";

//  The private match setup's shot: the court side-on from the sideline,
//  the eye at about the cars' roofs, so Orange's pair stands on the left, Blue's on the
//  right and the centre stripe between them, as Rocket League's private match
//  lobby and a broadcast's wide shot show both teams at once. The seats
//  are fixed, so the shot depends only on the screen's shape: it stands as
//  near as lets every seat's car fit inside the centered 16:9 area, above
//  the setup's bar and below its title. It cuts in with the setup's
//  screen and holds on a resize: a glide from the home's shot behind the
//  car swept the net's mesh across the player's car and cut cars at the
//  screen's edge, and a menu's camera cuts as its screen does.

/** The shot's numbers. Estimates for the look check, from the setup's
 *  wireframe. */
export const privateStageNumbers = {
    /** The camera's vertical field of view where the page names none. */
    fieldOfViewDegrees: 58.7,
    /** How far the eye stands over the seats, as a share of its
     *  distance: low, so the cars stand against the wall and the sky, and
     *  each side's back car stands clear beside its front car. */
    rise: 0.16,
    /** Look past the centre stripe towards the wheel and the lookout. */
    turnDegrees: 4,
    /** The eye's least height over the sand, metres: about the cars'
     *  roofs, as the home's and the match end's eyes stand. */
    lowestEye: 0.9,
    /** The eye's greatest height, metres: a narrow window stands the eye
     *  further back, and it stays at the roofs rather than rising. */
    highestEye: 1,
    /** The look's least and greatest degrees up from level, so a window
     *  whose lens sees far above and below still looks as the family
     *  does. */
    lowestLook: -2.5,
    highestLook: 7,
    /** The share of the centered 16:9 area's half-width the seats keep
     *  inside, so a plate over the outer car stays on the screen. */
    acrossShare: 0.78,
    /** The band, -1 at the screen's bottom and 1 at its top, the cars keep
     *  inside: above the bar, and below the side heads with room for the
     *  plates. */
    lowest: -0.5,
    highest: 0.15,
    nearestMetres: 3,
    farthestMetres: 60,
    stepMetres: 0.25,
};

/** The stock car's box, metres: half its length, lamps included, and
 *  centred on the car as it is drawn, half its width, and its roof's
 *  height over the sand, tyres on it. Each seat keeps this box inside the
 *  frame. */
const carBox = (() => {
    const { min, max } = models[carBody].bounds;
    return {
        halfLength: (max[2] - min[2]) / 2,
        halfWidth: Math.max(-min[0], max[0]),
        roofHeight: max[1] - min[1],
    };
})();

/** The aspect the menus keep to, centered on a wider screen. */
const menuAspect = 16 / 9;

//  Scratch, written in place.
const lens = new PerspectiveCamera();
const projected = new Vector3();
const corners: Vector3[] = [];
for (const side of [Side.Orange, Side.Blue])
    for (let seat = 0; seat < privateSideSeats; seat++) {
        const spot = readPrivateSeatSpot(side, seat);
        // Fit the turned cars, including the outer front and rear corners.
        for (const along of [-1, 1])
            for (const sideways of [-1, 1])
                for (const height of [0, 1])
                    corners.push(
                        new Vector3(
                            sideways * carBox.halfWidth,
                            height * carBox.roofHeight,
                            along * carBox.halfLength,
                        )
                            .applyAxisAngle(new Vector3(0, 1, 0), spot.yaw)
                            .add(new Vector3(spot.x, 0, spot.z)),
                    );
    }

/** Aims `lens` from `shot.eye` at `shot.target`. */
function aim(shot: LobbyShot) {
    lens.position.copy(shot.eye);
    lens.lookAt(shot.target);
    lens.updateMatrixWorld();
}

/** The lowest and the highest the seats' boxes land on the screen, and
 *  the widest across, as `lens` sees them. */
function readSpan() {
    let lowest = Infinity;
    let highest = -Infinity;
    let across = 0;
    for (const corner of corners) {
        projected.copy(corner).project(lens);
        lowest = Math.min(lowest, projected.y);
        highest = Math.max(highest, projected.y);
        across = Math.max(across, Math.abs(projected.x));
    }
    return { lowest, highest, across };
}

/** Writes into `shot` the setup's shot for a screen of `aspect`: the
 *  nearest eye on the sideline from which every seat fits the band and
 *  the centered 16:9 area, aimed so the seats stand in the band's
 *  middle. */
export function placePrivateStageShot(
    shot: LobbyShot,
    {
        aspect,
        fieldOfViewDegrees,
    }: { aspect: number; fieldOfViewDegrees?: number },
) {
    const numbers = privateStageNumbers;
    lens.fov = fieldOfViewDegrees ?? numbers.fieldOfViewDegrees;
    lens.aspect = aspect;
    lens.updateProjectionMatrix();
    const halfHeight = Math.tan(MathUtils.degToRad(lens.fov) / 2);
    const acrossMost =
        numbers.acrossShare * Math.min(1, menuAspect / Math.max(aspect, 0.1));
    const turn = MathUtils.degToRad(numbers.turnDegrees);
    const middle = (numbers.lowest + numbers.highest) / 2;
    for (
        let distance = numbers.nearestMetres;
        distance <= numbers.farthestMetres;
        distance += numbers.stepMetres
    ) {
        const eyeHeight = MathUtils.clamp(
            distance * numbers.rise,
            numbers.lowestEye,
            numbers.highestEye,
        );
        shot.eye.set(
            -distance * sine(turn),
            eyeHeight,
            distance * cosine(turn),
        );
        shot.target.set(0, carBox.roofHeight / 2, 0);
        //  Tilts the look until the seats' middle stands at the band's: a
        //  few steps, each the height the miss spans at the seats.
        for (let step = 0; step < 4; step++) {
            aim(shot);
            const span = readSpan();
            const miss = (span.lowest + span.highest) / 2 - middle;
            shot.target.y += miss * halfHeight * distance;
        }
        //  Within the family's pitch, the target on the court's middle.
        const rise = (shot.target.y - eyeHeight) / distance;
        shot.target.y =
            eyeHeight +
            distance *
                MathUtils.clamp(
                    rise,
                    Math.tan(MathUtils.degToRad(numbers.lowestLook)),
                    Math.tan(MathUtils.degToRad(numbers.highestLook)),
                );
        aim(shot);
        const span = readSpan();
        if (
            span.across < acrossMost &&
            span.lowest > numbers.lowest &&
            span.highest < numbers.highest
        )
            return shot;
    }
    return shot;
}

/** The setup's lens, 90 degrees across a 16:9 screen, the vertical lens
 *  its shot is placed for. Fixed, as the home's is, so the player's Field
 *  of view moves the chase camera alone and the setup's eye stays at the
 *  cars' roofs: at 60 the shot would stand back and rise, and at 110 it
 *  would look down. */
export const stageLens: CameraFieldOfView = {
    degrees: 90,
    min: 90,
    max: 90,
    fixed: true,
};

/** Whether the setup showed last frame, so the camera that follows it
 *  knows when it closes. */
export interface StageCameraHold {
    isShown: boolean;
}

export function createStageCameraHold(): StageCameraHold {
    return { isShown: false };
}

/** Whether this world shows the private match's setup. */
export function isPrivateStage(world: World): boolean {
    return findLobby(world)?.get(LobbyTrait)?.view === LobbyView.PrivateSetup;
}

/** What the setup's camera reads of the page's lens. */
export interface StageLens {
    fieldOfViewDegrees: number;
    aspect: number;
}

//  The shot for the last screen shape, placed again only when it changes.
const goal = createLobbyShot();
const goalFor = { aspect: 0, fieldOfViewDegrees: 0 };

/** Writes the setup's shot for `lens` into `out`, the frame it opens and
 *  every frame after. */
export function placeStageFrame(
    hold: StageCameraHold,
    lens: StageLens,
    out: LobbyShot,
) {
    if (
        goalFor.aspect !== lens.aspect ||
        goalFor.fieldOfViewDegrees !== lens.fieldOfViewDegrees
    ) {
        placePrivateStageShot(goal, lens);
        goalFor.aspect = lens.aspect;
        goalFor.fieldOfViewDegrees = lens.fieldOfViewDegrees;
    }
    hold.isShown = true;
    out.eye.copy(goal.eye);
    out.target.copy(goal.target);
}

/** Writes the setup's eye and target into `out` for this frame and
 *  answers true; false where the setup does not show. */
export function placePrivateStageCamera(
    world: World,
    hold: StageCameraHold,
    lens: StageLens,
    out: LobbyShot,
): boolean {
    if (!isPrivateStage(world)) {
        hold.isShown = false;
        return false;
    }
    placeStageFrame(hold, lens, out);
    return true;
}
