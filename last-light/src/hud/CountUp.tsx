import { Text } from "@spawnite/engine";
import { useEffect, useState, type CSSProperties } from "react";
import { readCountShare, readCountValue } from "./plateBeats";

//  A number that counts up from nothing once its beat lands, over
//  `countMs` from `startedAt`, its beat's own time, then stands at its
//  value, so a page that missed frames shows the count where it would be.
//  It keeps the width of its value from the first frame, so what stands
//  beside it never moves as a digit joins. Only it draws again each frame
//  while it counts, so the plate around it draws only when a beat lands,
//  and nothing runs once the count ends. A count still running when the
//  reveal is skipped, or one whose plate opens whole, stands at its value
//  at once.

/** The default reading: a whole number with its thousands marked. */
const formatWhole = (count: number) => count.toLocaleString("en-US");

/** Hands `.ll-counting` the value it draws unseen to hold the width. */
const readValueStyle = (value: string) =>
    ({ "--ll-count-value": JSON.stringify(value) }) as CSSProperties;

export function CountUp({
    value,
    countMs,
    isLanded,
    isSettled,
    format = formatWhole,
    className,
    startedAt,
}: {
    value: number;
    countMs: number;
    /** `performance.now()` its count began at, by default the frame its
     *  beat lands on. */
    startedAt?: number;
    /** Whether its beat has landed, which starts the count. */
    isLanded: boolean;
    /** Whether the reveal is whole, which ends any count at its value. */
    isSettled: boolean;
    format?: (count: number) => string;
    className?: string;
}) {
    const isCounting = isLanded && !isSettled && countMs > 0;
    //  The share counted, which reads only while the count runs: it starts
    //  at nothing and each frame of the count raises it.
    const [share, setShare] = useState(0);
    useEffect(() => {
        if (!isCounting) return;
        const from = startedAt ?? performance.now();
        let frame = requestAnimationFrame(function tick() {
            const now = readCountShare(performance.now() - from, countMs);
            setShare(now);
            if (now < 1) frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [isCounting, countMs, startedAt]);
    if (!isCounting) return <Text className={className}>{format(value)}</Text>;
    return (
        <Text
            className={`ll-counting ${className ?? ""}`}
            style={readValueStyle(format(value))}
        >
            {format(readCountValue(value, share))}
        </Text>
    );
}
