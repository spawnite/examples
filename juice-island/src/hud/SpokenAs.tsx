import { Text } from "@spawnite/engine";
import type { ReactNode } from "react";

interface SpokenAsProps {
    /** What a screen reader says, the line in words. */
    words: string;
    /** What the eye reads: pictures and values. */
    children: ReactNode;
}

/** A line drawn as pictures and values and spoken as words, so a live
 *  status announces the words and never a bare "2" or "0". */
export function SpokenAs({ words, children }: SpokenAsProps) {
    return (
        <>
            <Text as="span" className="sr-only">
                {words}
            </Text>
            <Text as="span" aria-hidden className="contents text-[1em]">
                {children}
            </Text>
        </>
    );
}
