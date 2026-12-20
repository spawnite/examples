import { useEffect, useRef, useState } from "react";
import {
    CommandStatus,
    Hud,
    readGameSeconds,
    readSecondsSince,
    Slot,
    useCommandResults,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    readUnixSeconds,
    type AnyCommandHandle,
    type CommandResult,
    type RefusalOf,
} from "@spawnite/engine/core";
import { enrolRefusalLines } from "../lantern/lines";
import { Notice } from "../hud/Notice";
import { night } from "./night.plugin";

import { PineBellAnsweredEvent } from "../pine/bell";
import { PineJoinHintEvent } from "../pine/eventTrait";
import { pineJoinLine, readBellRefusalLine } from "../pine/lines";

//  The HUD's line for the local player's newest refused night order, sent
//  by a key or a touch button, for a few seconds: the room's reason, from
//  the command's own table of lines.

/** Seconds a refusal's line stays on the HUD. An estimate a play check
 *  tunes. */
export const refusalLineSeconds = 3;

/** A line for every refusal of an ask to join, the engine's own, such as
 *  too-fast, among them. */
const enrolLines: Readonly<
    Record<RefusalOf<typeof night.commands.enrol>, string>
> = { ...commandRefusalLines, ...enrolRefusalLines };

/** A refused order's line and the request it answered. */
interface Refused {
    requestId: number;
    line: string;
}

/** A line on the HUD and the tick it came. */
interface Shown {
    line: string;
    atSeconds: number;
}

/** The newest refusal among `results`, as `lines` words it, or null. */
function findNewestRefusal<Handle extends AnyCommandHandle>(
    results: readonly CommandResult<Handle>[],
    lines: Readonly<Record<RefusalOf<Handle>, string>>,
): Refused | null {
    for (let index = results.length - 1; index >= 0; index--) {
        const result = results[index];
        if (result.status === CommandStatus.Refused)
            return { requestId: result.requestId, line: lines[result.reason] };
    }
    return null;
}

/** The line for the local player's newest refused night order, for
 *  `refusalLineSeconds`, a newer refusal taking its place. */
export function NightRefusalLine() {
    const world = useWorld();
    const enrolResults = useCommandResults(night.commands.enrol);
    const newest = findNewestRefusal(enrolResults, enrolLines);
    const newestId = newest?.requestId ?? 0;
    const newestLine = newest?.line ?? "";
    //  A refusal the page held before the line mounted is old news.
    const shownRequestId = useRef(newestId);
    const [shown, setShown] = useState<Shown | null>(null);
    useEffect(() => {
        if (newestId <= shownRequestId.current) return;
        shownRequestId.current = newestId;
        setShown({ line: newestLine, atSeconds: readGameSeconds(world) });
    }, [newestId, newestLine, world]);
    //  The Pine's bell's post is an Interact, which answers no refusal: the
    //  room tells the presser alone with this event.
    useEvent(PineBellAnsweredEvent, ({ record }) => {
        const now = readUnixSeconds(world);
        setShown({
            line: readBellRefusalLine(
                record.refusal,
                record.endsAtSeconds - now,
                {
                    duskSecondsLeft: record.duskAtSeconds - now,
                },
            ),
            atSeconds: readGameSeconds(world),
        });
    });
    useEvent(PineJoinHintEvent, () =>
        setShown({ line: pineJoinLine, atSeconds: readGameSeconds(world) }),
    );
    const line = useWorldRead((read) =>
        shown && readSecondsSince(read, shown.atSeconds) < refusalLineSeconds
            ? shown.line
            : null,
    );
    if (line === null) return null;
    return (
        <Hud>
            <Notice slot={Slot.Bottom}>{line}</Notice>
        </Hud>
    );
}
