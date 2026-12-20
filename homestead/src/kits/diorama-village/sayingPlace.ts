import { useFrame } from "@react-three/fiber";
import {
    readTrait,
    TransformTrait,
    useCharacter,
    type ReadonlyVector3,
} from "@spawnite/engine";
import { useId, useRef, useState, type RefObject } from "react";
import { Vector3, type Camera, type Group } from "three";

/** A box on the screen, in CSS pixels. */
export interface SayingBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** Pixels between a raised bubble's foot and the top of the character. */
const raiseGap = 4;

/** The pixels a bubble rises so its foot clears the top of the player's
 *  `character`, or none where the two do not meet. */
export function readSayingRaise(bubble: SayingBox, character: SayingBox) {
    const isOver =
        bubble.left < character.right &&
        bubble.right > character.left &&
        bubble.top < character.bottom &&
        bubble.bottom > character.top;
    return isOver ? Math.ceil(bubble.bottom - character.top + raiseGap) : 0;
}

/** What `readNeededRaise` takes. */
export interface NeededRaiseOptions {
    /** The bubble where the layout drew it, raised. */
    drawn: SayingBox;
    /** The pixels it stands raised now. */
    raisedPixels: number;
    /** The player's character. */
    character: SayingBox;
}

/** What `readMostRaise` takes. */
export interface MostRaiseOptions {
    /** The speaker's point, unraised, from the page's top. */
    speakerY: number;
    /** The canvas's top on the page. */
    screenTop: number;
}

/** Pixels a raised point keeps inside the screen's top edge: past the
 *  4 px the engine's layout asks of a hidden pane before it shows it. */
const edgeGap = 6;

/** The most a bubble's point rises: the engine hides a pane whose point
 *  leaves the screen, so the raised point stays inside its top edge. */
export function readMostRaise({ speakerY, screenTop }: MostRaiseOptions) {
    return Math.max(0, Math.floor(speakerY - screenTop) - edgeGap);
}

/** What `fitRaiseOnScreen` takes. */
export interface OnScreenRaiseOptions {
    /** The metres the point would rise. */
    raise: number;
    /** Where the point raised by some metres lands, from the page's top. */
    readAnchorY: (raise: number) => number;
    /** The canvas's top on the page. */
    screenTop: number;
}

/** Halvings that find the most raise on the screen, to a thousandth of
 *  the raise asked. */
const fitSteps = 10;

/** The most of `raise` whose point still lands `edgeGap` inside the
 *  screen's top. A camera that looks down draws each metre of a rise over
 *  more pixels than the last, so the pixels a metre at the speaker cannot
 *  say it, and the point is projected. */
export function fitRaiseOnScreen({
    raise,
    readAnchorY,
    screenTop,
}: OnScreenRaiseOptions) {
    const limit = screenTop + edgeGap;
    if (readAnchorY(raise) >= limit) return raise;
    let low = 0;
    let high = raise;
    for (let step = 0; step < fitSteps; step++) {
        const middle = (low + high) / 2;
        if (readAnchorY(middle) >= limit) low = middle;
        else high = middle;
    }
    return low;
}

/** The pixels a bubble's point rises: what its home needs to clear the
 *  character, or more where the layout drew the raised bubble back over
 *  the character, as between a press plate and a tag, and no less while
 *  the bubble stands over the character's column. */
export function readNeededRaise({
    drawn,
    raisedPixels,
    character,
}: NeededRaiseOptions) {
    const home = readSayingRaise(
        {
            ...drawn,
            top: drawn.top + raisedPixels,
            bottom: drawn.bottom + raisedPixels,
        },
        character,
    );
    const over = readSayingRaise(drawn, character);
    //  The layout may have lifted it further, as over a press plate, which
    //  at no raise would push it back down: while the bubble stands over
    //  the character's column, the raise holds.
    // ponytail: where the pane would stand at no raise is guessed from the
    // drawn box, since only the engine's layout knows it. The layout
    // counting the player's character as an obstacle replaces the guess.
    const isOverColumn =
        drawn.left < character.right && drawn.right > character.left;
    return Math.max(
        home,
        over > 0 ? raisedPixels + over : 0,
        isOverColumn ? raisedPixels : 0,
    );
}

