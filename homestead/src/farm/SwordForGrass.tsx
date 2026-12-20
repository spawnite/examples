import { WorldDamage } from "../combat/components/WorldDamage";
import { FarmMap, mapFiles } from "./maps";
import { SwordViews } from "./SwordViews";

//  Made once: a new list each render would set the trait again.
/** Nothing breaks: every map object stands whole under the sword. */
const noBreakables: readonly string[] = [];

/** What `SwordForGrass` takes. */
interface SwordForGrassProps {
    /** The map the scene draws, whose ground the swings mark. */
    map: FarmMap;
}

/** The sword on a map where nothing fights: its swing cuts the grass and
 *  marks the ground, and breaks no map object, and a click on a person,
 *  a door or a board walks to it and presses it instead. The scene passes
 *  `swordEffects` to its `FarmScene` for the cut's leaves and dust. */
export function SwordForGrass({ map }: SwordForGrassProps) {
    return (
        <>
            <SwordViews clickPresses />
            <WorldDamage map={mapFiles[map]} breakableKinds={noBreakables} />
        </>
    );
}
