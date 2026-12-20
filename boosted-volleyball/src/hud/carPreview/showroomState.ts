import { cosine, sine } from "@spawnite/engine/core";
import { tuningDefaults } from "../../tuning/defaults";
import { stockSetup, type ShowroomSetup } from "./showroomSetup";
import { MathUtils } from "three";
import { create } from "zustand";
import { defaultCarNumber, defaultPaint } from "../../car/carLook";
import { PreviewScheme, type PreviewLook } from "./showroomLook";
import {
    placeShowroomShot,
    readBoostYaw,
    type ShowroomLens,
    type ShowroomShot,
} from "./showroomShot";

//  What the showroom shows, shared by the page that drives it and the car
//  it draws in the canvas: whether it shows, the look, the player's turn,
//  and the boost or effect a press plays.

interface WakeStart {
    at: number;
    amount: number;
}

/** The showroom as the page sets it. */
export interface ShowroomState {
    isShown: boolean;
    look: PreviewLook;
    setup: ShowroomSetup;
    /** False while the stage stands empty for a car's file. */
    hasCar: boolean;
    /** Radians the player turned the car from its rest. */
    turnRadians: number;
    /** The rest angle at the first manual turn. A tab change keeps it. */
    turnOriginDegrees: number | null;
    /** The page clock, ms, until which the car boosts. */
    boostUntil: number;
    /** Framing at a restart or cancellation, before the next ease. */
    wakeStart: WakeStart | null;
    /** When to return from the wider shot of a point effect, in page ms. */
    effectUntil: number;
    effectCount: number;
    /** Horizontal travel past the player's dead zone, from -1 to 1. */
    stickX: number;
}

export const useShowroom = create<ShowroomState>(() => ({
    isShown: false,
    setup: stockSetup,
    hasCar: true,
    look: {
        bodyKey: "stock",
        paint: defaultPaint,
        number: defaultCarNumber,
        scheme: PreviewScheme.Orange,
    },
    turnRadians: 0,
    turnOriginDegrees: null,
    boostUntil: 0,
    wakeStart: null,
    effectUntil: 0,
    effectCount: 0,
    stickX: 0,
}));

interface GarageViewOptions {
    /** Restrict the preview plume and its warm list to the stock car. */
    stockOnly?: boolean;
}

/** The Garage keeps its beach replay and a lighter trail for the stock car. */
export function useGarageView({ stockOnly = false }: GarageViewOptions = {}) {
    return useShowroom(
        ({ isShown, setup, look }) =>
            isShown &&
            !!setup.isGarage &&
            (!stockOnly || look.bodyKey === "stock"),
    );
}

/** Radians a second at full travel. Match the engine's showroom example. */
const turnSpeed = 2.5;

/** A held stick or key reports changes only. Keep turning between them.
 *  `keyTurn` is the held key's way, from -1 to 1. */
export function advanceTurn(seconds: number, keyTurn = 0) {
    const { stickX, effectUntil } = useShowroom.getState();
    const way = stickX || keyTurn;
    if (way && performance.now() >= effectUntil)
        addTurn(way * turnSpeed * seconds);
}

/** Turns the car by `radians` more, as a drag does. */
export function addTurn(radians: number) {
    const state = useShowroom.getState();
    const turn = {
        turnRadians: state.turnRadians + radians,
        turnOriginDegrees: state.turnOriginDegrees ?? state.setup.yawDegrees,
    };
    if (!state.boostUntil) {
        useShowroom.setState(turn);
        return;
    }
    useShowroom.setState({
        ...turn,
        boostUntil: 0,
        wakeStart: readWakeStart(state, performance.now()),
    });
}

/** Radians one press of the right stick turns the car: an eighth of a
 *  circle, so a few presses show every side. */
const pressTurn = Math.PI / 4;

/** Turns the car one step the way L does, and says whether it did. The car
 *  eases there. While a point effect's replay hides the car, it waits. */
