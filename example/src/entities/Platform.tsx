import {
    box,
    ColliderTrait,
    Entity,
    type EntityProps,
    type EntityViewProps,
    ShapeType,
    useTrait,
} from "@spawnite/engine";

type PlatformProps = Required<Pick<EntityProps, "position">> & {
    /** Its full extents in metres. */
    size: [width: number, height: number, depth: number];
};

/** One platform: a fixed box the character lands on and jumps from. */
export function Platform({ position, size }: PlatformProps) {
    return (
        <Entity
            position={position}
            collider={{ shape: box({ size }) }}
            view={PlatformView}
        />
    );
}

/** How a platform is drawn on a page: a box the size of its collider, which
 *  it reads off the entity, so one view draws every platform. A room never
 *  mounts it. */
function PlatformView({ entity }: EntityViewProps) {
    const shape = useTrait(entity, ColliderTrait)?.colliders[0]?.shape;
    if (shape?.type !== ShapeType.Box) return null;
    const [width, height, depth] = shape.size;
    return (
        <mesh>
            <boxGeometry args={[width, height, depth]} />
            <meshStandardMaterial color="peru" />
        </mesh>
    );
}
