import {
    addTrait,
    anchorIfPresent,
    definePlugin,
    defineSystem,
    isPlayingAlone,
    Phase,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { runAlone } from "./alone";
import { LastHereTrait, markHere } from "./lastHere";
import { townDoor } from "./townDoor";

/** Keeps when the player was last on the farm, which the next load counts
 *  the closed time from. `<StillHere>` marks it while a menu holds the farm
 *  still. */
export const lastHere = definePlugin(() => ({
    name: "last-here",
    description:
        "The moment the player was last on the farm, which the farm's save keeps and its next load counts the time closed from.",
    setup(world, writer) {
        if (isPlayingAlone(world)) addTrait(writer, world, LastHereTrait);
    },
    systems: [
        defineSystem({
            name: "markLastHere",
            phase: Phase.Rules,
            //  The door sends only from a record that reads as stored, so
            //  the mark moves after its press is taken.
            after: [anchorIfPresent(townDoor.systems.keepTownDoor)],
            description:
                "Marks the moment the player was last here, once a second as the farm runs.",
            run: runAlone((step: AuthoritativeStep) =>
                markHere(step, step.world),
            ),
        }),
    ],
}));
