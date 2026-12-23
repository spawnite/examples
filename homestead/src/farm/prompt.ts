import { useFrame } from "@react-three/fiber";
import {
    InteractChoiceTrait,
    Slot,
    useCharacter,
    useEntity,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    type Entity,
} from "@spawnite/engine";
import { TransformTrait } from "@spawnite/engine/core";
import "./hudSizes.css";
import { createRef, useEffect, useRef, useSyncExternalStore } from "react";
import { MathUtils, Vector3 } from "three";
import { isAnyEnemyAwake } from "./areas";

/** A screen too short for the right column's whole stack, which needs
 *  about 510 px with the map, the coins, the pickup count, and the bag's,
 *  the ride's and the Attack's lines. There the ride and the Attack end
 *  the bag's row, and the count stands at the bottom middle. */
const shortScreenQuery = "(max-height: 540px)";

/** A screen as short as a phone held sideways, where the minimap takes a
 *  phone's 112 px and gives way to the stacks under it. */
const phoneHeightQuery = "(max-height: 480px)";

/** A screen as narrow as a phone held upright: under Tailwind's `sm`. */
const narrowScreenQuery = "(max-width: 639px)";

/** A screen held upright or near square, such as a tablet's. */
const uprightQuery = "(max-aspect-ratio: 5/4)";

/** A screen whose top row has no room for a centred card between the goal
 *  plate and the map: one as narrow as a phone held upright, under
 *  Tailwind's `sm`, or one held upright, where the map takes most of the
 *  top row's right half. */
const topCrowdedQuery = `${narrowScreenQuery}, ${uprightQuery}`;

/** An upright screen wider than a phone, from Tailwind's `sm` up: a
 *  tablet held upright, whose HUD a finger reaches at arm's length. */
const uprightTabletQuery = `(min-width: 640px) and ${uprightQuery}`;

/** Whether the screen matches `query`, read again as it changes. */
export function useIsScreen(query: string) {
    return useSyncExternalStore(
        (onChange) => {
            //  A page with no matchMedia, such as jsdom's, has no size to
            //  watch.
            if (typeof matchMedia !== "function") return () => undefined;
            const list = matchMedia(query);
            list.addEventListener("change", onChange);
            return () => list.removeEventListener("change", onChange);
        },
        () => typeof matchMedia === "function" && matchMedia(query).matches,
        () => false,
    );
}

/** Whether the screen is too short for the right column's whole stack. */
export const useIsShortScreen = () => useIsScreen(shortScreenQuery);

/** Whether the screen is as short as a phone held sideways. */
export const useIsPhoneHeight = () => useIsScreen(phoneHeightQuery);

/** Whether the top row has no room for a centred card, which then stands
 *  under the goal plate. */
export const useIsTopCrowded = () => useIsScreen(topCrowdedQuery);

/** Whether the screen is a tablet held upright. */
export const useIsUprightTablet = () => useIsScreen(uprightTabletQuery);

/** The root font size at a browser's default text size. */
const defaultRootFontSize = 16;

/** Calls `onChange` as the root font size changes, which no media query
 *  reads: a box 1rem wide, out of sight, resizes with it. */
function subscribeRootFontSize(onChange: () => void) {
    //  A page with no ResizeObserver, such as jsdom's, lays nothing out.
    if (typeof ResizeObserver !== "function") return () => undefined;
    const probe = document.createElement("div");
    probe.style.cssText =
        "position:absolute;visibility:hidden;width:1rem;height:0";
    document.body.append(probe);
    const observer = new ResizeObserver(onChange);
    observer.observe(probe);
    return () => {
        observer.disconnect();
        probe.remove();
    };
}

/** Whether the player's text size sets the root font above a browser's
 *  default, read again as it changes. */
export const useIsLargeText = () =>
    useSyncExternalStore(
        subscribeRootFontSize,
        () =>
            typeof document !== "undefined" &&
            Number.parseFloat(
                getComputedStyle(document.documentElement).fontSize,
            ) > defaultRootFontSize,
        () => false,
    );

