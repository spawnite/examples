import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
} from "react";
import { Image, Panel, Slot, Text } from "@spawnite/engine";
import {
    moveWheel,
    openWheel,
    PadStep,
    placeSlot,
    pointerSpeedSpan,
    pressPadWheel,
    pressWheel,
    readPadStep,
    readPointerSpeed,
    releaseWheel,
    steerWheel,
    WheelEnd,
    WheelPointer,
    WheelStep,
    type PointerSample,
    type WheelGesture,
    type WheelPad,
    type WheelPoint,
} from "../radialMenu";

//  ponytail: a radial menu is a piece every creator would want, so it
//  belongs in the engine's components. It lives in the game until that
//  design is reviewed by both model families, and knows nothing of
//  the game: its slots come as data.

/** One slot of the wheel. */
export interface RadialMenuSlot {
    id: string;
    /** The accessible name, which no player reads on the wheel. */
    label: string;
    /** The icon's address. */
    icon: string;
}

/** What a slot shows now, read each frame while the wheel is open. */
export interface RadialMenuSlotState {
    /** The share of its cooldown left, 0 when ready, swept round it. */
    cooldownShare: number;
    /** Whether a release on it casts nothing now. */
    isRefused: boolean;
}

export interface RadialMenuProps {
    /** The element a press opens it on, such as the game's canvas. */
    target: HTMLElement | null;
    /** The slots round the ring, the first at the top, then clockwise. */
    slots: readonly RadialMenuSlot[];
    /** Each slot's cooldown and whether it can be used; left out, every
     *  slot is ready. */
    readSlot?: (id: string) => RadialMenuSlotState;
    /** A release over a slot that can be used. */
    onPick: (id: string) => void;
    /** A press on `target`, as it goes down: a game attacks here, so the
     *  wheel adds no delay to a click. */
    onPress?: (pointer: WheelPointer) => void;
    /** A press let go before the wheel opened, `isCanceled` where the
     *  player did not let go, such as on a blur. */
    onRelease?: (pointer: WheelPointer, isCanceled: boolean) => void;
    /** The wheel opening on a press, which ends what `onPress` began. */
    onOpen?: (pointer: WheelPointer) => void;
    /** A pad's hold on the wheel, read each frame: a held button opens it
     *  beside the screen's middle, the stick picks, and the release casts.
     *  Left out, no pad opens it. */
    readPad?: () => WheelPad;
}

/** The wheel's width in pixels, as the mock's; a little less on a narrow
 *  screen. */
const wheelSize = (width: number) => (width <= 380 ? 196 : 208);
/** The slots' ring, as a share of the wheel's width: the mock's 33%. */
const ringShare = 0.33;
/** Pixels between a pad's wheel and the screen's middle, where the camera
 *  keeps the character: the wheel stands to its right, so the character
 *  and its health bar stay in view while time goes on. GTA V's and Mass
 *  Effect's wheels sit over the middle, where time slows (from memory). */
const padWheelGap = 48;
/** Pixels between the wheel's edge and the screen's. */
const edgeInset = 4;
/** The left mouse button's `button` and its bit in `buttons`. */
const leftButton = 0;
const leftMask = 1;

const ready: RadialMenuSlotState = { cooldownShare: 0, isRefused: false };

/** The wheel's centre for a press at `at`, kept whole on the screen. */
function keepOnScreen(at: WheelPoint): WheelPoint {
    const radius = wheelSize(window.innerWidth) / 2 + edgeInset;
    const clamp = (value: number, size: number) =>
        Math.min(Math.max(value, radius), Math.max(radius, size - radius));
    return {
        x: clamp(at.x, window.innerWidth),
        y: clamp(at.y, window.innerHeight),
    };
}

/** The ring's wedges as a conic gradient: a hair of rule between each,
 *  the selected one lit, and each cooling one swept dark from its start
 *  by the share left, as the mock draws them. */
