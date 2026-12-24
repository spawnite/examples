import {
    readWorldTick,
    type Tick,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { type PropsWithChildren, useEffect, useState } from "react";

export function VisibleVisit({ children }: PropsWithChildren) {
    const world = useWorld();
    //  The first frame back applies reliable receipts from the hidden
    //  interval. Start listening after it has settled the balance.
    const [isHidden, setIsHidden] = useState(() => document.hidden);
    const [resumeTick, setResumeTick] = useState<Tick | null>(null);
    useEffect(() => {
        const change = () => {
            setIsHidden(document.hidden);
            setResumeTick(document.hidden ? null : readWorldTick(world));
        };
        document.addEventListener("visibilitychange", change);
        return () => document.removeEventListener("visibilitychange", change);
    }, [world]);
    const isResuming = useWorldRead(
        (read) => resumeTick !== null && readWorldTick(read) === resumeTick,
    );
    if (isHidden || isResuming) return null;
    return children;
}
