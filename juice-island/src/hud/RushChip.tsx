import { Text } from "@spawnite/engine";
import { IslandPicture } from "./IslandPicture";
import type { RushView } from "./RushCard";

export interface RushChipProps {
    rush: RushView;
}

/** In the boat order's sheet while a rush runs at the tasting stand: the
 *  customers served of all, and the next customer's tip. */
export function RushChip({ rush }: RushChipProps) {
    const tip =
        rush.nextTipPercent === null
            ? "Tips ended"
            : `Next tip +${rush.nextTipPercent}%`;
    //  The full words for a screen reader, which the chip shortens.
    const words = `Beach rush: ${rush.served} of ${rush.customers} served. ${tip}`;
    return (
        <Text
            as="div"
            className="island-parchment island-chip w-max border-[var(--island-sun)]"
        >
            <IslandPicture
                picture="juice-bottle"
                label={words}
                className="size-[1.6em]"
            />
            <Text
                as="span"
                tabular
                className="island-ink text-[1.05em] whitespace-nowrap"
            >
                {`Rush ${rush.served}/${rush.customers}`}
            </Text>
            <Text
                as="span"
                tabular
                className={`text-[1.05em] whitespace-nowrap ${rush.nextTipPercent === null ? "island-ink" : "island-ink-go"}`}
            >
                {rush.nextTipPercent === null
                    ? "Tips ended"
                    : `+${rush.nextTipPercent}%`}
            </Text>
        </Text>
    );
}
