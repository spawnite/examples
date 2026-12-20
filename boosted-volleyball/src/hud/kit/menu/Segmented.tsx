import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { useLayoutEffect, useRef } from "react";
import { LockMark, useMenuButtonInput } from "./press";

//  The segmented control: its label above a navy track of choices. The
//  chosen one is white on every control, and a team's choice carries its
//  colour as a swatch. It is a radio group, as the engine's own choice
//  field is: one stop for the focus, and the arrow keys and the pad's
//  d-pad move along it and apply at once, with no confirm press.

/** One choice. */
export interface SegmentOption<Value extends string> {
    value: Value;
    label: string;
    /** A colour drawn beside the word, such as a team's. */
    swatch?: string;
}

/** Who picks, for a player who only reads the value, such as a party
 *  member. */
export interface SegmentReadOnly {
    /** The words on the label's line, such as "Leader picks". */
    who: string;
}

/** How the control draws its choices. */
export enum SegmentForm {
    /** Every choice in a row, the chosen one filled. */
    Track = "track",
    /** The chosen value alone between two small arrows, the others in
     *  the same place, unseen until stepped to. */
    Stepper = "stepper",
}

export interface SegmentedProps<Value extends string> {
    label: string;
    options: readonly SegmentOption<Value>[];
    value: Value;
    onChange: (value: Value) => void;
    readOnly?: SegmentReadOnly | null;
    /** The track, or the stepper's one value between arrows. */
    form?: SegmentForm;
    /** The small size, for a control that sits out of the way. */
    isCompact?: boolean;
    /** Draws this choice focused without the focus, for the kit's page. */
    showFocus?: Value;
}

/** Which choice holds the focus and the one tab stop, from the choice
 *  the focus landed on, or -1 with the focus outside the group. A track
 *  keeps the focus where it lands. A stepper shows its chosen value
 *  alone, so the focus always stands on that value, whichever path moved
 *  it: a hover, a key, the pad's d-pad or a value changed from outside. */
export function readFocusStop(
    form: SegmentForm,
    landed: number,
    chosen: number,
): number {
    if (form === SegmentForm.Stepper || landed < 0) return chosen;
    return landed;
}

const moves: Readonly<Record<string, number>> = {
    ArrowRight: 1,
    ArrowLeft: -1,
};

