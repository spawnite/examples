import { Html } from "@react-three/drei";
import {
    readField,
    Text,
    TransformTrait,
    useQuery,
    useWorldRead,
    type Entity,
} from "@spawnite/engine";
import { isHelperIdle } from "../juice/stationUsers";
import { HelperTrait } from "../workers/helpers";

//  A "Zzz" over a hire with nothing to do, the idle sign the arcade
//  tycoons give a worker: a presser at a press with no fruit, a bottler
//  at an empty spout, a picker in a plot of gold alone. It says the chain
//  waits on a player.

/** Metres above a hire's feet, clear of its head. */
const markHeight = 2.3;

export function IdleMarks() {
    return useQuery(HelperTrait).map((entity) => (
        <IdleMark key={entity.id()} entity={entity} />
    ));
}

interface IdleMarkProps {
    entity: Entity;
}

function IdleMark({ entity }: IdleMarkProps) {
    const isIdle = useWorldRead((world) => isHelperIdle(world, entity));
    //  Read once the hire is idle, not followed: an idle hire stands still,
    //  and a walking one would draw every step only to draw nothing.
    const at = isIdle && readField(entity, TransformTrait, "position");
    if (!at) return null;
    return (
        <Html
            style={{ pointerEvents: "none" }}
            position={[at.x, at.y + markHeight, at.z]}
            center
            zIndexRange={[10, 0]}
        >
            <Text as="span" className="island-snooze island-bob">
                Zzz
            </Text>
        </Html>
    );
}