/** What `isSpeakerOutOfView` takes. */
export interface SpeakerViewOptions {
    /** The speaker's point, unraised, in CSS pixels on the page. */
    point: { x: number; y: number };
    /** The canvas's box on the page. */
    screen: SayingBox;
    /** The shown slot Panels' boxes on the page. */
    panels: readonly SayingBox[];
}

//  The engine hides a kept pane once its point leaves the screen, as
//  MapLibre hides a symbol that cannot stand whole. A point under a slot
//  Panel, such as the corner's buttons, stays on the screen, and the
//  layout moves the pane down or across, away from a speaker no one sees:
//  a line with no one to say it. It reads the speaker alone, never where
//  the pane stands, since a hidden pane drops out of the layout.
/** Whether the speaker's point, unraised, lies past the screen's edge or
 *  under a slot Panel, where the player sees no one say the line, so the
 *  line hides. */
export function isSpeakerOutOfView({
    point,
    screen,
    panels,
}: SpeakerViewOptions) {
    return (
        point.x < screen.left ||
        point.y < screen.top ||
        point.x > screen.right ||
        point.y > screen.bottom ||
        panels.some(
            (panel) =>
                point.x >= panel.left &&
                point.x <= panel.right &&
                point.y >= panel.top &&
                point.y <= panel.bottom,
        )
    );
}

/** Seconds the character stays clear before a raised bubble comes down. */
const holdSeconds = 0.5;

/** A bubble's raise as held: the pixels, and when the character last
 *  came clear under it, or null while it covers the character or none
 *  is held. */
export interface HeldSayingRaise {
    pixels: number;
    clearAt: number | null;
}

/** The next raise held, from what clearing the character takes now: it
 *  grows at once and never shrinks while a raise is needed, so the bubble
 *  never bobs as the speaker walks past, and comes down once the
 *  character has been clear for `holdSeconds`. */
export function holdSayingRaise(
    held: HeldSayingRaise,
    needed: number,
    nowSeconds: number,
): HeldSayingRaise {
    if (needed > 0)
        return { pixels: Math.max(held.pixels, needed), clearAt: null };
    if (held.pixels === 0) return held;
    const clearAt = held.clearAt ?? nowSeconds;
    return nowSeconds - clearAt >= holdSeconds
        ? { pixels: 0, clearAt: null }
        : { pixels: held.pixels, clearAt };
}

/** No raise held. */
const noRaise: HeldSayingRaise = { pixels: 0, clearAt: null };

/** Metres over the character's feet the top of its sprite stands. */
const characterTop = 1.9;
/** Metres from the character's middle to each side of its sprite. */
const characterHalfWidth = 0.3;
/** Seconds between two reads of the bubble on the page. */
const readSeconds = 0.1;
/** Metres a new raise must differ by before the bubble moves to it. */
const raiseStep = 0.02;

const point = new Vector3();
const corner = new Vector3();
const side = new Vector3();

/** Where `vector` projects through `camera`, in CSS pixels on the page,
 *  over `canvas`. Writes into `vector`. */
function projectToPage(vector: Vector3, camera: Camera, canvas: DOMRect) {
    vector.project(camera);
    return {
        x: canvas.left + ((vector.x + 1) / 2) * canvas.width,
        y: canvas.top + ((1 - vector.y) / 2) * canvas.height,
    };
}

/** The box the player's character's sprite covers on the page, standing
 *  on `feet`. */
function readCharacterBox(
    feet: ReadonlyVector3,
    camera: Camera,
    canvas: DOMRect,
): SayingBox {
    const top = projectToPage(
        corner.set(feet.x, feet.y + characterTop, feet.z),
        camera,
        canvas,
    );
    const bottom = projectToPage(
        corner.set(feet.x, feet.y, feet.z),
        camera,
        canvas,
    );
    const right = projectToPage(
        side
            .setFromMatrixColumn(camera.matrixWorld, 0)
            .multiplyScalar(characterHalfWidth)
            .add(corner.set(feet.x, feet.y + characterTop, feet.z)),
        camera,
        canvas,
    );
    const halfWidth = Math.abs(right.x - top.x);
    return {
        left: top.x - halfWidth,
        right: top.x + halfWidth,
        top: top.y,
        bottom: bottom.y,
    };
}

