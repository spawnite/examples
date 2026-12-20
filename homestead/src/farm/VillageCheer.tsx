import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import {
    useParticles,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { VillageSign } from "../kits/diorama-village";
import {
    GuideTrait,
    isCelebrating,
    isVillageOpened,
    villageCheer,
} from "./guide";
import { FarmMap, FarmMapTrait } from "./maps";
import { usePetalFall } from "./petalFall";
import { playCheerTune } from "./RoadCheer";

//  Stardew Valley's finished Community Center plays a cutscene and leaves
//  the building restored, and Animal Crossing's three-star island plays
//  K.K.'s concert and leaves the island as it is. Neither takes the camera
//  here: as Hazel takes the farm over and the road to the village opens,
//  the moment is heard wherever the farmer stands, the route shows the
//  farm handed over, the villagers cheer at the stall, and the farm's
//  sign rises by the path and stays.

/** Where the farm's sign stands: east of the path a few steps in from
 *  the village's road, as the plot's fence fills its west side there,
 *  its face to the camera, so it greets whoever walks onto the farm. Far
 *  enough north that the travel arch's roof covers no letter of it, and
 *  near enough the path that an upright phone frames it whole. */
export const villageSignPosition: Position = [2.3, 1, 9.2];

/** Over the stall's counter, where the cheer's petals fall from. */
const cheerPosition = { x: 8.5, y: 4, z: 2.6 };

/** What `Cheer` takes: whether the cheer starts now, and whether the
 *  farm, where its petals fall, is the map in view. */
interface CheerProps {
    isOn: boolean;
    isFarm: boolean;
}

/** The moment's tune as it starts, wherever the player stands, and its
 *  petals on the farm, in the world's views. The petals fall while the
 *  cheer lasts, which holds until the last villager it calls has gathered
 *  and cheered, so they fall over the whole crowd. */
function Cheer({ isOn, isFarm }: CheerProps) {
    const particles = useParticles();
    const fallPetals = usePetalFall();
    //  Apart from the petals, so a step that changes the map under these
    //  views before they unmount asks for no second tune.
    useEffect(() => {
        if (isOn) playCheerTune();
    }, [isOn]);
    useEffect(() => {
        if (!isOn || !isFarm) return;
        const endPetals = fallPetals({ at: cheerPosition, scale: 2 });
        const [x, y, z] = villageSignPosition;
        particles.spawn(meleePuff, {
            at: { x, y: y + 0.3, z },
            color: "#c9b38a",
            count: 30,
            scale: 4,
        });
        return endPetals;
    }, [isOn, isFarm, particles, fallPetals]);
    return null;
}

/** The cheer as the road to the village opens: the farm's sign once it
 *  is open, rising where this page saw it open, the moment's cheer, and
 *  the route at the farm's chapter's end. The sign and the cheer stand on
 *  the farm. */
export function VillageCheer() {
    const world = useWorld();
    const isFarm = useWorldRead(
        () => world.get(FarmMapTrait)?.map === FarmMap.Farm,
    );
    const isOpen = useWorldRead(() => isVillageOpened(world));
    const isCheering = useWorldRead(
        () =>
            isCelebrating(world) &&
            world.get(GuideTrait)?.cheerTo === FarmMap.Village,
    );
    //  A farm mounted mid-cheer, as a walk back from the village during it
    //  mounts one, joins it with no second tune, petals or rise.
    const [wasCheeringAtMount] = useState(isCheering);
    const isOn = isCheering && !wasCheeringAtMount;
    return (
        <>
            <Views>
                {isFarm && isOpen && (
                    <VillageSign
                        name={villageCheer.name}
                        position={villageSignPosition}
                        rises={isOn}
                    />
                )}
                <Cheer isOn={isOn} isFarm={isFarm} />
            </Views>
        </>
    );
}