//  Hay Day and Stardew Valley show one thing's card at the thing the
//  player stands at, and the plates of the buildings round it wait. So a
//  plate that tells a thing's state steps back while the player's press
//  would go to another thing, whose prompt and card then show alone.
/** Whether `player`'s press would go to a thing other than `owner`, so
 *  `owner`'s plate steps back. */
export function isAtOtherPress(player: Entity, owner: Entity) {
    const at = player.get(InteractChoiceTrait)?.interactable;
    return !!at && at !== owner;
}

/** Whether the player's press would go to a thing other than `owner`,
 *  this entity without it, read again as the press moves. */
export function useIsAtOtherPress(owner?: Entity) {
    const player = usePlayer();
    const entity = useEntity();
    //  Read for its rerender: the press `isAtOtherPress` reads.
    useTrait(player, InteractChoiceTrait);
    return !!player && isAtOtherPress(player, owner ?? entity);
}

/** The farm's prompts in its own look: a dark wooden plate with a straw
 *  rim, merged over Interact's own classes. */
export const farmPromptClass =
    "rounded-md border-2 border-[#c99a4a] bg-[#2a1a10]/85 px-2.5 py-1 text-[#fff1cf] shadow-[0_2px_0_#1a0f08]";

//  The night report's page is solid, so no prompt or marker under it
//  reads through its words; a panel of rows takes the same plate.
/** The farm's plate for a panel that holds words or rows: the prompts'
 *  rim and wood, solid. */
export const farmPanelClass =
    "rounded-md border-2 border-[#c99a4a] bg-[#2a1a10] text-[#fff1cf] shadow-[0_2px_0_#1a0f08]";

/** A key cap on a farm prompt's line: a dark letter on cream. The
 *  HUD's text draws a dark outline as a text shadow, which fills in a dark
 *  letter, so the cap clears it. */
export const farmKeyCapClass =
    "rounded bg-[#f3e6c8] px-1.5 font-bold text-[#3a2a18] [text-shadow:none]";

/** A coin chip's picture, sized by the screen rather than the text. */
export const farmChipIconClasses = { icon: "size-(--farm-chip-icon)" };

/** A finger's 44 px on a touch screen, as Apple's guidelines ask: the
 *  least a card on a press point's panel takes. */
export const touchTargetClass =
    "pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]";

/** The top left's order: the menu's and the chat's tiles, the goal plate
 *  under them, then the town's bag plate, then where the top row is
 *  crowded the arrival card, the dash's lesson and the ship's card. */
export const topLeftOrder = {
    buttons: 0,
    goal: 1,
    bag: 2,
    arrival: 3,
    lesson: 4,
    ship: 5,
} as const;

/** The top right's order: the map with its clock, then the coins' plate
 *  under it, then on an upright phone at large text the goal plate, the
 *  arrival card, the dash's lesson and the ship's order, as
 *  `useGoalColumnPlace` moves them. */
export const topRightOrder = {
    map: 0,
    coins: 1,
    goal: 2,
    arrival: 3,
    lesson: 4,
    ship: 5,
} as const;

/** The minimap's plate, the tallest piece of the top row. */
export const minimapPlateRef = createRef<HTMLDivElement>();

/** The minimap's column: its plate's row and the book's and the outfits'
 *  tiles under it, under which the bag's tray and page stop on a phone. */
export const minimapColumnRef = createRef<HTMLDivElement>();

/** A button's own wooden tile at the bottom right, `--farm-button`
 *  across, as Stardew Valley's and Hay Day's corner buttons stand apart:
 *  the plate's look at a size a thumb finds without looking. */
export const farmTileClass = `${farmPromptClass} size-(--farm-button) shrink-0 p-0`;

/** A less important tile, such as the book's: a step smaller than a
 *  thumb tile, its reach grown past its 2 px border to a finger's 44 px
 *  where it draws smaller. */
