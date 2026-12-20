import { addAfterEffect } from "@react-three/fiber";
import { transitionScene, useLoading, useLoadingHold } from "@spawnite/engine";
import { createContext, useLayoutEffect } from "react";
import { create } from "zustand";
import { useRailTab, type RailTab } from "../../lobby/homeRail";
import type { PreviewLook } from "./showroomLook";
import type { ShowroomSetup } from "./showroomSetup";
import { useShowroom } from "./showroomState";
import type { Stage } from "./useStage";

// The camera and car commit separately from the HUD. Only the current
// visit can release the controls when transitions overlap.
interface StudioOpening {
    finish: (() => void) | null;
    /** Ends an opening the player gave up, and puts its page back. */
    cancel: (() => void) | null;
    /** The destination the canvas still draws while another opens. */
    leftTab: RailTab | null;
    /** Ends a change of car in the open studio, whose page stays up. */
    endChange: (() => void) | null;
    camera: StudioCamera | null;
    car: StudioCarCommit | null;
}

interface StudioCamera {
    setup: ShowroomSetup;
}

/** The stage the canvas holds: its car, or no car for a file on its way. */
interface StudioCarCommit {
    look: PreviewLook;
    hasCar: boolean;
}

const useOpening = create<StudioOpening>(() => ({
    finish: null,
    cancel: null,
    leftTab: null,
    endChange: null,
    camera: null,
    car: null,
}));

export function isStudioOpening() {
    return useOpening.getState().finish !== null;
}

/** Whether the canvas has yet to show the car the page names, so a turn or
 * a boost would play unseen. */
export function isStudioBusy() {
    const { finish, endChange } = useOpening.getState();
    return !!finish || !!endChange || !useShowroom.getState().hasCar;
}

/** Whether the canvas shows the stage the page names. */
export function useStudioDrawn() {
    return useOpening(
        ({ finish, endChange }) => finish === null && endChange === null,
    );
}

/** Whether another car is on its way into the open studio. */
export function useStudioChanging() {
    return useOpening((state) => state.endChange !== null);
}

/** Gives up the opening, so the page the canvas still draws is current
 *  again. */
export function cancelStudioOpening() {
    useOpening.getState().cancel?.();
}

/** The destination on the screen: the one the player leaves, until the
 *  canvas has drawn the next one. */
export function useDrawnTab(): RailTab {
    const tab = useRailTab((state) => state.tab);
    return useOpening((state) => state.leftTab) ?? tab;
}

/** Whether this page only waits for the next one to draw. Its controls stay
 *  on the screen, and it no longer drives the studio. */
export const LeavingPageContext = createContext(false);

export function cancelStudioChange() {
    useOpening.getState().endChange?.();
}

/** Retire this page's visit on exit, never the one that replaced it. */
export function useStudioPending() {
    const finish = useOpening((state) => state.finish);
    useLayoutEffect(() => finish ?? undefined, [finish]);
    return finish !== null;
}

export function commitStudioCamera(setup: ShowroomSetup) {
    const camera: StudioCamera = { setup };
    useOpening.setState({ camera });
    return () => {
        if (useOpening.getState().camera === camera)
            useOpening.setState({ camera: null });
    };
}

export function commitStudioCar(look: PreviewLook, hasCar = true) {
    const car: StudioCarCommit = { look, hasCar };
    useOpening.setState({ car });
    return () => {
        if (useOpening.getState().car === car)
            useOpening.setState({ car: null });
    };
}

/** Hold only the setup. The renderer needs that hold released to draw. */
export function useStudioSetup(
    { setup, look, hasCar }: Stage,
    isLeaving: boolean,
) {
    const pending = useOpening(({ finish, endChange, camera, car }) => {
        if (isLeaving) return false;
        const isCarHere = car?.look === look && car.hasCar === hasCar;
        if (finish) return camera?.setup !== setup || !isCarHere;
        return endChange !== null && !isCarHere;
    });
    useLoadingHold("the studio camera and car", pending);
}

/** Whether the canvas holds the stage the page last set. */
function isStageCommitted() {
    const { look, hasCar } = useShowroom.getState();
    const { car } = useOpening.getState();
    return car?.look === look && car.hasCar === hasCar;
}

