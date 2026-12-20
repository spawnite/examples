import { Panel, Slot, Text } from "@spawnite/engine";
import { IslandAction, type IslandLogEntry } from "../records/islandRecord";
import { useSelfId } from "./crew";
import { fairActions } from "./FairBanner";
import { IslandPicture } from "./IslandPicture";
import { describeEntry, readActionPicture } from "./islandLog";
import { useFreshLogLines } from "./useFreshLogLines";

//  What every player sees: a line for each purchase or
//  move another player makes, and each first sale, read off the island's
//  log as it grows. A fair's opening and its marks go to the fair's
//  banner at the top centre instead.

/** A first sale, the first golden fruit, a finished task and the trail's
 *  finds are moments for their player too. */
const ownMoments: ReadonlySet<IslandAction> = new Set([
    IslandAction.FirstSold,
    IslandAction.PickedGolden,
    IslandAction.Finished,
    IslandAction.Found,
    IslandAction.BroughtHome,
    IslandAction.Learned,
]);

export function IslandToasts() {
    const selfId = useSelfId();
    const toasts = useFreshLogLines({
        accept: (entry: IslandLogEntry) =>
            !fairActions.has(entry.action) &&
            (entry.playerId !== selfId || ownMoments.has(entry.action)),
        most: 3,
    });
    if (toasts.length === 0) return null;
    return (
        //  On the left edge, under the boat order, where a phone's top row
        //  has no room: Minecraft's toast, a picture and one line.
        <Panel
            slot={Slot.Left}
            order={0}
            className="island-hud items-start gap-1"
        >
            {toasts.map((toast) => (
                <Text
                    key={toast.id}
                    as="output"
                    className="island-parchment island-ink flex items-center whitespace-nowrap gap-1.5 px-2 py-0.5 text-[0.95em]"
                >
                    <IslandPicture
                        picture={readActionPicture(toast)}
                        label=""
                        className="size-[1.8em] shrink-0"
                    />
                    {describeEntry(toast)}
                </Text>
            ))}
        </Panel>
    );
}
