//  A radial menu's gesture, apart from any page: a press let go in place
//  is a tap, a drag out of the press opens the wheel there, the angle from
//  its centre snaps to a slot, and a release casts it. Marking menus
//  (Kurtenbach and Buxton), Mass Effect's power wheel and GTA V's weapon
//  wheel all pick by angle alone (the skill wheel research, 2026-12-08).

/** The wheel's numbers, which the devtools' Skill wheel row tunes live.
 *  A drag opens it.
 *  The window and the still press keep a mouse that aims while it holds
 *  the button, as the staff's stream does, from opening it. */
export const wheelTuning = {
    /** Pixels the pointer travels from the press before the wheel opens:
     *  the mock's. */
    dragPixels: 10,
    /** Seconds after a mouse press within which a drag opens the wheel;
     *  a press held longer is the attack's, as a held stream is. A
     *  finger has no window: its press on the play area attacks nothing. */
    dragWindowSeconds: 0.6,
    /** Pixels a second the mouse may move as it is pressed and still open
     *  the wheel: one moving faster was aiming, so its drag is the aim. */
    stillPixelsPerSecond: 400,
    /** Pixels from the wheel's centre, and from the press, within which
     *  nothing is picked and a release cancels: the mock's. */
    deadZonePixels: 21,
    /** The share of a pad stick's reach within which nothing is picked. */
    padDeadZone: 0.5,
};

/** Seconds of pointer movement before a press that its speed is read
 *  over. */
export const pointerSpeedSpan = 0.1;

/** What pressed the wheel. */
export enum WheelPointer {
    /** A mouse button, which the game's attack shares. */
    Mouse = "mouse",
    /** A finger on the play area. */
    Touch = "touch",
    /** A gamepad's held button, its stick picking. */
    Pad = "pad",
}

/** What a move did to the gesture. */
export enum WheelStep {
    None = "none",
    /** The wheel opens now. */
    Open = "open",
}

/** How a gesture ended. */
export enum WheelEnd {
    /** Let go before the wheel opened. */
    Tap = "tap",
    /** Let go over a slot that can be used. */
    Pick = "pick",
    /** Let go over a slot that cannot be used now, such as one cooling. */
    Refused = "refused",
    /** Let go in the centre. */
    Cancel = "cancel",
}

/** A point on the page, in CSS pixels. */
export interface WheelPoint {
    x: number;
    y: number;
}

/** A pad's hold on the wheel: whether its button is held, and where its
 *  stick points, up and right positive. */
export interface WheelPad {
    isHeld: boolean;
    stick: WheelPoint;
}

/** A point the pointer passed, and when, in seconds. */
export interface PointerSample extends WheelPoint {
    seconds: number;
}

/** One press of the wheel, from its press to its release. */
export interface WheelGesture {
    pointer: WheelPointer;
    start: WheelPoint;
    /** Seconds the press went down at. */
    pressedAt: number;
    /** Where the pointer is now. */
    at: WheelPoint;
    /** The wheel's centre once it is open. */
    center: WheelPoint | undefined;
    /** The slots the open wheel holds. */
    count: number;
    /** The slot under the pointer, none in the dead zone. */
    selected: number | undefined;
    /** Whether the press can no longer open the wheel: the pointer was
     *  moving as it went down, or the window closed. */
    isShut: boolean;
}

/** The slot of `count` round a wheel that the pointer `dx`, `dy` from its
 *  centre points at, the first at the top and the rest clockwise, or none
 *  within `deadZone` pixels. */
export function pickSlot(
    dx: number,
    dy: number,
    count: number,
    deadZone: number,
): number | undefined {
    if (count === 0 || Math.hypot(dx, dy) < deadZone) return undefined;
    const turn = Math.atan2(dx, -dy) / (2 * Math.PI);
    return ((Math.round(turn * count) % count) + count) % count;
}

/** Where slot `index` of `count` stands from the wheel's centre, at
 *  `radius` pixels: the first at the top, the rest clockwise. */
