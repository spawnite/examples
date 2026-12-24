import { Icon } from "@spawnite/engine";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { useLiveReducedMotion } from "@spawnite/ui";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useState } from "react";

//  A marker's hand: once a marker has stood a few seconds with its thing
//  still waiting, the tutorial's hand comes under its tag and taps toward
//  the thing, as Hay Day's and Township's idle hints point once a player
//  stalls. The marker goes as the thing is done, and its hand with it.

/** Seconds a marker stands before its hand comes. */
export const markerHandSeconds = 4;

/** Which way the hand points from where it stands. */
export enum HandToward {
    /** Under a marker's tag, at the thing below it. */
    Down = "down",
    /** Under a button, at the button. */
    Up = "up",
}

export interface MarkerHandProps {
    toward?: HandToward;
}

/** CSS pixels the hand dips toward the thing on each tap. */
const tapDip = 8;
/** One tap's loop, in seconds. */
const tapSeconds = 0.9;

export function MarkerHand({ toward = HandToward.Down }: MarkerHandProps) {
    const sign = toward === HandToward.Down ? 1 : -1;
    const [isDue, setDue] = useState(false);
    const isStill = useLiveReducedMotion();
    const isPointing = useActiveTutorial() !== null;
    //  ponytail: timed from the marker's mount, not from the player's last
    //  tap; a tap elsewhere that leaves the marker standing keeps the
    //  hand, which only says the same thing again.
    useEffect(() => {
        const timer = setTimeout(() => setDue(true), markerHandSeconds * 1000);
        return () => clearTimeout(timer);
    }, []);
    if (!isDue || isPointing) return null;
    return (
        <LazyMotion features={domAnimation}>
            <m.span
                data-marker-hand
                aria-hidden
                initial={isStill ? false : { scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 22 }}
                style={{ transformOrigin: "top center" }}
                className="pointer-events-none absolute top-full left-1/2 -ml-[1em] block size-[2em] pt-1"
            >
                <m.span
                    className="block size-full"
                    style={{ rotate: toward === HandToward.Down ? 180 : 0 }}
                    animate={isStill ? { y: 0 } : { y: [0, sign * tapDip, 0] }}
                    transition={
                        isStill
                            ? { duration: 0 }
                            : {
                                  duration: tapSeconds,
                                  repeat: Infinity,
                                  ease: "easeInOut",
                              }
                    }
                >
                    <Icon name="pointer" className="size-full" />
                </m.span>
            </m.span>
        </LazyMotion>
    );
}
