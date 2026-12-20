import {
    Button,
    ButtonVariant,
    Image,
    isMotionReduced,
    Row,
    Text,
    useSettings,
} from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { usePickups } from "./pickups";

//  Hay Day keeps its goods in the barn and Pocket Camp opens them from a
//  bag icon; whether either HUD counts an item is unconfirmed. Here a
//  corner holds the money and one button to the bag, and the button
//  answers each good that lands.

/** The swell a pulse springs back from, and its milliseconds, as the
 *  engine's `Counter` bumps its number. */
const pulseFrames: Keyframe[] = [
    { transform: "scale(1.25)" },
    { transform: "scale(1)" },
];
const pulseTiming: KeyframeAnimationOptions = {
    duration: 240,
    easing: "ease-out",
};

/** A ref whose element swells and springs back each time `key` changes
 *  after its first, held still while motion is reduced: a count's bump. */
export function usePulse(key: unknown) {
    const ref = useRef<HTMLDivElement>(null);
    const lastRef = useRef(key);
    useEffect(() => {
        if (Object.is(lastRef.current, key)) return;
        lastRef.current = key;
        if (isMotionReduced(useSettings.getState())) return;
        //  jsdom draws no animation; the count still reads.
        ref.current?.animate?.(pulseFrames, pulseTiming);
    }, [key]);
    return ref;
}

/** What `BagButton` takes. */
export interface BagButtonProps {
    /** The bag's picture's URL, such as `paintTextureImage` gives. */
    image: string | undefined;
    /** What the bag carries, on a badge at the picture's corner; none at
     *  0. */
    count: number;
    /** The press, which opens the game's bag. */
    onPress: () => void;
    /** Whether a landing of the pickups named `name` pulses it, such as a
     *  good's and not a coin's, which the wallet counts. Defined once at
     *  module scope, since a new function subscribes again. */
    pulsesOn: (name: string) => boolean;
    /** The keys that open the bag too, as `aria-keyshortcuts` writes them,
     *  such as `"Tab B"`. */
    keyShortcuts?: string;
    /** The accessible name. @defaultValue `"Bag"` */
    label?: string;
    /** Classes merged over the button's own. */
    className?: string;
}

/** The bag's button for a HUD's corner: its picture with what it carries,
 *  44 px across, the least a finger hits, or the size `className` gives, pulsing once at each landing in
 *  the page's own character that `pulsesOn` counts. */
export function BagButton({
    image,
    count,
    onPress,
    pulsesOn,
    keyShortcuts,
    label = "Bag",
    className,
}: BagButtonProps) {
    const [landings, setLandings] = useState(0);
    useEffect(
        () =>
            usePickups.subscribe(({ run }, previous) => {
                if (run && run !== previous.run && pulsesOn(run.name))
                    setLandings((landed) => landed + 1);
            }),
        [pulsesOn],
    );
    const pulseRef = usePulse(landings);
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={label}
            keyShortcuts={keyShortcuts}
            onPress={() => {
                onPress();
                //  Lets go of the focus the press gave, so Space stays the
                //  game's press rather than the button's.
                if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
            }}
            className={`size-[44px] p-0 ${className ?? ""}`}
        >
            {/*  The pulse on a row of its own: the button's press
                 already writes the button's transform. */}
            <Row ref={pulseRef} justify="center" className="relative size-full">
                {image && (
                    <Image
                        src={image}
                        label=""
                        className="size-[82%] [image-rendering:pixelated]"
                    />
                )}
                {count > 0 && (
                    <Text
                        tabular
                        className="absolute right-0 bottom-0 min-w-5 rounded-full border border-current bg-black/70 px-1 text-center text-xs leading-4 font-bold text-inherit"
                    >
                        {count}
                    </Text>
                )}
            </Row>
        </Button>
    );
}