/** The shown slot Panels' boxes on the page. */
function readSlotPanelBoxes() {
    return [...document.querySelectorAll("[data-slot-panel]")].map((panel) =>
        panel.getBoundingClientRect(),
    );
}

/** Where a bubble stands now: the metres its point rises, and whether it
 *  shows. */
interface SayingPlace {
    raise: number;
    isShown: boolean;
}

const unplaced: SayingPlace = { raise: 0, isShown: true };

//  The engine's label layout keeps a bubble on the screen and off the
//  other labels, but not off the player's character, so a speaker beside
//  the character covered it on a phone. Stardew Valley and Animal
//  Crossing stand a speaker's bubble over the speaker and never over the
//  player.
// ponytail: the second game-side patch over that gap, beside the press
// plates' lift in Homestead's prompt.ts. The layout counting the player's
// character as an obstacle, as it counts the slot Panels, removes both.
/** The marker class of a bubble's pane, the metres its point rises over
 *  `baseRef` so the bubble clears the player's character, and whether it
 *  shows, which it does while the player can see its speaker. Read from the
 *  pane on the page and the character projected through the camera, a
 *  few times a second. */
export function useSayingPlace(baseRef: RefObject<Group | null>) {
    const character = useCharacter();
    const mark = `saying-${useId().replaceAll(/[^\w-]/g, "")}`;
    const [place, setPlace] = useState(unplaced);
    const placeRef = useRef({ held: noRaise, readAt: 0, place: unplaced });
    useFrame(({ camera, gl, clock }) => {
        const now = clock.elapsedTime;
        const current = placeRef.current;
        if (now - placeRef.current.readAt < readSeconds) return;
        current.readAt = now;
        const feet =
            character && readTrait(character, TransformTrait)?.position;
        const base = baseRef.current;
        const pane = document.querySelector<HTMLElement>(`.${mark}`);
        const canvas = gl.domElement.getBoundingClientRect();
        let needed = 0;
        let pixelsPerMetre = 0;
        let isShown = true;
        let most = 0;
        if (base && pane) {
            base.getWorldPosition(point);
            //  The speaker's point, unraised: the raise is the inner group's.
            const speaker = projectToPage(point, camera, canvas);
            base.getWorldPosition(point);
            point.y += 1;
            pixelsPerMetre = speaker.y - projectToPage(point, camera, canvas).y;
            const box = pane.getBoundingClientRect();
            isShown = !isSpeakerOutOfView({
                point: speaker,
                screen: canvas,
                panels: readSlotPanelBoxes(),
            });
            most = readMostRaise({
                speakerY: speaker.y,
                screenTop: canvas.top,
            });
            if (feet && box.width > 0 && pixelsPerMetre > 0)
                needed = readNeededRaise({
                    drawn: box,
                    raisedPixels: current.place.raise * pixelsPerMetre,
                    character: readCharacterBox(feet, camera, canvas),
                });
        }
        current.held = holdSayingRaise(
            current.held,
            Math.min(needed, most),
            now,
        );
        //  A held lift drops to what keeps the point on the screen too.
        const pixels = Math.min(current.held.pixels, most);
        const raise =
            base && pixelsPerMetre > 0
                ? fitRaiseOnScreen({
                      raise: pixels / pixelsPerMetre,
                      readAnchorY: (metres) => {
                          base.getWorldPosition(point);
                          point.y += metres;
                          return projectToPage(point, camera, canvas).y;
                      },
                      screenTop: canvas.top,
                  })
                : 0;
        const was = current.place;
        const isMoved =
            raise === 0
                ? was.raise !== 0
                : Math.abs(raise - was.raise) > raiseStep;
        if (isMoved || isShown !== was.isShown) {
            current.place = { raise: isMoved ? raise : was.raise, isShown };
            setPlace(current.place);
        }
    });
    return { mark, ...place };
}