export const farmMinorTileClass = `${farmPromptClass} size-(--farm-minor-button) shrink-0 p-0 before:absolute before:-inset-[max(0px,calc((44px-var(--farm-minor-button))/2+2px))]`;

//  An upright tablet's short side is a desktop's, so the minor tile drew
//  at a desktop's 48 px on a screen held at arm's length and pressed by
//  a finger. There it takes the next step up, `--farm-small-button`'s
//  56 px, still under a thumb tile's 64.
/** The minor tile on an upright tablet: `--farm-minor-button` set to
 *  `--farm-small-button` on the tile, so its picture grows with it. */
const uprightTabletMinorTileClass = `${farmMinorTileClass} [--farm-minor-button:var(--farm-small-button)]`;

/** The minor tile's class for the screen it stands on. */
export const useFarmMinorTileClass = () =>
    useIsUprightTablet() ? uprightTabletMinorTileClass : farmMinorTileClass;

/** A tile at the top left, such as the menu's: the plate's look,
 *  `--farm-corner-button` across. */
export const farmCornerTileClass = `${farmPromptClass} size-(--farm-corner-button) shrink-0 p-0`;

/** The bottom middle's order: the combo's count over everything in the
 *  stack, then, on a short screen, the pickup count over the press
 *  points' panels and the skill bar, which take no order, so their cards
 *  keep their place as the counts come and go. */
export const bottomOrder = { combo: -2, count: -1 } as const;

/** The bottom right's order: a lesson's key over the buttons it rings,
 *  then what just landed in the bag, then the bag's, the book's and the
 *  outfits' buttons, then the ride
 *  button nearest the thumb. */
export const bottomRightOrder = {
    keyHint: 0,
    count: 1,
    buttons: 2,
    ride: 3,
} as const;

/** The goal tracker's width at the top left: as wide as its mission, and
 *  two of the screen's three columns at most. The map's frame, with the
 *  day dial inside its corner, can be wider than its column, on a phone
 *  and in an upright tablet's window, so the plate also stops a gap short
 *  of it: the three columns and their two gaps less the frame. The frame
 *  is `minimapSize`'s 256 HUD units and 12 px on a wide screen, and 124 px
 *  on an upright phone. On a short screen the coins' plate under the map
 *  keeps one line, wider than the map, so the plate stops short of that
 *  line instead: the three columns and their two 16 px gaps, less the
 *  line's two pictures, padding and gap at 1.4375 of `--farm-button`, its
 *  4 px of border, and 6.25rem for its words. Those are the gaps between
 *  each picture and its count, a balance of four digits, a reputation of
 *  three and half a rem to spare. A word longer than the
 *  plate's line, as "harbourmaster" beside its picture is on a narrow
 *  phone, breaks rather than run past the border, and every other word
 *  wraps whole. */
export const goalTrackerClass =
    "w-max max-w-[min(calc(200%+0.5rem),calc(300%_-_var(--hud-unit)_*_256_-_12px))] max-sm:max-w-[calc(300%-124px)] [@media(max-height:480px)]:max-w-[min(calc(200%+0.5rem),calc(300%_+_28px_-_var(--farm-button)_*_1.4375_-_6.25rem))] wrap-anywhere";

//  Interact centres its prompt on its height, and the plate keeps its
//  pixels while the camera zooms, so its lower half reached the hat at the
//  far zoom. Lifted by half its own height, its foot stands on the height.
/** The class that marks a press point's plate, which `PlateLift` finds. */
const pressPlateMark = "farm-press-plate";

//  On a mouse the plate is what the player clicks and the desktop keeps its
//  look, so only a touch screen hides it in a fight.
/** The class that hides a press plate on a touch screen while `PlateLift`
 *  says an enemy is awake. Hidden, its press still works and the label
 *  layout counts it for nothing; unset, it shows as its pane does. */
export const fightPlateClass =
    "pointer-coarse:[visibility:var(--farm-plate-shown,inherit)]";

