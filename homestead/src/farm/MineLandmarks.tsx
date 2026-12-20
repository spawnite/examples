import {
    box,
    Entity,
    Interact,
    InteractPrompt,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import {
    cacheFields,
    crackedWallFields,
    rubbleFields,
    shapeCache,
    shapeCrackedWall,
    shapeRubble,
} from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import {
    readRoomPoint,
    readStepYaw,
    type MineSpot,
} from "../maps/mineInsidePlaces";
import {
    isCacheReachable,
    isRubbleCleared,
    MineCacheTrait,
    mineCaches,
    MineRubbleTrait,
    MineSealLook,
    mineSeals,
    type MineCacheRules,
    type MineSealRules,
} from "./mineInside";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

//  The inside's landmarks: the seals, the workings' rubble and the
//  gallery's cracked wall, and the caches behind them and in the drift's
//  grotto, each a piece of the kit's cave drawn by the state the farm's
//  rules keep.

const flatGround = () => 0;

/** The yaw that turns a piece standing on `spot` to face its stance. */
const readFacing = ({ cell: [column, row], stance }: MineSpot) =>
    readStepYaw(stance[0] - column, stance[1] - row);

/** What a landmark takes: its spot. */
interface LandmarkProps {
    spot: MineSpot;
}

/** The rubble's heap, a cell across, while it stands. */
function RubbleLook({ seed }: { seed: number }) {
    const parts = useMemo(
        () =>
            shapeRubble({
                fields: rubbleFields.parse({ width: 1.1, height: 1.3 }),
                seed,
                readGroundHeight: flatGround,
            }),
        [seed],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The cracked wall's face, its cracks while it stands, a dark niche in
 *  a frame of broken stone once cleared. */
function CrackedWallLook({ isOpen }: { isOpen: boolean }) {
    const parts = useMemo(
        () =>
            shapeCrackedWall({
                fields: crackedWallFields.parse({ open: isOpen, width: 1 }),
                readGroundHeight: flatGround,
            }),
        [isOpen],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** A seal's press while it stands, and its look: rubble gone once
 *  cleared, a cracked wall broken open. */
function SealParts({ look }: { look: MineSealLook }) {
    const heap = useTrait(useEntity(), MineRubbleTrait);
    if (!heap) return null;
    return (
        <>
            {!heap.isCleared && (
                <>
                    <Interact prompt="Clear" radius={kitPressReach} />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={readFarmPromptHeight(kitPressReach)}
                    />
                </>
            )}
            <Views>
                {look === MineSealLook.CrackedWall ? (
                    <CrackedWallLook isOpen={heap.isCleared} />
                ) : (
                    !heap.isCleared && (
                        <RubbleLook
                            seed={heap.hits === 0 ? 3 : 3 + heap.hits}
                        />
                    )
                )}
            </Views>
        </>
    );
}

/** What a seal takes: its rules. */
interface SealProps {
    seal: MineSealRules;
}

//  A cracked wall faces the camera across its cell's south edge, as the
//  concept's stands in the gallery's back wall, so its cracks read from
//  the play camera wherever the farmer works it from.
/** A seal on its spot, which its swings clear once, and the cell it
 *  seals while it stands: rubble on its cell, facing the floor it is
 *  worked from, or a cracked wall across its cell's south edge. */
export function MineSeal({ seal }: SealProps) {
    const { spot } = seal;
    const world = useWorld();
    const isCleared = useWorldRead(() => isRubbleCleared(world, spot.id));
    const position: Position = readRoomPoint(spot.room, spot.cell, spot.height);
    const isWall = seal.look === MineSealLook.CrackedWall;
    const [x, y, z] = position;
    return (
        <>
            <Entity
                name={`${spot.room} ${seal.look}`}
                position={isWall ? [x, y, z + 0.4] : position}
                rotation={[0, isWall ? 0 : readFacing(spot), 0]}
                traits={[MineRubbleTrait({ spot: spot.id })]}
            >
                <SealParts look={seal.look} />
            </Entity>
            {/*  The cell it seals, as SiteGate's gate stands apart from its
                 site, so the cell opens as the last swing clears it. */}
            {!isCleared && (
                <Entity
                    name={`${spot.room} ${seal.look} seal`}
                    position={position}
                    collider={{
                        shape: box({ size: [1, 1.6, 1] }),
                        offset: [0, 0.8, 0],
                    }}
                />
            )}
        </>
    );
}

/** The cache's chest, its lid open once its reward is paid. */
function CacheLook({ isOpen }: { isOpen: boolean }) {
    const parts = useMemo(
        () =>
            shapeCache({
                fields: cacheFields.parse({ open: isOpen }),
                readGroundHeight: flatGround,
            }),
        [isOpen],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The cache's press while its reward waits, and its look. */
function CacheParts({ spot }: LandmarkProps) {
    const world = useWorld();
    const cache = useTrait(useEntity(), MineCacheTrait);
    const isReachable = useWorldRead(() => isCacheReachable(world, spot.id));
    return (
        <>
            {cache && !cache.isClaimed && isReachable && (
                <>
                    <Interact prompt="Open" radius={kitPressReach} />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={readFarmPromptHeight(kitPressReach)}
                    />
                </>
            )}
            <Views>
                <CacheLook isOpen={cache?.isOpened ?? false} />
            </Views>
        </>
    );
}

/** What a cache takes: its rules. */
interface CacheProps {
    cache: MineCacheRules;
}

/** The cache on its spot, which pays its reward once, facing its
 *  stance. */
export function MineCache({ cache: { spot } }: CacheProps) {
    return (
        <Entity
            name={`${spot.room} cache`}
            position={readRoomPoint(spot.room, spot.cell, spot.height)}
            rotation={[0, readFacing(spot), 0]}
            collider={{
                shape: box({ size: [0.8, 0.6, 0.55] }),
                offset: [0, 0.3, 0],
            }}
            traits={[MineCacheTrait({ spot: spot.id })]}
        >
            <CacheParts spot={spot} />
        </Entity>
    );
}

/** Every seal and cache of the inside. */
export function MineLandmarks() {
    return (
        <>
            {mineSeals.map((seal) => (
                <MineSeal key={seal.spot.id} seal={seal} />
            ))}
            {mineCaches.map((cache) => (
                <MineCache key={cache.spot.id} cache={cache} />
            ))}
        </>
    );
}
