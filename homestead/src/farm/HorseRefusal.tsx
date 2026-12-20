import { refused } from "@spawnite/assets/sounds";
import {
    useInputHeld,
    useProducts,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { useOneShots } from "../kits/diorama-village";
import { horseProduct, horses } from "./horse.plugin";
import { FarmMap, FarmMapTrait, isSignpostMap } from "./maps";

/** What the screen says at the ride button where the horse never goes. */
export const refusedRideLine = "Your horse waits outside.";

/** Calls `onRefused` at each press of the ride button by a player who owns
 *  the horse, on a map the horse never goes to: the mine's inside. */
export function useRefusedRide(onRefused: () => void) {
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const isOwned = useProducts().owns(horseProduct);
    const isHeld = useInputHeld(horses.inputs.ride);
    //  The latest, so the press's effect reads the map it was pressed on.
    const refuseRef = useRef(onRefused);
    refuseRef.current = onRefused;
    const isRefused = isOwned && !isSignpostMap(map);
    useEffect(() => {
        if (isHeld && isRefused) refuseRef.current();
    }, [isHeld, isRefused]);
}

/** The refusal's sound at the ride button inside the mine. A view. */
export function HorseRefusalSound() {
    const [play, sounds] = useOneShots();
    useRefusedRide(() => play(refused));
    return sounds;
}
