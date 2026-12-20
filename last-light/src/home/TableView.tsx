import { readModel, useWorldRead, type ModelName } from "@spawnite/engine";
import { useMemo } from "react";
import { BoxGeometry, MeshStandardMaterial } from "three";
import { HomePieceDraws, type PieceModelsProps } from "./HomePieceDraws";
import { readHomePieceDraws } from "./pieceDraws";
import { HomePiece } from "./pieces";
import { readDrawnTableTier, readTableTier, TableTier } from "./table";
import { readTableLevel } from "./tableLevel";

//  The crafting table as a page draws it. Until its model is drawn, a
//  stand-in of plain boards the size of its collider: a top on four legs
//  with a back board on its -z, so its front, the open side a player
//  stands at, faces the piece's +z as the chest's lock does.
//  Once a model is registered, a tier wears its own look, else tier I's.
//  ponytail: a stand-in of boxes until `home-crafting-table` is baked.

/** The table's size in metres: its top's width and depth, and its height
 *  to the top's face, as its collider in `kit.ts`. */
export const tableSize = { width: 1.6, depth: 0.8, height: 0.9 } as const;

const topThick = 0.08;
const leg = 0.09;
const boardHeight = 0.5;

const wood = new MeshStandardMaterial({ color: "#7a5636", roughness: 0.9 });
const box = new BoxGeometry(1, 1, 1);

/** Each board as its size and its middle. */
const boards: readonly {
    size: [number, number, number];
    at: [number, number, number];
}[] = [
    {
        size: [tableSize.width, topThick, tableSize.depth],
        at: [0, tableSize.height - topThick / 2, 0],
    },
    ...[-1, 1].flatMap((sideX) =>
        [-1, 1].map((sideZ) => ({
            size: [leg, tableSize.height - topThick, leg] as [
                number,
                number,
                number,
            ],
            at: [
                (sideX * (tableSize.width - leg)) / 2,
                (tableSize.height - topThick) / 2,
                (sideZ * (tableSize.depth - leg)) / 2,
            ] as [number, number, number],
        })),
    ),
    {
        size: [tableSize.width, boardHeight, 0.05],
        at: [0, tableSize.height + boardHeight / 2, -tableSize.depth / 2],
    },
];

/** Whether a model is registered under `name`.
 *  ponytail: the engine exports no such read, so this catches
 *  `readModel`'s throw; an engine `hasModel` would replace it. */
function isRegistered(name: ModelName): boolean {
    try {
        readModel(name);
        return true;
    } catch {
        return false;
    }
}

/** The table's model for its tier, or its stand-in of boards, in the
 *  preview's material where it draws one. The take-down's preview reads
 *  the tier of the table it copies, `poseOf`, without its place. */
export function TableModels({ entity, preview, poseOf }: PieceModelsProps) {
    const tier = useWorldRead(
        (world) =>
            readTableTier(readTableLevel(world, entity ?? poseOf)) ??
            TableTier.One,
    );
    const drawnTier = readDrawnTableTier(tier, isRegistered);
    if (!drawnTier) return <TableBoards preview={preview} />;
    return (
        <HomePieceDraws
            entity={entity}
            preview={preview}
            draws={readHomePieceDraws(HomePiece.CraftingTable, {
                tableTier: drawnTier,
            })}
        />
    );
}

/** The stand-in's boards. */
function TableBoards({ preview }: Pick<PieceModelsProps, "preview">) {
    const material = useMemo(() => preview?.(wood) ?? wood, [preview]);
    return (
        <group>
            {boards.map(({ size, at }, index) => (
                <mesh
                    key={index}
                    geometry={box}
                    material={material}
                    position={at}
                    scale={size}
                    castShadow
                    receiveShadow
                />
            ))}
        </group>
    );
}
