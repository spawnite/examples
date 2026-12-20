import {
    AnimatePresence,
    domAnimation,
    LazyMotion,
    m,
    useReducedMotionConfig,
    type TargetAndTransition,
} from "motion/react";
import { CoachBox } from "./CoachBox";

/** What `HudHighlight` takes: the HUD element it rings, found each frame,
 *  and whether it shows. */
interface HudHighlightProps {
    findTarget: () => Element | null;
    isShown: boolean;
}

/** The ring's look: the guide's gold, as the kit's `HudMarker` draws. */
const ringClass =
    "size-full rounded-lg border-4 border-[#ffe08a] shadow-[0_0_14px_#ffe08a]";

const grow = { type: "spring", duration: 0.35, bounce: 0.2 } as const;

/** The pulse a shown ring keeps: a breath out past its element and back,
 *  in place of `HudMarker`'s fade, so the ring never thins. */
const pulse: TargetAndTransition = {
    scale: [1, 1.06, 1],
    transition: { duration: 1.2, repeat: Infinity, ease: "easeInOut" },
};

//  Hay Day and Clash Royale ring a button the first time it matters, a
//  ring that grows in and breathes until the player answers (from memory).
/** A gold ring round a HUD element that the player should notice, such as
 *  a new button: it grows out from the element's middle, breathes while
 *  it shows, and shrinks back as it goes, or stands still for a player
 *  who asks for reduced motion. It takes no press. */
export function HudHighlight({ findTarget, isShown }: HudHighlightProps) {
    const isReduced = useReducedMotionConfig() === true;
    return (
        <LazyMotion features={domAnimation}>
            <AnimatePresence>
                {isShown && (
                    <CoachBox findTarget={findTarget}>
                        <m.div
                            data-highlight
                            className="size-full"
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            exit={{ scale: 0 }}
                            transition={grow}
                        >
                            <m.div
                                className={ringClass}
                                animate={isReduced ? undefined : pulse}
                            />
                        </m.div>
                    </CoachBox>
                )}
            </AnimatePresence>
        </LazyMotion>
    );
}
