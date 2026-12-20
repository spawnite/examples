import { useWorld, useWorldRead, type Position } from "@spawnite/engine";
import { FarmVillager } from "../views/Characters";
import { jobDays, mineExits } from "./days";
import { isHillHouseLivedIn } from "./harbourSites";
import { HillHouse, hillHouseRules } from "./hill";
import { JobCrate } from "./JobCrate";
import { JobVillager } from "./JobVillager";
import { VillagerJob } from "./jobs";
import { FarmMap } from "./maps";
import { isMouthOpen } from "./mineDoors";
import { workingsCratePlace } from "../maps/mineInsidePlaces";
import { MineDoor } from "./mineRooms";
import { Exit } from "../kits/diorama-village";

//  Isla, the miner, on both maps her day crosses: at home on the
//  harbour's hill, and at her cart in the copper workings once the drift
//  is open, as the mine inside's design hires her.

const isla = hillHouseRules[HillHouse.Carter];
const islaDay = jobDays[VillagerJob.Mine];

/** Whether Isla keeps her day at the mine: she lives on the hill and the
 *  drift is open. */
const useIsMining = () => {
    const world = useWorld();
    return useWorldRead(
        () =>
            isHillHouseLivedIn(world, HillHouse.Carter) &&
            isMouthOpen(world, MineDoor.West),
    );
};

/** What `IslaAtHome` takes. */
export interface IslaAtHomeProps {
    /** Her door's step. */
    door: Position;
    /** Metres she wanders from it before the drift opens. */
    wander: number;
}

/** Isla on the harbour: at her door until the drift opens, then keeping
 *  her day, which walks her to the mine's road each morning. */
export function IslaAtHome({ door, wander }: IslaAtHomeProps) {
    const isMining = useIsMining();
    return (
        <>
            <Exit exit={mineExits.mineRoad[FarmMap.Harbour]} />
            <FarmVillager
                name={isla.villager}
                kind={isla.villagerKind ?? "villager"}
                seed={isla.villagerSeed}
                position={door}
                wander={wander}
                {...(isMining && {
                    schedule: islaDay,
                    scene: FarmMap.Harbour,
                })}
            />
        </>
    );
}

/** Isla's job in the copper workings once the drift is open: her crate
 *  by the landing, and Isla, her day bringing her in from the harbour. */
export function MinerWorkings() {
    const isMining = useIsMining();
    return (
        <>
            <Exit exit={mineExits.mineRoad[FarmMap.MineInside]} />
            {isMining && (
                <JobCrate
                    job={VillagerJob.Mine}
                    position={workingsCratePlace}
                />
            )}
            {isMining && (
                <JobVillager
                    name={isla.villager}
                    job={VillagerJob.Mine}
                    door={workingsCratePlace}
                    seed={isla.villagerSeed}
                    kind={isla.villagerKind}
                    wander={0}
                    schedule={islaDay}
                    scene={FarmMap.MineInside}
                />
            )}
        </>
    );
}
