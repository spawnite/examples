import { useState } from "react";
import {
    Hud,
    readGameSeconds,
    readSecondsSince,
    Slot,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { Notice } from "../hud/Notice";
import { refusalLineSeconds } from "../night/NightRefusalLine";
import { refundDroppedLine } from "./refusals";
import { RefundDroppedEvent } from "./takedown";

//  Shows a short bottom notice to the local player when part of a take-down
//  refund overflows their bag and drops at their feet.

/** The game second the latest overflow notice arrived. */
interface ShownNotice {
    atSeconds: number;
}

/** Shows a short bottom notice when a take-down refund overflows the
 *  player's bag and drops leftover materials at their feet. */
export function HomeRefundNotice() {
    const world = useWorld();
    const [shown, setShown] = useState<ShownNotice | null>(null);
    useEvent(RefundDroppedEvent, () =>
        setShown({ atSeconds: readGameSeconds(world) }),
    );
    const isShown = useWorldRead(
        (read) =>
            shown !== null &&
            readSecondsSince(read, shown.atSeconds) < refusalLineSeconds,
    );
    if (!isShown) return null;
    return (
        <Hud>
            <Notice slot={Slot.Bottom}>{refundDroppedLine}</Notice>
        </Hud>
    );
}
