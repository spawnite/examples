import { homePressTolerance } from "../home/pressTolerance";
import { Entity, Interact, ModelView, Views } from "@spawnite/engine";
//  The home kit's chest model, registered with its painted material.
import "../models";
import { StashChestTrait, stashReach, type StashChestPlace } from "./stash";

//  A stash's chest, at the spawn's home or the Pine: E opens the player's
//  own stash in the inventory window beside the bag, which the room opens
//  as it takes the press.

export interface StashChestProps {
    /** Where the chest stands, its foot on the ground. */
    position: readonly [number, number, number];
    /** Which chest it is, the home's or the Pine's. */
    place: StashChestPlace;
}

/** A chest every player opens for their own stash. */
export function StashChest({ position, place }: StashChestProps) {
    return (
        <Entity position={[...position]} traits={[StashChestTrait({ place })]}>
            <Interact
                prompt="Open your stash"
                radius={stashReach}
                distanceTolerance={homePressTolerance}
            />
            <Views>
                {/* The home kit's painted chest. */}
                <ModelView name="home-chest" />
            </Views>
        </Entity>
    );
}
