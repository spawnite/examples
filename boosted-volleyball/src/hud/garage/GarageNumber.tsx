import { useEffect, useEffectEvent, useRef, type Ref } from "react";
import { Button, ButtonVariant, Slider, Text } from "@spawnite/engine";
import { carNumberRange } from "../../car/carLook";
import { Plate } from "../kit/menu";
import { PreviewPlay, useSliderKey } from "../carPreview/showroomPlay";
import { notInDeck } from "../carShop/words";

//  The garage's number tab: the door number in large figures over a
//  slider and a button each way for one step, and its detail with Equip
//  number. The engine's slider moves a pad's d-pad a twentieth of its
//  range a press, five numbers here, so the buttons give the exact step.
//  The stock car shows the number the slider stands on.

/** The number on the slider, and what moving it does. */
export interface NumberPanelProps {
    saved: number;
    draft: number;
    onDraft: (number: number) => void;
    onEquip: () => void;
}

/** The number in large figures over its slider, where a tab's list
 *  stands. */
export function NumberPanel({
    saved,
    draft,
    onDraft,
    onEquip,
}: NumberPanelProps) {
    // As with a list's typeahead, a pause starts a fresh entry.
    const firstRef = useRef<{ digit: number; at: number } | null>(null);
    const downRef = useRef<HTMLButtonElement>(null);
    const handleSliderKey = useSliderKey({ kind: PreviewPlay.Boost }, onEquip);
    const setNumber = useEffectEvent(onDraft);
    useEffect(() => {
        // ponytail: Text has no ref or key handler. Reach this group
        // through its first button so digits stay local to this picker.
        const steps = downRef.current?.parentElement;
        const slider =
            steps?.querySelector<HTMLInputElement>(".ss-number-slider");
        // The step buttons take Enter to step. As soon as the player
        // types a digit, return Enter and the arrows to the slider.
        function typeDigit(event: KeyboardEvent) {
            if (
                !/^[0-9]$/.test(event.key) ||
                event.repeat ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey
            )
                return;
            event.preventDefault();
            slider?.focus({ preventScroll: true });
            const digit = Number(event.key);
            const at = event.timeStamp;
            if (firstRef.current && at - firstRef.current.at < 1200) {
                setNumber(firstRef.current.digit * 10 + digit);
                firstRef.current = null;
            } else {
                setNumber(digit);
                firstRef.current = { digit, at };
            }
        }
        steps?.addEventListener("keydown", typeDigit);
        return () => steps?.removeEventListener("keydown", typeDigit);
    }, []);
    return (
        <Plate className="ss-number-panel">
            <Text as="div" className="ss-number-steps">
                <NumberStep
                    ref={downRef}
                    label={notInDeck.numberDown}
                    isPlus={false}
                    isAtEnd={draft <= carNumberRange.min}
                    onPress={() =>
                        onDraft(Math.max(carNumberRange.min, draft - 1))
                    }
                />
                <Text as="div" className="ss-number-readout ss-k-plate">
                    <Text className="ss-number-figure">{String(draft)}</Text>
                    {draft !== saved ? (
                        <Text as="output" className="ss-k-line">
                            {notInDeck.equippedCue(String(saved))}
                        </Text>
                    ) : null}
                </Text>
                <Slider
                    className="ss-number-slider ss-k-slider"
                    label={notInDeck.doorNumber}
                    value={draft}
                    min={carNumberRange.min}
                    max={carNumberRange.max}
                    step={1}
                    autoFocus
                    onBlur={() => {
                        firstRef.current = null;
                    }}
                    onKeyDown={handleSliderKey}
                    onChange={(next) => {
                        firstRef.current = null;
                        onDraft(next);
                    }}
                    valueText={String(draft)}
                />
                <NumberStep
                    label={notInDeck.numberUp}
                    isPlus
                    isAtEnd={draft >= carNumberRange.max}
                    onPress={() =>
                        onDraft(Math.min(carNumberRange.max, draft + 1))
                    }
                />
            </Text>
        </Plate>
    );
}

/** One step of the number, down or up. */
interface NumberStepProps {
    ref?: Ref<HTMLButtonElement>;
    label: string;
    isPlus: boolean;
    /** Whether the number stands at this step's end, where a press holds. */
    isAtEnd: boolean;
    onPress: () => void;
}

/** A button that moves the number one step. At its end it stays open and
 *  holds, dimmed, since a closed button would drop a pad's focus. */
function NumberStep({ ref, label, isPlus, isAtEnd, onPress }: NumberStepProps) {
    //  A press at the end changes nothing, so it leaves the line alone.
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            className="ss-k-hit"
            onPress={() => {
                if (!isAtEnd) onPress();
            }}
            label={label}
        >
            <Text
                className={
                    isAtEnd
                        ? "ss-k-face ss-number-step is-at-end"
                        : "ss-k-face ss-number-step"
                }
            >
                <Text
                    aria-hidden="true"
                    className={isPlus ? "ss-step-sign is-plus" : "ss-step-sign"}
                >
                    {null}
                </Text>
            </Text>
        </Button>
    );
}
