import { useEntity, useAuthorityEffect } from "@spawnite/engine";
import { addTrait } from "@spawnite/engine/core";
import { FarmVillager } from "../views/Characters";
import { GreeterTrait, greeters, type GreeterMap } from "./greeters";

/** What `Greeter` takes: the map whose greeter it stands. */
export interface GreeterProps {
    map: GreeterMap;
}

/** Marks its NPC as `map`'s greeter, whom the guide's first goal there
 *  walks the player to. */
function GreeterMark({ map }: GreeterProps) {
    const npc = useEntity();
    useAuthorityEffect(
        (authority) => {
            if (!npc.has(GreeterTrait))
                addTrait(authority, npc, GreeterTrait, { map });
        },
        [npc, map],
    );
    return null;
}

/** `map`'s greeter, keeping a post at their place and turning to the
 *  player as they come near, in their own look. */
export function Greeter({ map }: GreeterProps) {
    const { name, kind, seed, position, facing } = greeters[map];
    return (
        <FarmVillager
            name={name}
            kind={kind}
            seed={seed}
            position={position}
            facing={facing}
            wander={0}
        >
            <GreeterMark map={map} />
        </FarmVillager>
    );
}
