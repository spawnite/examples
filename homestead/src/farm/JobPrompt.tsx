import {
    Interact,
    InteractPrompt,
    readLocalCharacter,
    RefTrait,
    Text,
    TransformTrait,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { OrderTrait } from "@spawnite/engine/orders";
import { Vector3 } from "three";
import { WorkshopTrait } from "../kits/diorama-village";
import {
    JobBlock,
    JobStage,
    JobTrait,
    VillagerJob,
    VillagerJobTrait,
    type JobKind,
} from "./jobs";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
    useIsAtOtherPress,
} from "./prompt";
import { readFoot } from "./guide";
import { ThingTag } from "./ThingTag";
import { larderKinds, LarderTrait } from "./larder";
import { villagerJobs } from "./villagerJobs";
import { readWorkshopTitle } from "./workshops";

/** What a villager's prompt says they do at a plot. */
const plotLine = "Farming";
const treeLine = "At the woodlot";
const seamLine = "At the workings";
const tillLine = "Selling";
const berthLine = "Loading the ship";

const jobStages = Object.values(JobStage);

/** What the prompt says a villager does at `stage` of their job, every
 *  stage named, so a new one cannot fall through to resting. */
function readStageLine(
    stage: JobStage,
    kind: JobKind,
    { workshop, larder }: StationNames,
) {
    switch (stage) {
        case JobStage.Plot:
            return plotLine;
        case JobStage.Tree:
            return treeLine;
        case JobStage.Seam:
            return seamLine;
        case JobStage.Workshop:
            return workshop
                ? `At the ${readWorkshopTitle(workshop)}`
                : "At the workshop";
        case JobStage.Crate:
            return kind.stackLine;
        case JobStage.Larder:
            return `At the ${larder?.toLowerCase() ?? "larder"}`;
        case JobStage.Till:
            return tillLine;
        case JobStage.Berth:
            return berthLine;
    }
}

/** What `readStageLine` reads of the station: a workshop's recipe, or a
 *  larder's name. */
interface StationNames {
    workshop: string | undefined;
    larder: string | undefined;
}

/** What a villager's prompt says of a step that waits. */
export const blockLines: Record<JobBlock, string> = {
    [JobBlock.CrateFull]: "Crate full",
    [JobBlock.MillBusy]: "Waiting for the mill",
    [JobBlock.BakeryBusy]: "Waiting for the bakery",
    [JobBlock.LarderEmpty]: "Needs the larder filled",
    [JobBlock.StoreEmpty]: "Needs the store filled",
    [JobBlock.StoreKeptForShip]: "Keeping the store for the ship",
    [JobBlock.StoreLacksShipGoods]: "Needs the ship's goods in the store",
    [JobBlock.NoShip]: "Waiting for a ship",
};

/** Metres from a villager within which a press reaches them, and their
 *  line shows once they work. */
const villagerReach = 1.6;
const drawnAt = new Vector3();

/** What `VillagerLine` takes. */
interface VillagerLineProps {
    /** What the villager does now. */
    line: string;
}

/** A working villager's line over them while the farmer stands near and
 *  no other press stands. It holds no press, so a press beside them goes
 *  to what stands there. */
export function VillagerLine({ line }: VillagerLineProps) {
    const villager = useEntity();
    //  In the drawn body's own space, where the press prompt stood.
    const at = useWorldRead((world) => {
        const farmer = readLocalCharacter(world)?.get(TransformTrait)?.position;
        const here = readFoot(villager);
        const drawn = villager.get(RefTrait)?.object;
        if (!farmer || !here || !drawn) return null;
        const isNear =
            Math.hypot(farmer.x - here[0], farmer.z - here[2]) <= villagerReach;
        if (!isNear) return null;
        drawnAt.set(0, readFarmPromptHeight(villagerReach), 0);
        const { x, y, z } = drawn.localToWorld(drawnAt);
        return [x, y, z] as const;
    });
    const isAtOther = useIsAtOtherPress();
    if (!at || isAtOther) return null;
    return (
        <Views>
            <ThingTag
                position={[at[0], at[1], at[2]]}
                className={farmPromptClass}
            >
                <Text size="sm" className="text-inherit">
                    {line}
                </Text>
            </ThingTag>
        </Views>
    );
}

/** A job villager's prompt: the job to give once its workplace stands,
 *  or, once they work, what they do now as a line with no press. */
export function JobPrompt() {
    const villager = useEntity();
    const world = useWorld();
    const kind =
        villagerJobs[
            useTrait(villager, VillagerJobTrait)?.job ?? VillagerJob.Farm
        ];
    const job = useTrait(villager, JobTrait);
    const order = useTrait(villager, OrderTrait);
    const workshop = useTrait(
        order?.station ?? undefined,
        WorkshopTrait,
    )?.recipe;
    const larderKind = useTrait(order?.station ?? undefined, LarderTrait)?.kind;
    const larder = larderKind && larderKinds[larderKind].name;
    const missing = useWorldRead(() => kind.readMissing(world));
    if (job) {
        const stage = jobStages.find((each) => each === order?.stage);
        return (
            <VillagerLine
                line={
                    stage
                        ? readStageLine(stage, kind, { workshop, larder })
                        : job.blocked
                          ? blockLines[job.blocked]
                          : "Resting"
                }
            />
        );
    }
    return (
        <>
            <Interact
                prompt={missing ?? kind.hireLine}
                radius={villagerReach}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(villagerReach)}
            />
        </>
    );
}