export function turnByPress() {
    if (performance.now() < useShowroom.getState().effectUntil) return false;
    addTurn(pressTurn);
    return true;
}

/** Eases the car back to its shot's own angle. */
export function clearTurn() {
    useShowroom.setState({ turnRadians: 0, turnOriginDegrees: null });
}

/** How long a Preview boost press runs the boost, ms. */
export const boostPreviewMs = 1600;

/** Let the last spray pass before easing the view back to the
 * player's angle. The camera and the car follow the same clock. */
export const studioReturnMs = 780;

function readWakeStart(state: ShowroomState, at: number): WakeStart | null {
    const amount = readStudioWake(state, at);
    return amount > 0 ? { at, amount } : null;
}

/** Restart from the current framing, including during the return. */
export function startBoost() {
    const now = performance.now();
    useShowroom.setState({
        wakeStart: readWakeStart(useShowroom.getState(), now),
        boostUntil: now + boostPreviewMs,
    });
}

/** Fraction of the wide shot to show. A turn ends the plume immediately
 * but the camera still has to travel back from its current distance. */
export function readStudioWake(
    { boostUntil, wakeStart }: ShowroomState,
    now: number,
) {
    if (!boostUntil) {
        if (!wakeStart) return 0;
        return (
            wakeStart.amount *
            (1 - MathUtils.smootherstep(now - wakeStart.at, 0, 600))
        );
    }
    const remaining = boostUntil - now;
    const pullBack = MathUtils.smootherstep(boostPreviewMs - remaining, 0, 600);
    return (
        MathUtils.lerp(wakeStart?.amount ?? 0, 1, pullBack) *
        MathUtils.smootherstep(remaining, -studioReturnMs, -120)
    );
}

/** The car drives into its place on the floor so the wake has a path.
 *  The eye travels with it. Both read the same run from the page clock. */
export const previewSpeed = 2.8;

export function readRunDistance(boostUntil: number) {
    return (Math.max(0, boostUntil - performance.now()) * previewSpeed) / 1000;
}

/** The camera and the burst share this patch of open sand in the Garage. */
export const effectSpot = {
    x: 33,
    y: tuningDefaults.ballRadius,
    z: -45.5,
};

/** Writes the showroom's shot into `out` and answers true while the shop
 *  or the garage shows the showroom, else false: the car camera's read. */
export function placeShowroomCamera(
    lens: ShowroomLens,
    out: ShowroomShot,
): boolean {
    const state = useShowroom.getState();
    const { isShown, effectUntil, setup, boostUntil } = state;
    if (!isShown) return false;
    if (setup.isEffect || effectUntil > performance.now()) {
        const halfWidth = setup.isEffect ? 10.8 : 7.8;
        const halfAngle = (lens.fieldOfViewDegrees * Math.PI) / 360;
        const distance =
            (halfWidth * cosine(halfAngle)) /
            (sine(halfAngle) * Math.min(lens.aspect, 16 / 9));
        if (setup.isEffect) {
            const x = setup.place.x - setup.frameX * halfWidth;
            out.eye.set(x, setup.height, setup.place.z + distance);
            out.target.set(x, 2.45, setup.place.z);
            return true;
        }
        const z = effectSpot.z - setup.frameX * halfWidth;
        out.eye.set(effectSpot.x - distance, 4.4, z);
        out.target.set(effectSpot.x, 2.55, z);
        return true;
    }
    placeShowroomShot(
        out,
        lens,
        setup,
        readStudioWake(state, performance.now()),
    );
    const behind = readRunDistance(boostUntil);
    if (behind === 0) return true;
    const yaw = readBoostYaw(setup);
    const x = behind * sine(yaw);
    const z = behind * cosine(yaw);
    out.eye.x += x;
    out.target.x += x;
    out.eye.z += z;
    out.target.z += z;
    return true;
}
