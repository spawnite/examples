import { Suspense, useCallback } from "react";
import {
    CharacterSpawn,
    CharacterTrait,
    ControlledTrait,
    type Entity,
    type EntityViewProps,
    isAuthoritative,
    type Position,
    Replicas,
    useWorld,
} from "@spawnite/engine";
import { knockoutRespawn } from "../deep/knockout";
import { Footsteps } from "../effects/Footsteps";
import { lanternKeeperAvatar } from "./forestAvatars";
import { Pack } from "./Pack";
import { WoodsmanGuns } from "../weapons/WoodsmanGuns";
import { KeeperHeldProps } from "./KeeperHeldProps";
import { WoodsmanTool } from "./WoodsmanTool";
import { bagSlots } from "../inventory/hotbar";

/** The woodsman's character controller: he wades into the lake to his
 *  waist, about 0.9 m of the woodsman's 1.8 m, a few steps past the
 *  shore before the wade stop holds him, where the engine's 0.5 m, its
 *  navmesh's depth, stopped him at his knees a step into the water.
 *  Unreal, Unity, Roblox and Godot stop no character at a depth (the
 *  engine's `wadeDepth` says why); Valheim's character wades to about its
 *  chest before it swims. */
const woodsmanController = { wadeDepth: 0.9 };

/** What every woodsman carries and kicks up: his hatchet, what else his
 *  hand holds, his pack, the
 *  flecks and the sound of his steps, the lantern on his pack with its light and
 *  its gutter, in the Deep too, and the weapon in his hand. */
function WoodsmanGear({ entity }: EntityViewProps) {
    return (
        //  Its own boundary, so the body draws while the gear's models load.
        <Suspense fallback={null}>
            <WoodsmanTool entity={entity} />
            <KeeperHeldProps entity={entity} />
            <Pack entity={entity} />
            <Footsteps entity={entity} />
            <WoodsmanGuns entity={entity} />
        </Suspense>
    );
}

export interface WoodsmenProps {
    /** Where the player's woodsman stands as he spawns, and the way he
     *  faces. */
    spawn: { position: Position; facing: number };
}

/** Every woodsman the page draws, each with his gear: the player's own,
 *  which the scene spawns alone and the room spawns in a room, and in a
 *  room every other player's. Each player sees every other's lantern and
 *  its light, so each is the same on every page. */
export function Woodsmen({ spawn }: WoodsmenProps) {
    const isRoomPage = !isAuthoritative(useWorld());
    const drawGear = useCallback(
        (entity: Entity) => <WoodsmanGear entity={entity} />,
        [],
    );
    //  The overlay the stream's draw hands every entity it spawns, a lantern
    //  planted or a night's watcher as much as a woodsman: the gear goes on
    //  a player's character alone. Which entity is one is read once, as a
    //  spawn writes its traits before React draws it.
    const drawReplica = useCallback(
        (entity: Entity) =>
            entity.has(CharacterTrait) && entity.has(ControlledTrait)
                ? drawGear(entity)
                : null,
        [drawGear],
    );
    const drawOwn = useCallback(
        ({ entity }: EntityViewProps) => drawGear(entity),
        [drawGear],
    );
    return (
        <>
            <CharacterSpawn
                bagSlots={bagSlots}
                avatar={lanternKeeperAvatar}
                position={spawn.position}
                facing={spawn.facing}
                controller={woodsmanController}
                respawn={knockoutRespawn}
            >
                {/*  Alone, the scene's own woodsman and his gear. In a room
                    the overlay below draws every woodsman's, his own among
                    them, and this one would draw his own a second time. */}
                {isRoomPage ? undefined : drawOwn}
            </CharacterSpawn>
            <Replicas>{drawReplica}</Replicas>
        </>
    );
}
