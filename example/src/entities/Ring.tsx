import {
    defineTrait,
    Entity,
    type EntityProps,
    type EntityViewProps,
    useTrait,
} from "@spawnite/engine";

export const ringRadius = 1.35;
export const RingTrait = defineTrait("ring", { scored: false });

/** A goal the ball can cross from either side. */
export function Ring({ position }: Pick<EntityProps, "position">) {
    return <Entity position={position} traits={[RingTrait]} view={RingView} />;
}

function RingView({ entity }: EntityViewProps) {
    const scored = useTrait(entity, RingTrait)?.scored;
    return (
        <mesh>
            <torusGeometry args={[ringRadius, 0.1, 16, 48]} />
            <meshStandardMaterial
                color={scored ? "aqua" : "gold"}
                emissive={scored ? "teal" : "darkgoldenrod"}
                transparent={scored}
                opacity={scored ? 0.4 : 1}
                depthWrite={!scored}
            />
        </mesh>
    );
}