export function Segmented<Value extends string>({
    label,
    options,
    value,
    onChange,
    readOnly = null,
    form = SegmentForm.Track,
    isCompact = false,
    showFocus,
}: SegmentedProps<Value>) {
    useMenuButtonInput();
    const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
    const chosen = Math.max(
        options.findIndex((option) => option.value === value),
        0,
    );
    //  The radio roles the pad's focus route steps through and a screen
    //  reader names, set on each draw. The track's one tab stop is the
    //  focused choice while the group holds the focus, and the chosen one
    //  otherwise, so a hover, a key and the pad step from the same place.
    //  The stepper shows the chosen value alone, so its stop is always that
    //  value, and the focus follows it when the value changes.
    //  ponytail: the engine's Button takes no role and no tab index, and
    //  the engine offers no segmented control a game can skin, so the
    //  group sets them on its own elements. An engine radio group lifts it.
    useLayoutEffect(() => {
        const elements = buttonsRef.current.slice(0, options.length);
        const focused = elements.findIndex(
            (element) => element !== null && element === document.activeElement,
        );
        const stop = readFocusStop(form, focused, chosen);
        if (focused >= 0 && focused !== stop)
            elements[stop]?.focus({ preventScroll: true });
        elements.forEach((element, index) => {
            if (!element) return;
            element.setAttribute("role", "radio");
            element.setAttribute("aria-checked", String(index === chosen));
            element.tabIndex = index === stop ? 0 : -1;
            const group = element.parentElement;
            group?.setAttribute("role", "radiogroup");
            group?.setAttribute("aria-label", label);
        });
    });
    const isStepper = form === SegmentForm.Stepper;
    const stepTo = (index: number) => {
        if (readOnly || index < 0 || index >= options.length) return;
        onChange(options[index].value);
        buttonsRef.current[index]?.focus();
    };
    //  The stepper's arrows are for a pointer: the value is the one stop,
    //  which the keys and the d-pad step.
    const arrowsRef = useRef<(HTMLButtonElement | null)[]>([]);
    useLayoutEffect(() => {
        for (const arrow of arrowsRef.current) if (arrow) arrow.tabIndex = -1;
    });
    const latestRef = useRef({ chosen, options, onChange, readOnly, form });
    latestRef.current = { chosen, options, onChange, readOnly, form };
    //  Each choice's own listeners, wired as its element mounts and taken
    //  off as it goes, so a new form or new choices are wired too.
    const radioRef = (index: number) => (element: HTMLButtonElement | null) => {
        buttonsRef.current[index] = element;
        if (!element) return;
        const readRadios = () =>
            buttonsRef.current
                .slice(0, latestRef.current.options.length)
                .filter((radio): radio is HTMLButtonElement => radio !== null);
        //  The arrow keys choose along the group from the focused choice,
        //  as the pad's d-pad does.
        const step = (event: KeyboardEvent) => {
            const move = moves[event.key];
            const now = latestRef.current;
            if (move === undefined || now.readOnly) return;
            event.preventDefault();
            const next = index + move;
            if (next < 0 || next >= now.options.length) return;
            now.onChange(now.options[next].value);
            buttonsRef.current[next]?.focus();
        };
        //  The focus stands where the one rule puts it, and that choice
        //  holds the one tab stop, so a confirm press on a hovered choice
        //  applies it.
        const hold = () => {
            const { form: shown, chosen: value } = latestRef.current;
            const stop = readFocusStop(shown, index, value);
            if (stop !== index) {
                buttonsRef.current[stop]?.focus({ preventScroll: true });
                return;
            }
            for (const radio of readRadios())
                radio.tabIndex = radio === element ? 0 : -1;
        };
        //  Leaving the group gives the stop back to the chosen value.
        const release = (event: FocusEvent) => {
            const radios = readRadios();
            if (radios.some((radio) => radio === event.relatedTarget)) return;
            const { chosen: stop } = latestRef.current;
            radios.forEach((radio, at) => {
                radio.tabIndex = at === stop ? 0 : -1;
            });
        };
        element.addEventListener("keydown", step);
        element.addEventListener("focus", hold);
        element.addEventListener("blur", release);
        return () => {
            element.removeEventListener("keydown", step);
            element.removeEventListener("focus", hold);
            element.removeEventListener("blur", release);
        };
    };
    return (
        <Text
            as="div"
            className={`ss-k-segmented${readOnly ? " is-read-only" : ""}${isCompact ? " is-compact" : ""}`}
        >
            <Text as="div" className="ss-k-segmented-label">
                <Text>{label}</Text>
                {readOnly ? (
                    <Text className="ss-k-who">
                        <LockMark />
                        {readOnly.who}
                    </Text>
                ) : null}
            </Text>
            {isStepper ? (
                <Text as="div" className="ss-k-stepper">
                    <StepArrow
                        label={`${label}: previous`}
                        isNext={false}
                        isOff={readOnly !== null || chosen === 0}
                        onPress={() => stepTo(chosen - 1)}
                        arrowRef={(element) => {
                            arrowsRef.current[0] = element;
                        }}
                    />
                    <Text
                        as="div"
                        className={`ss-k-track${isStepper ? " is-stepper" : ""}`}
                    >
                        {options.map((option, index) => (
                            <Button
                                key={option.value}
                                ref={radioRef(index)}
                                variant={ButtonVariant.Plain}
                                disabled={readOnly !== null}
                                label={option.label}
                                onPress={() => onChange(option.value)}
                                className={`ss-k-hit ss-k-segment${option.value === value ? " is-chosen" : ""}${showFocus === option.value ? " is-focused" : ""}`}
                            >
                                <Text className="ss-k-face">
                                    {option.swatch ? (
                                        <Text
                                            className="ss-k-swatch"
                                            style={{
                                                backgroundColor: option.swatch,
                                            }}
                                            aria-hidden
                                        >
                                            {null}
                                        </Text>
                                    ) : null}
                                    {option.label}
                                </Text>
                            </Button>
                        ))}
                    </Text>
                    <StepArrow
                        label={`${label}: next`}
                        isNext
                        isOff={
                            readOnly !== null || chosen === options.length - 1
                        }
                        onPress={() => stepTo(chosen + 1)}
                        arrowRef={(element) => {
                            arrowsRef.current[1] = element;
                        }}
                    />
                </Text>
            ) : (
                <Text
                    as="div"
                    className={`ss-k-track${isStepper ? " is-stepper" : ""}`}
                >
                    {options.map((option, index) => (
                        <Button
                            key={option.value}
                            ref={radioRef(index)}
                            variant={ButtonVariant.Plain}
                            disabled={readOnly !== null}
                            label={option.label}
                            onPress={() => onChange(option.value)}
                            className={`ss-k-hit ss-k-segment${option.value === value ? " is-chosen" : ""}${showFocus === option.value ? " is-focused" : ""}`}
                        >
                            <Text className="ss-k-face">
                                {option.swatch ? (
                                    <Text
                                        className="ss-k-swatch"
                                        style={{
                                            backgroundColor: option.swatch,
                                        }}
                                        aria-hidden
                                    >
                                        {null}
                                    </Text>
                                ) : null}
                                {option.label}
                            </Text>
                        </Button>
                    ))}
                </Text>
            )}
        </Text>
    );
}

/** One of the stepper's small arrows. */
function StepArrow({
    label,
    isNext,
    isOff,
    onPress,
    arrowRef,
}: {
    label: string;
    isNext: boolean;
    isOff: boolean;
    onPress: () => void;
    arrowRef: (element: HTMLButtonElement | null) => void;
}) {
    return (
        <Button
            ref={arrowRef}
            variant={ButtonVariant.Plain}
            disabled={isOff}
            label={label}
            onPress={onPress}
            className="ss-k-arrow"
        >
            <svg viewBox="0 0 12 20" aria-hidden className="ss-k-arrow-mark">
                <path
                    d={isNext ? "M3 3l7 7-7 7" : "M9 3l-7 7 7 7"}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        </Button>
    );
}
