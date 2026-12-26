import { Button, ButtonVariant, Icon } from "@spawnite/engine";

/** The steps of one size before the size grows by one, so a hold speeds up
 *  the longer it lasts: about 110 in three seconds. */
const stepsPerSize = 8;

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
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={label}
            disabled={disabled}
            onPress={() => onStep(1)}
            repeat={{
                onRepeat: (count) =>
                    onStep(
                        Math.min(maxStep, 1 + Math.floor(count / stepsPerSize)),
                    ),
            }}
            className={`${tabClass} min-h-0 min-w-0 justify-center p-0 ${className}`}
        >
            <Icon
                name={icon}
                className="size-[12px] text-inherit [filter:none]"
            />
        </Button>
    );
}
