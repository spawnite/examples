import {
    InstancedModel,
    NpcTrait,
    readField,
    useQuery,
    useTrait,
    type InstancePlacement,
} from "@spawnite/engine";
import { useMemo } from "react";
import { countCounterCrates, CounterTrait } from "../juice/stations";
import { counterCrateSpots, dockTurn } from "../land/layout";
import models from "../models.json";
import { DeckhandRoutine } from "../scenes/Islanders";
import { bottleCrateScale } from "./SailingBoat";

//  The crates of what sold at the counter, a twelve each, stacked on the
//  sand beside it until the moored boat's deckhand carries one aboard.

/** A crate's height, where the third stands on the first. */
const crateHeight = models.crate.bounds.max[1] * bottleCrateScale;

const [first] = counterCrateSpots;
const pile: InstancePlacement[] = [
    ...counterCrateSpots,
    [first[0], first[1] + crateHeight, first[2]],
].map(([x, y, z], index) => ({
    position: [x, y, z],
    yawRadians: dockTurn + 0.2 * (index - 1),
    scale: bottleCrateScale,
}));

export function CounterCrates() {
    const [counter] = useQuery(CounterTrait);
    const record = useTrait(counter, CounterTrait);
    const deckhand = useQuery(NpcTrait).find(
        (entity) => readField(entity, NpcTrait, "name") === "Deckhand",
    );
    //  The crate he lifts leaves the pile as the lift starts, so it is
    //  never drawn twice; the room counts it once the lift is done.
    const isLifting =
        useTrait(deckhand, NpcTrait)?.routine === DeckhandRoutine.Collect;
    const crates =
        (record ? countCounterCrates(record) : 0) - (isLifting ? 1 : 0);
    const placements = useMemo(() => pile.slice(0, crates), [crates]);
    return (
        <InstancedModel
            model="crate-bottles"
            instances={placements}
            static={false}
        />
    );
}
