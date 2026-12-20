import {
    box,
    createSeededRandom,
    Entity,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import { BuildStageTrait } from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { mineTimber } from "../kits/diorama-village/painters/cave";
import { mineMouths } from "../maps/minePlaces";
import { MineDoor } from "./mineRooms";
import { RepairPrompt } from "./RepairParts";
import { isMouthOpen, MineMouthTrait, mouthRules } from "./mineDoors";

//  Each mouth boarded, as the design's concept draws it: rough planks
//  nailed across the mouth, one taken down at each stage paid, and a door
//  once the last comes down.

/** The planks across a mouth, and how they hang: the metres across, the
 *  lowest and the highest plank's middle, each plank's height and
 *  thickness, and the most a plank tips from level. */
const boardShape = {
    width: 2.1,
    lowest: 0.45,
    highest: 1.75,
    height: 0.24,
    thickness: 0.05,
    tipRadians: 0.12,
};

/** Metres the planks stand out from the mouth's face: just past its
 *  frame's posts, which stand 0.3 m out. */
const boardsOut = 0.36;

/** The planks a mouth holds while boarded: four, the last stage taking
 *  the rest. */
const boardCount = 4;

/** Where `door`'s planks stand: across its mouth, just out from its
 *  face, its threshold standing 0.4 m out. */
function readBoardsPlace(door: MineDoor): Position {
    const [x, y, z] = mineMouths[door].threshold;
    return [x, y, z - 0.4 + boardsOut];
}

/** `count` rough planks across a mouth, each tipped a little by `seed`. */
function Planks({ count, seed }: { count: number; seed: number }) {
    const parts = useMemo(() => {
        const random = createSeededRandom(seed);
        const builder = createMeshBuilder();
        const { width, lowest, highest, height, thickness, tipRadians } =
            boardShape;
        for (let index = 0; index < count; index += 1) {
            const middle =
                lowest + ((highest - lowest) * index) / (boardCount - 1);
            const tip = (random() * 2 - 1) * tipRadians;
            const sine = Math.sin(tip);
            const cosine = Math.cos(tip);
            //  Each plank turns about its own middle, so it lies across.
            builder.addBox(
                mineTimber,
                [-width / 2, middle - height / 2, 0],
                [width / 2, middle + height / 2, thickness],
                [],
                ([x, y, z]) => [
                    x * cosine - (y - middle) * sine,
                    middle + x * sine + (y - middle) * cosine,
                    z,
                ],
            );
        }
        return builder.build();
    }, [count, seed]);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The collider across a boarded mouth. */
const boardsCollider = {
    shape: box({ size: [boardShape.width, 2, 0.3] }),
    offset: [0, 1, 0] as Position,
};

/** A mouth whose room is not built: its planks nailed fast, with no
 *  price, and its way shut. */
function BoardedMouth({ door }: { door: MineDoor }) {
    return (
        <Entity
            name={`${door} mouth boards`}
            position={readBoardsPlace(door)}
            collider={boardsCollider}
        >
            <Views>
                <Planks count={boardCount} seed={door.length * 31} />
            </Views>
        </Entity>
    );
}

/** The planks left on a mouth at its site's stage: fewer at each stage
 *  paid. */
function StagedPlanks({ door, seed }: { door: MineDoor; seed: number }) {
    const world = useWorld();
    const rules = mouthRules[door];
    const left = useWorldRead(() => {
        const stage = world
            .query(MineMouthTrait)
            .find((mouth) => mouth.get(MineMouthTrait)?.door === door)
            ?.get(BuildStageTrait)?.stage;
        const stages = rules?.buildStages ?? 1;
        return Math.ceil((boardCount * (stages - (stage ?? 0))) / stages);
    });
    return <Planks count={left} seed={seed} />;
}

/** Each mouth's press, named for the room it opens, as the goal plate
 *  names it. */
const mouthWords: Record<MineDoor, string> = {
    [MineDoor.West]: "Open the drift",
    [MineDoor.Main]: "Open the workings",
    [MineDoor.Ledge]: "Open the gallery",
};

/** A mouth the player opens: a plank or two taken down at each press
 *  that pays a stage, and its door clear after the last. */
function PayableMouth({ door }: { door: MineDoor }) {
    const world = useWorld();
    const isOpen = useWorldRead(() => isMouthOpen(world, door));
    const rules = mouthRules[door];
    const shape = useMemo(() => rules && { ...rules, depth: 1.8 }, [rules]);
    if (!rules || !shape) return null;
    const position = readBoardsPlace(door);
    return (
        <>
            <Entity
                name={`${door} mouth`}
                position={position}
                traits={[
                    MineMouthTrait({ door }),
                    BuildStageTrait({
                        cost: rules.cost,
                        buildStages: rules.buildStages,
                    }),
                ]}
            >
                {!isOpen && (
                    <>
                        <RepairPrompt shape={shape} word={mouthWords[door]} />
                        <Views>
                            <StagedPlanks door={door} seed={door.length * 31} />
                        </Views>
                    </>
                )}
            </Entity>
            {!isOpen && (
                <Entity
                    name={`${door} mouth boards`}
                    position={position}
                    collider={boardsCollider}
                />
            )}
        </>
    );
}

/** The mountainside's three mouths: each payable where its room is
 *  built, and boarded fast where it is not. */
export function MineMouths() {
    return Object.values(MineDoor).map((door) =>
        mouthRules[door] ? (
            <PayableMouth key={door} door={door} />
        ) : (
            <BoardedMouth key={door} door={door} />
        ),
    );
}
