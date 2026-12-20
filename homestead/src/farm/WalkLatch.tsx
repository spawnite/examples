import {
    releaseToggledInput,
    useInputHeld,
    useTrait,
    useWorld,
    Views,
} from "@spawnite/engine";
import { useEffect } from "react";
import { SleepPhase, SleepTrait } from "../kits/diorama-village/sleep";
import { FarmMapTrait } from "./maps";
import { walking } from "./walk.plugin";

/** Lets go of the toggled walk as the farmer falls asleep, wakes or
 *  travels to another map, and refuses one while the farmer sleeps, so he
 *  wakes and arrives running. A page's alone. */
export function WalkLatch() {
    return (
        <Views>
            <LetGoOnTransition />
        </Views>
    );
}

function LetGoOnTransition() {
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map;
    const isAwake =
        (useTrait(world, SleepTrait)?.phase ?? SleepPhase.Awake) ===
        SleepPhase.Awake;
    const isHeld = useInputHeld(walking.inputs.walk);
    useEffect(() => {
        releaseToggledInput(walking.inputs.walk);
    }, [map, isAwake]);
    //  A press through the night or the morning's report starts no walk.
    useEffect(() => {
        if (!isAwake && isHeld) releaseToggledInput(walking.inputs.walk);
    }, [isAwake, isHeld]);
    return null;
}
