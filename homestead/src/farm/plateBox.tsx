import { useFrame, useThree } from "@react-three/fiber";
import { Stack, type Position } from "@spawnite/engine";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type RefObject,
} from "react";
import { Vector3 } from "three";

/** A goal plate's box on the page, in CSS pixels: the edges its column
 *  keeps a marker's picture from. */
export interface PlateBox {
    left: number;
    right: number;
    bottom: number;
}

/** What a frame compares a marker's picture against, measured as the
 *  plates, the canvas and the window resize, never each frame. */
export const plateLayout = {
    /** Each goal plate on the page, the goal's, a gate's and a moment's,
     *  with its box. */
    boxes: new Map<HTMLElement, PlateBox>(),
    /** The canvas's top left on the page. */
    canvasLeft: 0,
    canvasTop: 0,
    /** The page's root font size, which the player's text size sets. */
    rootFontSize: 16,
};

/** A plate not measured yet, which no point stands under. */
const unmeasured: PlateBox = {
    left: Infinity,
    right: -Infinity,
    bottom: -Infinity,
};

/** The game's canvas, on whose box the frame places its projection. */
let canvas: HTMLCanvasElement | null = null;

/** Reads every box a frame compares against. */
function measurePlates() {
    for (const plate of plateLayout.boxes.keys()) {
        const { left, right, bottom } = plate.getBoundingClientRect();
        plateLayout.boxes.set(plate, { left, right, bottom });
    }
    if (canvas) {
        const { left, top } = canvas.getBoundingClientRect();
        plateLayout.canvasLeft = left;
        plateLayout.canvasTop = top;
    }
    plateLayout.rootFontSize = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
    );
}

let sizes: ResizeObserver | undefined;
let joins: MutationObserver | undefined;

//  ponytail: an app inset that moves a cell without resizing it is read
//  at the next resize, as the engine's screen layer does; watch the
//  insets if a shell comes to move one in play.
/** Watches the canvas, each plate's slot cell and every Panel in it, as
 *  the engine's corner row does, and reads every box now. A Panel that
 *  joins or leaves a cell above a plate moves it without resizing it, so
 *  a join reads the boxes and watches again. A page with no
 *  `ResizeObserver`, as jsdom is, watches nothing. */
function watchLayout() {
    if (typeof ResizeObserver === "undefined") return;
    if (!sizes || !joins) {
        sizes = new ResizeObserver(measurePlates);
        joins = new MutationObserver(watchLayout);
        window.addEventListener("resize", measurePlates);
    }
    sizes.disconnect();
    joins.disconnect();
    if (canvas) sizes.observe(canvas);
    for (const plate of plateLayout.boxes.keys()) {
        const cell = plate.closest<HTMLElement>("[data-slot]");
        if (!cell) {
            sizes.observe(plate);
            continue;
        }
        sizes.observe(cell);
        //  A Panel's host joins the cell empty, and its Panel mounts
        //  into it after.
        joins.observe(cell, { childList: true });
        for (const host of cell.children)
            joins.observe(host, { childList: true });
        for (const panel of cell.querySelectorAll("[data-slot-panel]"))
            sizes.observe(panel);
    }
    measurePlates();
}

/** Keeps the plate `child` stands in, its parent, until it unmounts,
 *  and hands it to `plateRef` where one is given. */
function addGoalPlate(
    child: HTMLElement | null,
    plateRef: RefObject<HTMLElement | null> | undefined,
) {
    const plate = child?.parentElement;
    if (!plate) return;
    plateLayout.boxes.set(plate, unmeasured);
    if (plateRef) plateRef.current = plate;
    watchLayout();
    return () => {
        plateLayout.boxes.delete(plate);
        if (plateRef?.current === plate) plateRef.current = null;
        watchLayout();
    };
}

/** What `PlateBoxMark` takes. */
export interface PlateBoxMarkProps {
    /** A ref the plate is handed to, such as for a `HudMarker` round it. */
    plateRef?: RefObject<HTMLElement | null>;
}

/** Marks the goal plate it stands in as a box a marker's picture keeps
 *  clear of. Empty, so laid out as if absent. */
export function PlateBoxMark({ plateRef }: PlateBoxMarkProps) {
    const mark = useCallback(
        (child: HTMLElement | null) => addGoalPlate(child, plateRef),
        [plateRef],
    );
    return (
        <Stack ref={mark} gap="none">
            {null}
        </Stack>
    );
}

/** Watches the game's canvas, once for its life. */
function watchCanvas(element: HTMLCanvasElement) {
    if (canvas === element) return;
    canvas = element;
    watchLayout();
}

//  ponytail: half the picture's plate, 2.25rem with its rim, and a gap,
//  not its measured box; read the pane's box if a picture's size comes
//  to vary. In rem, so it grows with the player's text size as it does.
/** Root font sizes a picture's point keeps from a plate's column. */
const plateClearanceRem = 2;
/** The least it keeps, at a small text size, in CSS pixels: half a
 *  milestone's picture with its star, whose rim and badge do not shrink
 *  with the text, and the label layout's gap. */
const plateClearancePixels = 40;

//  Scratch for the frame, which allocates no three.js object.
const projected = new Vector3();

//  A goal's picture under the plate was pushed to the plate's edge by
//  its keep on the screen, where it read as a button on the plate. The
//  dog and the ring still lead there, as for a goal off the screen.
/** Whether a marker's picture, `height` metres over `at`, stands under
 *  a goal plate's column: its box, and the corner buttons over it to the
 *  top of the page. A frame projects and compares, and reads no box. */
export function useIsUnderPlate(at: Position | null, height: number) {
    const gl = useThree((state) => state.gl);
    useEffect(() => watchCanvas(gl.domElement), [gl]);
    const [isUnder, setIsUnder] = useState(false);
    const isUnderRef = useRef(false);
    useFrame(({ camera, size }) => {
        let isNow = false;
        if (at && plateLayout.boxes.size > 0) {
            projected.set(at[0], at[1] + height, at[2]).project(camera);
            const clearance = Math.max(
                plateClearanceRem * plateLayout.rootFontSize,
                plateClearancePixels,
            );
            const x =
                plateLayout.canvasLeft + ((projected.x + 1) / 2) * size.width;
            const y =
                plateLayout.canvasTop + ((1 - projected.y) / 2) * size.height;
            for (const box of plateLayout.boxes.values())
                isNow ||=
                    projected.z < 1 &&
                    x > box.left - clearance &&
                    x < box.right + clearance &&
                    y < box.bottom + clearance;
        }
        if (isNow === isUnderRef.current) return;
        isUnderRef.current = isNow;
        setIsUnder(isNow);
    });
    return isUnder;
}
