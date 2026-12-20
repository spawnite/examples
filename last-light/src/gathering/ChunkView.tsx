import {
    defineTraitView,
    GroundTrait,
    ModelView,
    TransformTrait,
    useQueryFirst,
    useTrait,
    type EntityViewProps,
} from "@spawnite/engine";
import { hashNumbers } from "@spawnite/engine/core";
import { sulfurRockBrokenModel } from "../content/sulfur-rock";
import { ChunkTrait } from "./chunks";
import { Material } from "./resources";

//  A chunk on the ground as a page draws it: a short length of the
//  forest's fallen log for wood, a few of the floor's pale small rocks for
//  ore, and for sulfur a few pieces of the sulfur rock's own broken block,
//  so a loose piece reads as yellow sulfur and never as a stick. Each is
//  turned by its place, so a felled tree's lie apart. Registered at
//  module scope, before the inventory plugin's setup registers its own
//  loot gem, so a chunk takes this view.

/** One drawn piece of a chunk: its model, its scale against the file, and
 *  where it lies and how it turns about the chunk's place. */
export interface ChunkPiece {
    model: string;
    scale: number;
    position: readonly [number, number, number];
    yawRadians: number;
}

/** Each of `pieces`' heights over the chunk's place `at`, with the chunk
 *  turned `turn` radians about it: the ground's height under the piece's
 *  own place, so a piece off the middle neither floats nor sinks on a
 *  slope. */
export function seatChunkPieces(
    pieces: readonly ChunkPiece[],
    at: { x: number; y: number; z: number },
    turn: number,
    readHeightAt: (point: { x: number; z: number }) => number,
): number[] {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return pieces.map(({ position: [x, , z] }) => {
        const place = {
            x: at.x + x * cos + z * sin,
            z: at.z - x * sin + z * cos,
        };
        return readHeightAt(place) - at.y;
    });
}

/** The fallen log is 2.75 m long, so a chunk of it is about a metre. */
const logPieces: readonly ChunkPiece[] = [
    { model: "log-fallen", scale: 0.38, position: [0, 0, 0], yawRadians: 0 },
];

/** The floor's small rocks, pale against the grass and the rock's shadow,
 *  where a dark piece of the ore's own block sinks into it. */
const orePieces: readonly ChunkPiece[] = [
    { model: "rocks-small", scale: 0.85, position: [0, 0, 0], yawRadians: 0 },
];

/** Pieces of the sulfur rock's broken block, 1.7 m across at scale 1: one
 *  about 0.37 m across and two smaller beside it, each bedded as the block
 *  is. */
const sulfurPieces: readonly ChunkPiece[] = [
    {
        model: sulfurRockBrokenModel,
        scale: 0.22,
        position: [0, 0, 0],
        yawRadians: 0,
    },
    {
        model: sulfurRockBrokenModel,
        scale: 0.14,
        position: [0.24, 0, 0.1],
        yawRadians: 1.9,
    },
    {
        model: sulfurRockBrokenModel,
        scale: 0.11,
        position: [-0.14, 0, 0.2],
        yawRadians: 4,
    },
];

/** How a chunk of `material` lies: pieces of its rock for sulfur, the
 *  floor's small rocks for ore and iron, and a log for every wood. */
export function readChunkLook(material: string): {
    pieces: readonly ChunkPiece[];
} {
    if (material === Material.Ore || material === Material.Iron)
        return { pieces: orePieces };
    if (material === Material.Sulfur) return { pieces: sulfurPieces };
    return { pieces: logPieces };
}

function ChunkView({ entity }: EntityViewProps) {
    const chunk = useTrait(entity, ChunkTrait);
    const at = useTrait(entity, TransformTrait)?.position;
    const ground = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    if (!chunk) return null;
    const { pieces } = readChunkLook(chunk.material);
    const turn =
        hashNumbers(
            Math.round((at?.x ?? 0) * 10),
            Math.round((at?.z ?? 0) * 10),
        ) *
        Math.PI *
        2;
    const heights =
        at && ground
            ? seatChunkPieces(pieces, at, turn, (point) =>
                  ground.readHeightAt(point),
              )
            : pieces.map((piece) => piece.position[1]);
    return (
        <group rotation-y={turn}>
            {pieces.map((piece, index) => (
                <group
                    key={index}
                    position={[
                        piece.position[0],
                        heights[index],
                        piece.position[2],
                    ]}
                    rotation-y={piece.yawRadians}
                    scale={piece.scale}
                >
                    <ModelView name={piece.model} />
                </group>
            ))}
        </group>
    );
}

defineTraitView(ChunkTrait, ChunkView);