function paintRing(
    selected: number | undefined,
    states: readonly RadialMenuSlotState[],
) {
    const wedge = 360 / states.length;
    const stops = states.flatMap((state, index) => {
        const start = index * wedge;
        const edge = start + 1.5;
        const end = start + wedge;
        const isLit = selected === index && !state.isRefused;
        const fill = isLit
            ? "var(--radial-lit)"
            : state.isRefused
              ? "var(--radial-dim)"
              : "var(--radial-wedge)";
        const rule = `var(--radial-rule) ${start}deg ${edge}deg`;
        if (state.cooldownShare <= 0)
            return [rule, `${fill} ${edge}deg ${end}deg`];
        const sweep = sweepOf(start, wedge, state.cooldownShare);
        return [
            rule,
            `var(--radial-cooling) ${edge}deg ${sweep}deg`,
            `${fill} ${sweep}deg ${end}deg`,
        ];
    });
    return `conic-gradient(from ${-wedge / 2}deg, ${stops.join(", ")})`;
}

/** Where a cooling wedge's dark sweep ends, past its hair of rule. */
function sweepOf(start: number, wedge: number, share: number) {
    const edge = start + 1.5;
    return edge + (start + wedge - edge) * Math.min(1, share);
}

/** A bright tick at each sweep's front, which the ring draws only at its
 *  rim, clear of the icons: the opaque fills sit close in tone. */
function paintTicks(states: readonly RadialMenuSlotState[]) {
    const wedge = 360 / states.length;
    let from = 0;
    const stops = states.flatMap((state, index) => {
        if (state.cooldownShare <= 0) return [];
        const start = index * wedge;
        const sweep = sweepOf(start, wedge, state.cooldownShare);
        const front = Math.max(start + 1.5, sweep - 1.5);
        const tick = [
            `transparent ${from}deg ${front}deg`,
            `var(--radial-sweep-edge) ${front}deg ${sweep}deg`,
        ];
        from = sweep;
        return tick;
    });
    if (stops.length === 0) return "none";
    return `conic-gradient(from ${-wedge / 2}deg, ${stops.join(", ")}, transparent ${from}deg 360deg)`;
}

/** A wheel of slots that opens where the left button or a finger is
 *  pressed and dragged on `target`, or beside the screen's middle while a
 *  pad's button `readPad` reads is held: the angle from its centre, or
 *  the stick's, snaps to a slot, a release casts it, a release in the
 *  centre or a menu that takes the focus casts nothing. A mouse's drag
 *  opens it only from a still press and soon after it, so a press that
 *  aims as it holds stays the press's. Time goes
 *  on while it is open. It takes no focus and holds no control a key
 *  reaches, so every slot needs its own key elsewhere. */
