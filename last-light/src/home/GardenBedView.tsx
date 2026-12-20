import { HomePieceDraws, type PieceModelsProps } from "./HomePieceDraws";
import { readHomePieceDraws } from "./pieceDraws";
import { HomePiece } from "./pieces";

/** The bed's size in metres: its frame's side and its height, as its
 *  collider in `kit.ts`. */
export const gardenBedSize = { side: 1.8, height: 0.4 } as const;

const gardenBedDraws = readHomePieceDraws(HomePiece.GardenBed);

/** The bed's model, in the preview's material where it draws one. */
export function GardenBedModels({ entity, preview }: PieceModelsProps) {
    return (
        <HomePieceDraws
            entity={entity}
            preview={preview}
            draws={gardenBedDraws}
        />
    );
}
