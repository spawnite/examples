import { Text } from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";

export interface SunTagProps {
    className?: string;
    /** What the tag says. */
    label: string;
}

/** The sun-yellow tag: New on a button whose sheet the player has not
 *  opened yet, Best move on the card the top button names. It grows from its centre as it comes. */
export function SunTag({ className = "", label }: SunTagProps) {
    return (
        <LazyMotion features={domAnimation}>
            <m.span
                initial={{ scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 22 }}
                className={`pointer-events-none ${className}`}
            >
                <Text
                    as="span"
                    className="island-button-sun island-outlined block rounded-full px-1.5 text-[0.7em] leading-tight"
                >
                    {label}
                </Text>
            </m.span>
        </LazyMotion>
    );
}