/** A press point's prompt, standing on `readFarmPromptHeight`, raised by
 *  `PlateLift` while it would cover the farmer's face, and hidden on a
 *  touch screen while an enemy is awake. */
export const farmPressPromptClass = `${farmPromptClass} ${pressPlateMark} -translate-y-[calc(50%+var(--farm-plate-lift,0px))] ${fightPlateClass}`;

/** A box on the screen, in CSS pixels. */
export interface ScreenBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** Pixels between a lifted plate's foot and the farmer's head. */
const plateLiftGap = 4;

/** The pixels a plate rises so its foot clears the top of `face`, or none
 *  where the two do not meet. */
export function readPlateLift(plate: ScreenBox, face: ScreenBox) {
    return areBoxesOver(plate, face)
        ? Math.ceil(plate.bottom - face.top + plateLiftGap)
        : 0;
}

/** Whether two boxes on the screen meet. */
function areBoxesOver(a: ScreenBox, b: ScreenBox) {
    return (
        a.left < b.right &&
        a.right > b.left &&
        a.top < b.bottom &&
        a.bottom > b.top
    );
}

/** Seconds the face stays clear before a lifted plate comes down. */
export const plateLiftHoldSeconds = 0.5;

/** A plate's lift as held: the pixels, and when the face last came clear
 *  under it, or null while it covers the face or no lift is held. */
export interface HeldPlateLift {
    lift: number;
    clearAt: number | null;
}

/** The next lift held, from what clearing the face would take now: it
 *  grows at once and never shrinks while a lift is needed, so the plate
 *  never bobs as the farmer walks, and comes down once the face has been
 *  clear for `plateLiftHoldSeconds`. */
export function holdPlateLift(
    held: HeldPlateLift,
    needed: number,
    nowSeconds: number,
): HeldPlateLift {
    if (needed > 0) return { lift: Math.max(held.lift, needed), clearAt: null };
    if (held.lift === 0) return held;
    const clearAt = held.clearAt ?? nowSeconds;
    return nowSeconds - clearAt >= plateLiftHoldSeconds
        ? { lift: 0, clearAt: null }
        : { lift: held.lift, clearAt };
}

/** No lift held. */
const noLift: HeldPlateLift = { lift: 0, clearAt: null };

/** The class a plate wears for the lift it stands at, as
 *  `farm-plate-lift-24`. It draws nothing. */
const liftMarkPrefix = "farm-plate-lift-";

/** Stands every plate of `plates` `lift` pixels up, and changes each
 *  one's lift class with it. */
// ponytail: the engine's label layout measures a plate again only when its
// class changes, and the lift is a page-wide variable, so each new lift
// also changes a class that draws nothing, or a bubble keeps off the plate
// where it stood unlifted. The gap is that the layout does not count the
// player's character as an obstacle, filed as the engine follow-up "the
// label layout counts the player's character as an obstacle". Once it
// does, this, PlateLift and the kit's saying raise go.
function liftPlates(plates: Iterable<Element>, lift: number) {
    document.documentElement.style.setProperty(
        "--farm-plate-lift",
        `${lift}px`,
    );
    for (const plate of plates) {
        for (const name of [...plate.classList])
            if (name.startsWith(liftMarkPrefix)) plate.classList.remove(name);
        plate.classList.add(`${liftMarkPrefix}${lift}`);
    }
}

/** Metres over the farmer's feet his face spans on the sprite. */
const faceHeights = { top: 1.9, bottom: 1.2 } as const;
/** Metres from the farmer's middle to each side of his face. */
const faceHalfWidth = 0.3;
/** Seconds between two reads of the plates on the page. */
const plateReadSeconds = 0.1;

const faceTop = new Vector3();
const faceBottom = new Vector3();
const faceSide = new Vector3();

