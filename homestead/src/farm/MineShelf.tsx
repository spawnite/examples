import {
    box,
    CoverClearing,
    Entity,
    Interact,
    InteractPrompt,
    usePixelTexture,
    useWorld,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { useMemo } from "react";
import { DoubleSide } from "three";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { mineTimber } from "../kits/diorama-village/painters/cave";
import { minersShelfPlace } from "../maps/minePlaces";
import { MineShelfTrait } from "./mineInside";
import { readShelf, shelfRules } from "./mineFinds";
import { fossil } from "./painters";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

//  The miners' hut's fossil shelf (call 12): two boards on brackets on
//  its front wall, three places a board, each fossil set standing on its
//  place, and the frame gilded once the sixth fills it.

/** The shelf's size and its places, in metres from its foot: a timber
 *  back on two posts, two boards and a cap, broad enough to read from the
 *  play camera twenty metres off. */
const shelfShape = {
    width: 1.6,
    depth: 0.34,
    top: 1.95,
    boards: [0.9, 1.45],
    board: 0.1,
    post: 0.12,
    fossil: 0.4,
};

/** Each place's middle along a board and the board it stands on. */
const places = shelfShape.boards.flatMap((height) =>
    [-0.5, 0, 0.5].map((x) => ({ x, height })),
);

/** The gold the full shelf's frame turns. */
const gilt = "#eab532";

/** The shelf's boards and the fossils set on it. */
function ShelfLook({ set, isFull }: { set: number; isFull: boolean }) {
    const { map } = usePixelTexture(fossil);
    const parts = useMemo(() => {
        const builder = createMeshBuilder();
        const { width, depth, top, board, post } = shelfShape;
        const half = width / 2;
        //  The back, the two posts, each board and the cap.
        builder.addBox(mineTimber, [-half, 0.6, 0], [half, top, 0.06]);
        for (const side of [-1, 1])
            builder.addBox(
                mineTimber,
                [side * half - post / 2, 0, 0],
                [side * half + post / 2, top + 0.05, depth],
            );
        for (const height of [...shelfShape.boards, top])
            builder.addBox(
                mineTimber,
                [-half, height - board, 0],
                [half, height, depth],
            );
        return builder.build();
    }, []);
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    {...(isFull && { tint: gilt })}
                />
            ))}
            {places.slice(0, set).map(({ x, height }) => (
                <mesh
                    key={`${x},${height}`}
                    position={[
                        x,
                        height + shelfShape.fossil / 2,
                        shelfShape.depth / 2,
                    ]}
                >
                    <planeGeometry
                        args={[shelfShape.fossil, shelfShape.fossil]}
                    />
                    <meshLambertMaterial
                        map={map}
                        alphaTest={0.5}
                        side={DoubleSide}
                    />
                </mesh>
            ))}
        </>
    );
}

/** The fossil shelf on the miners' hut, which a press with a fossil in
 *  the bag sets on its next place until all six are full. */
export function MineShelf() {
    const world = useWorld();
    const set = useWorldRead(() => readShelf(world));
    const isFull = set >= shelfRules.places;
    const [x, , z] = minersShelfPlace;
    return (
        <>
            {/*  The yard's tall grass parts before the shelf, as round a
                 stand's boulder, so its boards read. */}
            <CoverClearing center={[x, z + 0.6]} radius={1.4} />
            <Entity
                name="fossil shelf"
                position={minersShelfPlace}
                collider={{
                    shape: box({ size: [shelfShape.width, 1.8, 0.3] }),
                    offset: [0, 0.9, 0.15],
                }}
                traits={[MineShelfTrait()]}
            >
                {!isFull && (
                    <>
                        <Interact
                            prompt="Set a fossil"
                            radius={kitPressReach}
                        />
                        <InteractPrompt
                            className={farmPressPromptClass}
                            promptHeight={readFarmPromptHeight(kitPressReach)}
                        />
                    </>
                )}
                <Views>
                    <ShelfLook set={set} isFull={isFull} />
                </Views>
            </Entity>
        </>
    );
}