interface SceneWaitOptions {
    scene: string;
    isReady: () => boolean;
    onDrawn: () => void;
}

/** What a draw of the stage says of where it lands. */
interface StudioRenderer {
    domElement: HTMLCanvasElement;
    getOutputRenderTarget?: () => unknown;
}

/** Told of each draw of the stage on the page's own canvas. */
let onStudioDraw: (() => void) | null = null;

/** The stage calls this as `renderer` draws it. While another scene holds the
 *  canvas, the engine draws the stage out of sight to build its programs, and
 *  those draws do not count. */
export function seeStudioDraw(renderer: StudioRenderer) {
    const target = renderer.getOutputRenderTarget?.() ?? null;
    if (renderer.domElement.isConnected && target === null) onStudioDraw?.();
}

/** Calls `onDrawn` in the first frame that shows the new stage, after its
 * last draw, so the page changes with its picture. Where no frame draws the
 * stage, the ordinary transition stays in charge. */
function followStudio({ scene, isReady, onDrawn }: SceneWaitOptions) {
    const canDraw = () => {
        const {
            loading,
            covered,
            isChanging,
            settled,
            shadersCompiled,
            mountedScene,
        } = useLoading.getState();
        return (
            isReady() &&
            isStageCommitted() &&
            mountedScene === scene &&
            isChanging &&
            settled &&
            shadersCompiled &&
            !loading &&
            !covered
        );
    };
    let isDrawn = false;
    const see = () => {
        isDrawn = canDraw();
    };
    onStudioDraw = see;
    const stop = addAfterEffect(() => {
        if (isDrawn && canDraw()) onDrawn();
        isDrawn = false;
    });
    return () => {
        stop();
        if (onStudioDraw === see) onStudioDraw = null;
    };
}

/** Keep the previous picture, and the page over it, until the new view has
 * been drawn. Only the menu opens early. The engine still measures steady
 * frames. `undo` takes `update` back where the player cancels. */
export function openStudio(update: () => void, undo: () => void) {
    if (isStudioOpening()) return;
    // A standalone menu with no scene has no canvas to wait for.
    const scene = useLoading.getState().mountedScene;
    if (scene === null) {
        update();
        return;
    }
    const current = () => useOpening.getState().finish === finish;
    const finish = () => {
        if (!current()) return;
        stop();
        useOpening.setState({
            finish: null,
            cancel: null,
            leftTab: null,
            camera: null,
        });
    };
    const cancel = () => {
        if (!current()) return;
        finish();
        undo();
    };
    cancelStudioChange();
    useOpening.setState({
        finish,
        cancel,
        leftTab: useRailTab.getState().tab,
    });
    const stop = followStudio({
        scene,
        isReady: () => {
            const { isShown, setup } = useShowroom.getState();
            const { camera } = useOpening.getState();
            return current() && isShown && camera?.setup === setup;
        },
        onDrawn: finish,
    });
    void transitionScene(
        () => {
            if (current()) update();
        },
        { screen: false },
    ).then(finish, (error) => {
        finish();
        console.error("Could not open the studio", error);
    });
}

/** Runs `update`, which puts another car in the open studio. The canvas
 * keeps the earlier car until every part of the new one can draw, and the
 * page keeps its controls. Returns what drops an update not yet run. */
export function changeStudio(update: () => void) {
    const scene = useLoading.getState().mountedScene;
    // An opening already holds the canvas until the stage is whole.
    if (scene === null || isStudioOpening()) {
        update();
        return () => undefined;
    }
    let isDropped = false;
    const current = () => useOpening.getState().endChange === end;
    const end = () => {
        if (!current()) return;
        stop();
        useOpening.setState({ endChange: null });
    };
    cancelStudioChange();
    useOpening.setState({ endChange: end });
    const stop = followStudio({ scene, isReady: current, onDrawn: end });
    void transitionScene(
        () => {
            if (!isDropped && current()) update();
        },
        { screen: false },
    ).then(end, (error) => {
        end();
        console.error("Could not change the studio's car", error);
    });
    return () => {
        isDropped = true;
    };
}