//  Roblox's ProximityPrompt and Unity's world-space prompts stand at a
//  fixed offset over their object and draw over whatever stands behind;
//  a game here reads the farmer behind the plate, so the plate steps up.
// ponytail: the lift is one page-wide CSS variable, which lifts every
// farm plate shown at once; one plate shows at a time today. A plate of
// its own each would take the engine prompt's position.
//  Hades and Diablo IV draw no world prompt over a fight, and a plate over
//  the farmer covers the enemy behind him on a phone, so a phone's plates
//  wait while an enemy is awake. The act button still presses.
/** Raises a press point's plate over the farmer's face where it would
 *  cover it, as when he stands behind a sign: read from the plate on the
 *  page and the face projected through the camera, a few times a second.
 *  Hides every press plate on a touch screen while an enemy is awake. */
export function PlateLift() {
    const world = useWorld();
    const character = useCharacter();
    const state = useRef({ held: noLift, readAt: 0 });
    const isFight = useWorldRead(() => isAnyEnemyAwake(world));
    useEffect(() => {
        const { style } = document.documentElement;
        if (isFight) style.setProperty("--farm-plate-shown", "hidden");
        else style.removeProperty("--farm-plate-shown");
    }, [isFight]);
    //  Down and shown again as the HUD goes, so no plate keeps a lift.
    useEffect(
        () => () => {
            const { style } = document.documentElement;
            style.removeProperty("--farm-plate-lift");
            style.removeProperty("--farm-plate-shown");
        },
        [],
    );
    useFrame(({ camera, gl, clock }) => {
        const now = clock.elapsedTime;
        if (now - state.current.readAt < plateReadSeconds) return;
        state.current.readAt = now;
        const { held } = state.current;
        const at = character?.get(TransformTrait)?.position;
        const plates = document.querySelectorAll(`.${pressPlateMark}`);
        let needed = 0;
        if (at && plates.length > 0) {
            const canvas = gl.domElement.getBoundingClientRect();
            const toScreen = (point: Vector3) => {
                point.project(camera);
                return {
                    x: canvas.left + ((point.x + 1) / 2) * canvas.width,
                    y: canvas.top + ((1 - point.y) / 2) * canvas.height,
                };
            };
            const top = toScreen(faceTop.copy(at).setY(at.y + faceHeights.top));
            const bottom = toScreen(
                faceBottom.copy(at).setY(at.y + faceHeights.bottom),
            );
            const side = toScreen(
                faceSide
                    .setFromMatrixColumn(camera.matrixWorld, 0)
                    .multiplyScalar(faceHalfWidth)
                    .add(at)
                    .setY(at.y + faceHeights.top),
            );
            const halfWidth = Math.abs(side.x - top.x);
            const face = {
                left: top.x - halfWidth,
                right: top.x + halfWidth,
                top: top.y,
                bottom: bottom.y,
            };
            for (const plate of plates) {
                const box = plate.getBoundingClientRect();
                //  Measured where it stands unlifted, so a held lift
                //  never reads as clear.
                const unlifted = {
                    left: box.left,
                    right: box.right,
                    top: box.top + held.lift,
                    bottom: box.bottom + held.lift,
                };
                needed = Math.max(needed, readPlateLift(unlifted, face));
            }
        }
        const next = holdPlateLift(held, needed, now);
        if (next.lift !== held.lift) liftPlates(plates, next.lift);
        state.current.held = next;
    });
    return null;
}

/** The farm camera's pitch, which `Camera2D` takes in degrees. */
export const farmCameraPitch = 32;

/** Where a marker's foot stands from the player's character's feet, in
 *  metres: east, and south, toward the camera. */
export interface MarkerOffset {
    east: number;
    south: number;
}

//  The picture keeps its pixels while the camera zooms, so at the far zoom
//  it spans the most of the farmer's metres: about this much.
/** Half the marker picture's width and height, in metres at the farmer. */
const markerHalfSize = { width: 0.5, height: 0.35 } as const;

