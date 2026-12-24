import { Text, useWorldRead } from "@spawnite/engine";
import { readJuicery } from "../juice/stations";
import { readBottleSeconds } from "../juice/upgrades";
import {
    isChoreTaught,
    mostWorkers,
    OrderKind,
    teachableChores,
    type TeachableChore,
} from "../workers/helpers";
import { readHelpersView } from "../views/viewReads";
import { IslandPicture } from "./IslandPicture";
import { calculateBottlesPerMinute } from "./purchaseRates";

const jobs: Record<TeachableChore, string> = {
    [OrderKind.Pick]: "Pick fruit",
    [OrderKind.Hold]: "Hold handle",
    [OrderKind.Carry]: "Sell bottles",
    [OrderKind.Load]: "Load boat",
};

const pictures: Record<TeachableChore, string> = {
    [OrderKind.Pick]: "picker-big-basket",
    [OrderKind.Hold]: "faster-press",
    [OrderKind.Carry]: "juice-bottle",
    [OrderKind.Load]: "boat",
};

/** Workers inherit everything the island has learned, even from another player's taps. */
export function WorkerJobs() {
    const helpers = useWorldRead(readHelpersView);
    const bottles = useWorldRead((world) =>
        calculateBottlesPerMinute(readBottleSeconds(readJuicery(world)), true),
    );
    const hired = helpers?.workers ?? 0;
    const isLearning = teachableChores.some(
        (job) => !isChoreTaught(helpers, job),
    );
    return (
        <Text
            as="div"
            className="island-ink flex flex-col items-center gap-1.5 text-center"
        >
            {hired < mostWorkers && (
                <Text className="island-ink-go text-[1.1em] leading-tight">
                    {hired} → {hired + 1} {hired === 0 ? "worker" : "workers"}{" "}
                    on duty
                </Text>
            )}
            <Text as="div" className="grid grid-cols-2 gap-1.5">
                {teachableChores.map((job) => {
                    const learned = isChoreTaught(helpers, job);
                    return (
                        <Text
                            as="output"
                            key={job}
                            aria-label={`${jobs[job]}, ${learned ? "learned" : "teach"}`}
                            className={`flex items-center gap-1 rounded-xl border-2 px-1 py-1 ${learned ? "border-[#87b557] bg-[#eff9ce]" : "border-dashed border-[#c48c48]"}`}
                        >
                            <IslandPicture
                                picture={pictures[job]}
                                label=""
                                className={`size-[2em] ${learned ? "" : "grayscale"}`}
                            />
                            <Text
                                as="span"
                                className="island-ink flex flex-col text-left text-[0.9em] leading-tight"
                            >
                                {jobs[job]}
                                <Text
                                    as="span"
                                    className={`text-[0.85em] ${learned ? "island-ink-go" : "island-ink-sun"}`}
                                >
                                    {learned ? "Learned" : "Teach"}
                                </Text>
                            </Text>
                        </Text>
                    );
                })}
            </Text>
            <Text as="div" className="island-ink text-[0.9em] leading-tight">
                <Text as="div" className="island-ink-go text-balance">
                    Up to {bottles} bottles/min while holding a stocked press
                </Text>
                <Text as="div" className="island-ink">
                    {isLearning
                        ? "Do a job once. Workers repeat it."
                        : "Workers do these jobs for you."}
                </Text>
                Workers rest when everyone leaves.
            </Text>
        </Text>
    );
}
