import { usePlayer, useWorldRead } from "@spawnite/engine";
import {
    isTutorialCompleted,
    useActiveTutorial,
} from "@spawnite/engine/tutorials";
import { OrderKind, type TeachableChore } from "../workers/helpers";
import { handleSpot, spoutSpot } from "../land/layout";
import { readOrderTarget, readTapSpot } from "../controls/tap";
import {
    choreTutorials,
    findChoreMarker,
    isTeaching,
} from "../controls/tutorials";
import {
    boatHeight,
    Marker,
    stationHeight,
    treeHeight,
} from "./ArrivalPointers";
import { readChoreCue } from "./ChoreTutorialTargets";
import { findSeated } from "./crew";
import { usePointedChores, type ChoreHintsProps } from "./useIsPointerDue";

/** Metres each chore's marker bobs over its thing. */
const markerHeights: Record<TeachableChore, number> = {
    [OrderKind.Pick]: treeHeight,
    [OrderKind.Hold]: stationHeight,
    [OrderKind.Carry]: stationHeight,
    [OrderKind.Load]: boatHeight,
};

export interface ChoreMarkerProps {
    chore: TeachableChore;
}

/** A wordless marker over the current job while no hand is showing. */
function ChoreMarker({ chore }: ChoreMarkerProps) {
    const self = usePlayer();
    const active = useActiveTutorial();
    const tutorial = choreTutorials[chore];
    const index = useWorldRead((world) => {
        const player = findSeated(world, self);
        if (
            !player ||
            !isTeaching(player) ||
            isTutorialCompleted(player, tutorial)
        )
            return -1;
        return findChoreMarker(world, player, chore);
    });
    if (index < 0 || active) return null;
    const target = readOrderTarget(chore, index);
    const [x, y, z] = readChoreMarkerSpot(chore, index);
    return (
        <Marker
            position={[x, y + markerHeights[chore], z]}
            picture={readChoreCue(chore, index)}
            label=""
            target={target}
        />
    );
}

/** Each chore's wordless marker. */
export function ChoreMarkers({ chore: goal }: ChoreHintsProps) {
    const pointed = usePointedChores(goal);
    return (
        <>
            {pointed.map((chore) => (
                <ChoreMarker key={chore} chore={chore} />
            ))}
        </>
    );
}

export function readChoreMarkerSpot(chore: TeachableChore, index: number) {
    if (chore === OrderKind.Hold) return handleSpot(index);
    if (chore === OrderKind.Carry) return spoutSpot(index);
    return readTapSpot(readOrderTarget(chore, index));
}
