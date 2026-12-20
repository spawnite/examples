import type { PropsWithChildren } from "react";
import {
    Gap,
    Hud,
    readLocalPlayer,
    Row,
    Text,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { formatClock } from "../hud/clock";
import { TopPlace, TopSlot } from "../hud/topSlots";
import { readCombatMarkSeconds } from "./mark";
import { PvpRefusalLine } from "./PvpRefusalLine";

//  The PvP plugin's views, and the combat mark on the player's page: while
//  the local player is marked, a small tag with its time left in the top
//  bar's right column, since the mark lasts and the news row is for lines
//  that last seconds. The lesson line says what the mark means once.

/** The PvP plugin's component, beside the game's own children. */
export function PvpView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <Views>
                <CombatMarkHud />
                <PvpRefusalLine />
            </Views>
        </>
    );
}

/** The local player's mark: its time left, while there is any. */
export function CombatMarkHud() {
    const seconds = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return player ? Math.ceil(readCombatMarkSeconds(read, player)) : 0;
    });
    if (seconds <= 0) return null;
    return (
        <Hud>
            <TopSlot place={TopPlace.Side}>
                <Row
                    gap={Gap.None}
                    role="status"
                    aria-label="Your combat mark"
                    className="ll-top-tag ll-top-mark"
                >
                    <Text>{`Marked ${formatClock(seconds)}`}</Text>
                </Row>
            </TopSlot>
        </Hud>
    );
}