//  The camera looks north down `farmCameraPitch` from 20 m off, near enough
//  to a parallel view at this reach that the picture's place on the screen
//  is its height and its distance south, each foreshortened by the pitch.
//  ponytail: reads the camera's default heading, so an orbited view can
//  still meet a picture this calls clear. Read the live camera if it shows.
/** Whether a marker's picture, `height` metres over a foot at `offset`,
 *  covers the player's character as the farm camera sees it. */
export function isMarkerOverCharacter(offset: MarkerOffset, height: number) {
    const pitch = MathUtils.degToRad(farmCameraPitch);
    const rise = height * Math.cos(pitch) - offset.south * Math.sin(pitch);
    const marker = {
        left: offset.east - markerHalfSize.width,
        right: offset.east + markerHalfSize.width,
        top: -rise - markerHalfSize.height,
        bottom: -rise + markerHalfSize.height,
    };
    const character = {
        left: -faceHalfWidth,
        right: faceHalfWidth,
        top: -faceHeights.top * Math.cos(pitch),
        bottom: 0,
    };
    return areBoxesOver(marker, character);
}

//  A press prompt sits low, just over the
//  thing it belongs to, and the goal's picture bobs above it. A stump with
//  its axe, a bench and a crop stand under it, and it sits beside a trunk
//  or a door. A farmer standing behind the press point stands under the
//  plate, which a hat-high prompt avoided at the cost of a gap of air.
/** Metres over a press point the foot of its prompt stands. */
const promptFootHeight = 1.4;

// ponytail: every press point still names its reach, which set a hat-high
// prompt's height and sets none now; the callers drop it in one pass when
// the files that hold them are free.
/** Metres over a press point the foot of its prompt stands, low over the
 *  thing pressed whatever the press's reach. */
export function readFarmPromptHeight(_reach: number) {
    return promptFootHeight;
}

/** The reach of the kit's `Workshop`, `Gatherable` and `PlantedTree` where
 *  the farm leaves it at the kit's default. */
export const kitPressReach = 1.6;
/** The reach of the kit's `Debris`, `Interact`'s default. */
export const debrisPressReach = 1.5;

/** The whole row's width from the top right's column: its three columns
 *  and the screen's two 0.5rem gaps between them, and past them out to
 *  16 px from each edge, the screen's margin at a browser's default text
 *  size, where the screen's own 1rem margin grows with large text. The
 *  column's items stand at its right, so a card this wide reaches the
 *  left as far. */
const wholeRowClass =
    "w-[calc(300%+3rem-32px)] max-w-none mr-[calc(16px-1rem)]";

/** A card the goal plate's column holds. */
export enum GoalColumnCard {
    Goal = "goal",
    Arrival = "arrival",
    Lesson = "lesson",
    Ship = "ship",
}

//  Beside an upright phone's map the goal plate holds about 80 px of words
//  at 200% text, where the longest goal takes about 520 px. There it takes
//  the whole row under the map and the coins, which holds such a goal on
//  two lines. The arrival card and the dash's lesson under it move with it,
//  so none stands over another.
// ponytail: the engine's HUD has no slot that spans the row, nor reads how
// tall a slot's stack stands, so the cards join the top right's column and
// take the row's width from it. A slot across the top row lifts this.
/** Where a card of the goal plate's column stands: the top left, as wide
 *  as `goalTrackerClass` lets it, or on an upright phone at large text
 *  the top right under the map and the coins, across the whole row,
 *  which `isWholeRow` says. */
export function useGoalColumnPlace(card: GoalColumnCard) {
    const isNarrow = useIsScreen(narrowScreenQuery);
    const isLargeText = useIsLargeText();
    return isNarrow && isLargeText
        ? {
              slot: Slot.TopRight,
              order: topRightOrder[card],
              className: wholeRowClass,
              isWholeRow: true,
          }
        : {
              slot: Slot.TopLeft,
              order: topLeftOrder[card],
              className: goalTrackerClass,
              isWholeRow: false,
          };
}
