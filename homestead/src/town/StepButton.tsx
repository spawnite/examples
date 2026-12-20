import { Button, ButtonVariant, Icon } from "@spawnite/engine";
import { useEffect, useEffectEvent, useRef } from "react";

/** How long a press is held before it starts to repeat. */
const holdDelayMs = 400;

/** The time between repeats once a hold runs. */
const repeatMs = 70;

/** The repeats at each step size before the step grows by one, so a hold
 *  speeds up the longer it lasts: about 110 in three seconds. */
const repeatsPerSpeed = 8;

/** The largest step a hold reaches. */
const maxStep = 10;

/** A tab's half of the bar. On a phone its press area reaches on below
 *  the 24 px bar to 44 px, into room its row keeps for it. */
const tabClass =
    "relative h-[20px] flex-1 text-[#ffe08a] pointer-coarse:h-[24px] pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-0 pointer-coarse:after:h-[44px] pointer-coarse:after:content-['']";

/** What `StepButton` takes. */
export interface StepButtonProps {
    /** Which way it steps: `"minus"` or `"plus"`. */
    icon: "minus" | "plus";
    /** The name a reader hears, such as "One Egg more". */
    label: string;
    disabled: boolean;
    /** Called with how many to step: 1 at a click, and more and more
     *  often, and by more, while it is held. */
    onStep: (count: number) => void;
    className?: string;
}

/** Half of the wooden bar under an offered good's slot, which steps its
 *  count down or up, as Hay Day's roadside shop sets a listing's amount.
 *  Held, it repeats. */
export function StepButton({
    icon,
    label,
    disabled,
    onStep,
    className = "",
}: StepButtonProps) {
    const ref = useRef<HTMLButtonElement>(null);
    const stopHold = useRef<() => void>(undefined);
    //  The click that ends a hold steps nothing more.
    const isHoldEnding = useRef(false);
    const step = useEffectEvent((count: number) => onStep(count));

    //  ponytail: the engine's Button takes no pointer handlers and has no
    //  hold to repeat, so the hold listens on its element. A `repeat`
    //  option on Button would lift it once a second game steps a count.
    useEffect(() => {
        const button = ref.current;
        if (!button || disabled) return;
        const startHold = (down: PointerEvent) => {
            //  A right click never presses the button, so it holds nothing,
            //  and a second finger leaves the first one's hold running.
            if (down.button !== 0 || stopHold.current) return;
            let repeats = 0;
            let timer: ReturnType<typeof setTimeout>;
            const repeat = () => {
                isHoldEnding.current = true;
                step(
                    Math.min(
                        maxStep,
                        1 + Math.floor(repeats / repeatsPerSpeed),
                    ),
                );
                repeats += 1;
                timer = setTimeout(repeat, repeatMs);
            };
            timer = setTimeout(repeat, holdDelayMs);
            const endHold = (up?: PointerEvent) => {
                //  Another finger's release leaves this hold running.
                if (up && up.pointerId !== down.pointerId) return;
                clearTimeout(timer);
                window.removeEventListener("pointerup", endHold);
                window.removeEventListener("pointercancel", endHold);
                stopHold.current = undefined;
                //  The release's click lands in this same task, after it.
                setTimeout(() => {
                    isHoldEnding.current = false;
                });
            };
            window.addEventListener("pointerup", endHold);
            window.addEventListener("pointercancel", endHold);
            stopHold.current = endHold;
        };
        button.addEventListener("pointerdown", startHold);
        return () => {
            button.removeEventListener("pointerdown", startHold);
            stopHold.current?.();
        };
    }, [disabled]);

    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            label={label}
            disabled={disabled}
            onPress={() => {
                if (!isHoldEnding.current) onStep(1);
            }}
            className={`${tabClass} min-h-0 min-w-0 touch-manipulation justify-center p-0 select-none [-webkit-touch-callout:none] ${className}`}
        >
            <Icon
                name={icon}
                className="size-[12px] text-inherit [filter:none]"
            />
        </Button>
    );
}
