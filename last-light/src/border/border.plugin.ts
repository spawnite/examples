import {
    definePlugin,
    defineSystem,
    Phase,
    type CollisionMask,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { keepInsideBorder } from "./border";

/** The round map's edge: a player's character found past it stands back
 *  inside. */
export const border = definePlugin(() => ({
    name: "border",
    description:
        "Stands a player's character found past a round map's edge, by a save, a spawn or a revive, back inside it on the same bearing.",
    //  The ring of walls round the edge, which the play camera sees past.
    collisionLayers: ["walls"],
    systems: [
        defineSystem({
            name: "keepInside",
            phase: Phase.Rules,
            description:
                "Once a second, stands each player's character past the edge's stop 2 m inside it.",
            run: keepInsideBorder,
        }),
    ],
}));

/** What stops the play camera's eye: the engine's own mask but the border's
 *  walls, so the eye stays back at the edge, as Cinemachine's Collide
 *  Against leaves a layer out. */
export const playCameraMask: CollisionMask = {
    except: [
        characters.collisionLayers.players,
        characters.collisionLayers.npcs,
        border.collisionLayers.walls,
    ],
};
