import {
    Button,
    ButtonVariant,
    Panel,
    Slot,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { readLevelProgress } from "../juice/chain";
import { readIslandLevel } from "../juice/upgrades";
import { findNextLevel } from "../land/levels";
import { levelGoalStations } from "../controls/tap";
import { readJuiceryView } from "../views/viewReads";
import { useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { goalNouns, goalPictures } from "./shopCatalog";

interface LevelChipProps {
    hasGoal: boolean;
}

/** Keep the level visible for anyone without a guided goal.
 *  A tap selects the station that sells the next level. */
export function LevelChip({ hasGoal }: LevelChipProps) {
    const level = readIslandLevel(useWorldRead(readJuiceryView));
    const progress = useWorldRead(readLevelProgress);
    const select = useHud((state) => state.select);
    const goal = findNextLevel(level)?.goal;
    if (hasGoal || !goal || !progress) return null;
    const isMet = progress.done >= progress.goal;
    return (
        //  A phone's top corners fill the row and the next move stands
        //  under them, so there the chip stands bottom left.
        <Panel
            slot={{ base: Slot.BottomLeft, sm: Slot.TopRight }}
            order={1}
            className="island-hud"
        >
            <Button
                variant={ButtonVariant.Plain}
                label={`Island level ${level}: ${progress.done} of ${progress.goal} ${goalNouns[goal.kind]} toward level ${level + 1}`}
                onPress={() =>
                    //  A fresh target each press, so a second press brings
                    //  the station back after a pan.
                    select({ kind: levelGoalStations[goal.kind], index: 0 })
                }
                className="island-wood w-max shrink-0 py-1 pr-1.5 pl-2.5 text-[0.95em]"
                //  The button wraps its children in a span of its own, which
                //  centres the word and the count.
                classNames={{ icon: "items-center gap-1.5" }}
            >
                <Text
                    as="span"
                    className="island-outlined text-[1.25em] leading-none whitespace-nowrap"
                >
                    Lv. {level}
                </Text>
                <Text
                    as="span"
                    tabular
                    className={`island-parchment flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-[0.85em] whitespace-nowrap ${isMet ? "island-button-sun" : ""}`}
                >
                    <IslandPicture
                        picture={goalPictures[goal.kind]}
                        label=""
                        className="-my-[0.25em] size-[2.2em]"
                    />
                    <Text
                        as="span"
                        className="flex flex-col items-center leading-none"
                    >
                        <Text
                            as="span"
                            className="text-[1.35em] leading-none font-extrabold"
                        >
                            {progress.done}/{progress.goal}
                        </Text>
                        <Text as="span" className="text-[0.7em] leading-none">
                            {goalNouns[goal.kind]}
                        </Text>
                    </Text>
                </Text>
            </Button>
        </Panel>
    );
}
