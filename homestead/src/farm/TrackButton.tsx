import {
    Button,
    ButtonVariant,
    Icon,
    sendCommand,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { farm } from "./farm.plugin";
import { TrackedGoodTrait } from "./guide";
import { itemNames, type FarmItem } from "./items";

/** The ink of a tracked good's pin: the marker's gold. */
const trackedInk = "#ffe08a";

/** What the book's page and a track icon say a press does. */
export const trackWords = "Show me where";

/** What `TrackButton` takes: the good, and the face, the pin where none
 *  is given. */
export interface TrackButtonProps {
    item: FarmItem;
    className?: string;
    children?: ReactNode;
}

/** Whether `item` is the good the player tracks. */
const useIsTracked = (item: FarmItem) =>
    useWorldRead((read) => read.get(TrackedGoodTrait)?.item === item);

/** What `TrackPin` takes: the good it tracks. */
export interface TrackPinProps {
    item: FarmItem;
}

/** The pin a track press draws, filled while `item` is tracked. */
export function TrackPin({ item }: TrackPinProps) {
    const isTracked = useIsTracked(item);
    return (
        <Icon
            name={MapPin}
            className={`size-5 shrink-0 text-inherit ${isTracked ? "fill-current/35" : ""}`}
        />
    );
}

/** A press that tracks `item`, so the guide's marker and dog lead to
 *  its nearest source, or clears it where it is tracked: gold while it
 *  is. A reader hears "Show me where" and the good. */
export function TrackButton({ item, className, children }: TrackButtonProps) {
    const world = useWorld();
    const isTracked = useIsTracked(item);
    const name = itemNames[item].one;
    //  A toggle dims while off, which suits a row's lone pin but reads as
    //  turned off on a face of words, so that one tells a reader
    //  it is tracked and that a press clears it instead.
    const isPin = !children;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`${trackWords}, ${name}${!isPin && isTracked ? ": tracked, press again to clear" : ""}`}
            pressed={isPin ? isTracked : undefined}
            ink={isTracked ? trackedInk : undefined}
            onPress={() =>
                //  Until one more than the bag holds now.
                void sendCommand(world, farm.commands.trackGood, {
                    item,
                    until: 0,
                })
            }
            className={`min-h-[44px] min-w-[44px] ${className ?? ""}`}
        >
            {children ?? <TrackPin item={item} />}
        </Button>
    );
}
