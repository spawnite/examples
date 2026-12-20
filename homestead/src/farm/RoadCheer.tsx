import { finish } from "@spawnite/assets/sounds";
import {
    playSound,
    preloadSound,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { useEffect, useMemo, useState } from "react";
import { GuideTrait, isCelebrating, villageCheer } from "./guide";
import { FarmMap, FarmMapTrait } from "./maps";
import { usePetalFall } from "./petalFall";
import { placeGate } from "./RoadGate";

//  The roads to the harbour and to the mine open as the village's did:
//  the moment heard wherever the player stands, the route shown with the
//  map handed over, petals over the gate the road's steps took down, and
//  no camera taken.

/** Metres over the gate's middle the cheer's petals fall from. */
const petalHeight = 4;

/** The cheer's tune's level, a one-shot's in the kit's `useOneShots`. */
const cheerTuneVolume = 0.5;

preloadSound(finish);

/** Plays a cheer's tune once, heard the same everywhere. The page's mixer
 *  owns the play, not the scene's views, so a player who crosses a road
 *  while it plays hears it to its end on the next map. */
export const playCheerTune = () =>
    playSound(finish, { volume: cheerTuneVolume });

/** What `RoadCheer` takes: the road's two maps, the one its gate stands
 *  on and the one it opens. */
export interface RoadCheerProps {
    from: FarmMap;
    to: FarmMap;
}

/** What `Cheer` takes: whether the cheer starts now, and where its
 *  petals fall, or null off the gate's map. */
interface CheerProps {
    isOn: boolean;
    petalsAt: { x: number; y: number; z: number } | null;
}

/** The cheer's tune as it starts, wherever the player stands, and its
 *  petals over the gate where its map stands, in the world's views: a
 *  player who runs down the road at once hears it on the next map. */
function Cheer({ isOn, petalsAt }: CheerProps) {
    const fallPetals = usePetalFall();
    //  Apart from the petals, so a step that changes the map under these
    //  views before they unmount asks for no second tune.
    useEffect(() => {
        if (isOn) playCheerTune();
    }, [isOn]);
    useEffect(() => {
        if (isOn && petalsAt)
            fallPetals({
                at: petalsAt,
                seconds: villageCheer.momentSeconds,
                scale: 2,
            });
    }, [isOn, petalsAt, fallPetals]);
    return null;
}

/** The cheer as the road from `from` to `to` opens: its tune, its petals
 *  at the gate, and the route at the chapter's end. */
export function RoadCheer({ from, to }: RoadCheerProps) {
    const world = useWorld();
    const isGateHere = useWorldRead(
        () => world.get(FarmMapTrait)?.map === from,
    );
    const isCheering = useWorldRead(
        () => isCelebrating(world) && world.get(GuideTrait)?.cheerTo === to,
    );
    //  A map mounted mid-cheer joins it with no second tune or petals.
    const [wasCheeringAtMount] = useState(isCheering);
    const isOn = isCheering && !wasCheeringAtMount;
    const gateAt = useMemo(() => {
        const [x, y, z] = placeGate(from, to).middle;
        return { x, y: y + petalHeight, z };
    }, [from, to]);
    return (
        <Views>
            <Cheer isOn={isOn} petalsAt={isGateHere ? gateAt : null} />
        </Views>
    );
}