export function placeSlot(
    index: number,
    count: number,
    radius: number,
): WheelPoint {
    const angle = (index / count) * 2 * Math.PI;
    return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

/** A press of the wheel by `pointer` at `at`, at `seconds`, the
 *  pointer moving `speed` pixels a second as it went down. */
export function pressWheel(
    pointer: WheelPointer,
    at: WheelPoint,
    seconds: number,
    speed: number,
): WheelGesture {
    return {
        pointer,
        start: { ...at },
        pressedAt: seconds,
        at: { ...at },
        center: undefined,
        count: 0,
        selected: undefined,
        isShut:
            pointer === WheelPointer.Mouse &&
            speed > wheelTuning.stillPixelsPerSecond,
    };
}

/** The pointer's speed in pixels a second as it reaches `at` at
 *  `seconds`, over the `samples` it passed in the span before. */
export function readPointerSpeed(
    samples: readonly PointerSample[],
    at: WheelPoint,
    seconds: number,
) {
    const first = samples.find(
        (sample) => seconds - sample.seconds <= pointerSpeedSpan + 1e-9,
    );
    if (!first || seconds - first.seconds <= 0) return 0;
    return distance(first, at) / (seconds - first.seconds);
}

const distance = (from: WheelPoint, to: WheelPoint) =>
    Math.hypot(to.x - from.x, to.y - from.y);

/** Opens `gesture`'s wheel of `count` slots at `center`, which a page
 *  keeps on screen, and picks the slot under the pointer. */
export function openWheel(
    gesture: WheelGesture,
    center: WheelPoint,
    count: number,
) {
    gesture.center = { ...center };
    gesture.count = count;
    select(gesture);
}

/** Picks the slot under the pointer: none until it leaves the dead zone
 *  round both the centre and the press, as the mock does. */
function select(gesture: WheelGesture) {
    const { center, at, start, count } = gesture;
    //  A pad's pick is its stick's, which `steerWheel` makes.
    if (!center || gesture.pointer === WheelPointer.Pad) return;
    const { deadZonePixels } = wheelTuning;
    gesture.selected =
        distance(start, at) < deadZonePixels
            ? undefined
            : pickSlot(at.x - center.x, at.y - center.y, count, deadZonePixels);
}

/** Moves `gesture`'s pointer to `at` at `seconds`: whether the wheel
 *  opens now. */
export function moveWheel(
    gesture: WheelGesture,
    at: WheelPoint,
    seconds: number,
): WheelStep {
    gesture.at = { ...at };
    if (gesture.center) {
        select(gesture);
        return WheelStep.None;
    }
    if (gesture.isShut) return WheelStep.None;
    if (
        gesture.pointer === WheelPointer.Mouse &&
        seconds - gesture.pressedAt > wheelTuning.dragWindowSeconds
    ) {
        gesture.isShut = true;
        return WheelStep.None;
    }
    return distance(gesture.start, at) > wheelTuning.dragPixels
        ? WheelStep.Open
        : WheelStep.None;
}

/** Lets `gesture` go at `at`: a tap before the wheel opened, else the
 *  slot under the pointer, refused where `isRefused` says it cannot be
 *  used now, or a cancel in the centre. */
export function releaseWheel(
    gesture: WheelGesture,
    at: WheelPoint,
    isRefused: (slot: number) => boolean,
): { end: WheelEnd; slot?: number } {
    if (!gesture.center) return { end: WheelEnd.Tap };
    gesture.at = { ...at };
    select(gesture);
    const slot = gesture.selected;
    if (slot === undefined) return { end: WheelEnd.Cancel };
    return isRefused(slot)
        ? { end: WheelEnd.Refused, slot }
        : { end: WheelEnd.Pick, slot };
}

/** A press of the wheel by a pad's held button at `seconds`: open at once
 *  at `center` with `count` slots, nothing picked. */
export function pressPadWheel(
    center: WheelPoint,
    count: number,
    seconds: number,
): WheelGesture {
    const gesture = pressWheel(WheelPointer.Pad, center, seconds, 0);
    openWheel(gesture, center, count);
    return gesture;
}

/** Points `gesture`'s pad wheel with the stick at `stick`, up and right
 *  positive: a push past the dead zone picks the slot it points at, and
 *  the pick stays as the stick springs back, as GTA V's and Breath of the
 *  Wild's wheels keep theirs (from memory). */
export function steerWheel(gesture: WheelGesture, stick: WheelPoint) {
    if (Math.hypot(stick.x, stick.y) < wheelTuning.padDeadZone) return;
    gesture.selected = pickSlot(stick.x, -stick.y, gesture.count, 0);
}

/** What a frame of a pad's hold does to the wheel. */
export enum PadStep {
    None = "none",
    /** The button went down: the wheel opens. */
    Open = "open",
    /** The button is held on the pad's open wheel: its stick picks. */
    Steer = "steer",
    /** The button was let go: the pick casts. */
    Release = "release",
}

/** What this frame's `pad` does to the wheel, `gesture` the one under way
 *  and `wasPadUp` whether the button was up the frame before. */
export function readPadStep(
    pad: WheelPad,
    gesture: WheelGesture | undefined,
    wasPadUp: boolean,
): PadStep {
    if (gesture?.pointer === WheelPointer.Pad)
        return pad.isHeld ? PadStep.Steer : PadStep.Release;
    //  A button held since before, such as through a menu that shut the
    //  wheel, opens nothing until it is let go.
    return pad.isHeld && wasPadUp && !gesture ? PadStep.Open : PadStep.None;
}
