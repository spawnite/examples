import {
    CoverClearing,
    useEntity,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import {
    BuildStageTrait,
    Residence,
    useIsOccupied,
} from "../kits/diorama-village";
import { FarmVillager } from "../views/Characters";
import { HillHouse, hillLandmark, readHouseRules } from "./hill";
import { IslaAtHome } from "./Miner";
import {
    HouseRepairTrait,
    isHouseRepaired,
    placeHouseDoorStep,
    readHouseRepairTitle,
    type TownHouse,
    VillageHouse as VillageHouseName,
} from "./houses";
import { findHouseDoor, jobDays } from "./days";
import { JobVillager } from "./JobVillager";
import { Carter } from "./Carter";
import { FarmMap } from "./maps";
import {
    HouseLook,
    HouseState,
    RepairPrompt,
    useHouseWalls,
} from "./RepairParts";

//  A village house stands boarded, its next stage's cost on its press's
//  prompt, and rises a stage at each press that pays one. Its
//  boards come off as the last stage lands, and the villager moves in:
//  the window lights and the chimney smokes, as the cottage does.

/** How far a villager wanders from their door. */
const wanderRadius = 1.6;

/** The house as it stands: boarded until repaired, open and dark until
 *  its villager moves in, then lived in. */
function VillageHouseLook({ house }: { house: TownHouse }) {
    const entity = useEntity();
    const isRepaired = useWorldRead(() => isHouseRepaired(entity));
    const isLived = useIsOccupied() === true;
    return (
        <HouseLook
            shape={readHouseRules(house)}
            state={
                isLived
                    ? HouseState.Lived
                    : isRepaired
                      ? HouseState.Repaired
                      : HouseState.Boarded
            }
        />
    );
}

/** What `VillageHouse` takes. */
export interface VillageHouseProps {
    house: TownHouse;
}

/** A house of the village or the harbour's hill: boarded until the
 *  player repairs it in stages, then the home of its villager, who takes
 *  their job there. */
export function VillageHouse({ house }: VillageHouseProps) {
    const rules = readHouseRules(house);
    const door = placeHouseDoorStep(rules);
    const walls = useHouseWalls(rules);
    return (
        <>
            <CoverClearing center={[door[0], door[2]]} radius={2.4} />
            <Residence
                name={house}
                position={rules.position}
                collider={walls}
                door={findHouseDoor(house)}
                traits={[
                    HouseRepairTrait({ house }),
                    BuildStageTrait({
                        cost: rules.cost,
                        buildStages: rules.buildStages,
                    }),
                ]}
                resident={
                    house === VillageHouseName.CartDriver ? (
                        <Carter scene={FarmMap.Village} position={door} />
                    ) : house === HillHouse.Carter ? (
                        <IslaAtHome door={door} wander={wanderRadius} />
                    ) : rules.job ? (
                        <JobVillager
                            name={rules.villager}
                            job={rules.job}
                            door={door}
                            seed={rules.villagerSeed}
                            kind={rules.villagerKind}
                            wander={wanderRadius}
                            schedule={jobDays[rules.job]}
                        />
                    ) : (
                        <FarmVillager
                            name={rules.villager}
                            kind={rules.villagerKind ?? "villager"}
                            seed={rules.villagerSeed}
                            position={door}
                            wander={wanderRadius}
                        />
                    )
                }
            >
                <RepairPrompt
                    shape={rules}
                    //  The name the goal plate, the book and the cart give it.
                    word={
                        rules.landmark === hillLandmark
                            ? undefined
                            : readHouseRepairTitle(rules)
                    }
                />
                <Views>
                    <VillageHouseLook house={house} />
                </Views>
            </Residence>
        </>
    );
}