export function RadialMenu({
    target,
    slots,
    readSlot,
    onPick,
    onPress,
    onRelease,
    onOpen,
    readPad,
}: RadialMenuProps) {
    const [shown, setShown] = useState<{
        center: WheelPoint;
        selected: number | undefined;
    }>();
    //  The open wheel's slot states, read each frame.
    const [states, setStates] = useState<readonly RadialMenuSlotState[]>([]);
    const latestRef = useRef({
        slots,
        readSlot,
        onPick,
        onPress,
        onRelease,
        onOpen,
        readPad,
    });
    useLayoutEffect(() => {
        latestRef.current = {
            slots,
            readSlot,
            onPick,
            onPress,
            onRelease,
            onOpen,
            readPad,
        };
    });
    const cancelRef = useRef<(() => void) | undefined>(undefined);

    useEffect(() => {
        if (!target) return;
        let gesture: WheelGesture | undefined;
        let pointerId: number | undefined;
        let isOpenable = true;
        let frame: number | undefined;
        let padFrame: number | undefined;
        let wasPadUp = false;
        //  The mouse's path over the last moment, for its speed at a press.
        let samples: PointerSample[] = [];

        const readStates = () =>
            latestRef.current.slots.map(
                (slot) => latestRef.current.readSlot?.(slot.id) ?? ready,
            );
        const show = () => {
            if (!gesture?.center) return;
            setShown({ center: gesture.center, selected: gesture.selected });
        };
        const paint = () => {
            setStates(readStates());
            frame = window.requestAnimationFrame?.(paint);
        };
        const open = () => {
            if (!gesture) return;
            //  A pad's gesture opens as it is pressed.
            if (!gesture.center)
                openWheel(
                    gesture,
                    keepOnScreen(gesture.start),
                    latestRef.current.slots.length,
                );
            latestRef.current.onOpen?.(gesture.pointer);
            show();
            paint();
        };
        //  Ends the gesture, telling the game a press it began is over
        //  where the wheel never opened.
        const stop = (isCanceled = true) => {
            const ended = gesture;
            const id = pointerId;
            //  Cleared first: letting go of the capture can fire its loss
            //  at once, which must find nothing left to stop.
            gesture = undefined;
            pointerId = undefined;
            if (frame !== undefined) window.cancelAnimationFrame?.(frame);
            frame = undefined;
            setShown(undefined);
            if (id !== undefined && target.hasPointerCapture?.(id))
                target.releasePointerCapture(id);
            if (ended && !ended.center)
                latestRef.current.onRelease?.(ended.pointer, isCanceled);
        };
        cancelRef.current = stop;
        const point = (event: PointerEvent): WheelPoint => ({
            x: event.clientX,
            y: event.clientY,
        });
        const secondsOf = (event: PointerEvent) => event.timeStamp / 1000;

        const press = (event: PointerEvent, pointer: WheelPointer) => {
            if (gesture) return;
            const at = point(event);
            const seconds = secondsOf(event);
            gesture = pressWheel(
                pointer,
                at,
                seconds,
                readPointerSpeed(samples, at, seconds),
            );
            pointerId = event.pointerId;
            isOpenable = latestRef.current.slots.length > 0;
            target.setPointerCapture?.(event.pointerId);
            latestRef.current.onPress?.(pointer);
        };
        const move = (event: PointerEvent) => {
            if (!gesture || event.pointerId !== pointerId) return;
            const step = moveWheel(gesture, point(event), secondsOf(event));
            if (step === WheelStep.Open && isOpenable) open();
            else show();
        };
        const finish = (at: WheelPoint) => {
            if (!gesture) return;
            const { slots: now, readSlot: read } = latestRef.current;
            const ended = releaseWheel(
                gesture,
                at,
                (slot) => (read?.(now[slot].id) ?? ready).isRefused,
            );
            stop(false);
            if (ended.end === WheelEnd.Pick && ended.slot !== undefined)
                latestRef.current.onPick(now[ended.slot].id);
        };
        const release = (event: PointerEvent) => {
            if (!gesture || event.pointerId !== pointerId) return;
            finish(point(event));
        };
        //  A pad has no events: its hold is read each frame.
        const pollPad = () => {
            padFrame = window.requestAnimationFrame?.(pollPad);
            const pad = latestRef.current.readPad?.();
            if (!pad) return;
            const step = readPadStep(pad, gesture, wasPadUp);
            wasPadUp = !pad.isHeld;
            if (step === PadStep.Steer && gesture) {
                steerWheel(gesture, pad.stick);
                show();
            } else if (step === PadStep.Release && gesture) finish(gesture.at);
            else if (step === PadStep.Open) {
                const count = latestRef.current.slots.length;
                if (count > 0) {
                    gesture = pressPadWheel(
                        keepOnScreen({
                            x:
                                window.innerWidth / 2 +
                                wheelSize(window.innerWidth) / 2 +
                                padWheelGap,
                            y: window.innerHeight / 2,
                        }),
                        count,
                        performance.now() / 1000,
                    );
                    open();
                }
            }
        };
        padFrame = window.requestAnimationFrame?.(pollPad);
        const note = (event: PointerEvent) => {
            const seconds = secondsOf(event);
            samples = [
                ...samples.filter(
                    (sample) => seconds - sample.seconds <= pointerSpeedSpan,
                ),
                { ...point(event), seconds },
            ];
        };

        //  A second button pressed or let go while another is held comes
        //  as a move, not a press, so the left button is read off each.
        const isLeftDown = (event: PointerEvent) =>
            event.button === leftButton && (event.buttons & leftMask) !== 0;
        const isLeftUp = (event: PointerEvent) =>
            event.button === leftButton && (event.buttons & leftMask) === 0;

        const onDown = (event: PointerEvent) => {
            if (event.pointerType === "touch") {
                press(event, WheelPointer.Touch);
                return;
            }
            if (!isLeftDown(event)) return;
            press(event, WheelPointer.Mouse);
        };
        const onMove = (event: PointerEvent) => {
            if (event.pointerType !== "touch") {
                if (isLeftDown(event)) {
                    press(event, WheelPointer.Mouse);
                    return;
                }
                if (isLeftUp(event)) {
                    release(event);
                    return;
                }
                if (!gesture) note(event);
            }
            move(event);
        };
        const onUp = (event: PointerEvent) => {
            if (event.pointerType !== "touch" && !isLeftUp(event)) return;
            release(event);
        };
        const onCancel = (event: PointerEvent) => {
            if (event.pointerId === pointerId) stop();
        };
        //  A menu that takes the focus, such as the engine's play menu on
        //  Escape, which it hears before any game, shuts the wheel unspent.
        const onFocus = (event: FocusEvent) => {
            if (gesture && event.target !== target) stop();
        };
        const onBlur = () => stop();

        target.addEventListener("pointerdown", onDown);
        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onUp);
        target.addEventListener("pointercancel", onCancel);
        target.addEventListener("lostpointercapture", onCancel);
        window.addEventListener("focusin", onFocus, { capture: true });
        window.addEventListener("blur", onBlur);
        return () => {
            stop();
            if (padFrame !== undefined) window.cancelAnimationFrame?.(padFrame);
            target.removeEventListener("pointerdown", onDown);
            target.removeEventListener("pointermove", onMove);
            target.removeEventListener("pointerup", onUp);
            target.removeEventListener("pointercancel", onCancel);
            target.removeEventListener("lostpointercapture", onCancel);
            window.removeEventListener("focusin", onFocus, { capture: true });
            window.removeEventListener("blur", onBlur);
        };
    }, [target]);

    //  New slots, such as the other weapon's, end a gesture under way.
    //  In the commit that brings them, so no release between reads a slot
    //  of the new list with the old gesture.
    useLayoutEffect(() => () => cancelRef.current?.(), [slots]);

    if (!shown || slots.length === 0) return null;
    const size = wheelSize(window.innerWidth);
    const painted =
        states.length === slots.length ? states : slots.map(() => ready);
    //  ponytail: a Panel names a slot, never a point, so the wheel's pane
    //  covers the screen and the wheel stands in it at the press. The
    //  engine piece would take a point of its own.
    return (
        <Panel slot={Slot.Center} className="radial-menu-layer">
            <Text
                className="radial-menu"
                style={{
                    left: `${shown.center.x}px`,
                    top: `${shown.center.y}px`,
                    width: `${size}px`,
                    height: `${size}px`,
                }}
            >
                <Text
                    className="radial-menu-ring"
                    //  Cast, because React's style type names no custom
                    //  property.
                    style={
                        {
                            background: paintRing(shown.selected, painted),
                            "--radial-ticks": paintTicks(painted),
                        } as CSSProperties
                    }
                >
                    {null}
                </Text>
                {slots.map((slot, index) => {
                    const place = placeSlot(
                        index,
                        slots.length,
                        size * ringShare,
                    );
                    const state = painted[index];
                    const isSelected =
                        shown.selected === index && !state.isRefused;
                    return (
                        <Image
                            key={slot.id}
                            src={slot.icon}
                            label=""
                            className={`radial-menu-slot${isSelected ? " radial-menu-selected" : ""}${state.isRefused ? " radial-menu-refused" : ""}`}
                            style={{
                                translate: `calc(${place.x}px - 50%) calc(${place.y}px - 50%)`,
                            }}
                        />
                    );
                })}
                <Text className="radial-menu-hub">{null}</Text>
            </Text>
        </Panel>
    );
}
