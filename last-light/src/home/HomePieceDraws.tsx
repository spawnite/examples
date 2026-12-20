import { ModelView, type ModelMaterial } from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import type { WallPlace } from "./draws";
import type { HomePieceDraw } from "./pieceDraws";

/** A piece's cell, turn and variant, as its record holds them: what a
 *  model's draw and facing are picked by. */
export interface PiecePlace extends WallPlace {
    variant: string;
}

/** What a piece's models are drawn for: a placed piece's entity, or none
 *  and the material every model wears in place of its own, for the
 *  hammer's preview, which draws the piece as it will stand. `place`
 *  stands for the entity's record where none is given, as a warm copy
 *  draws each draw and facing a placed piece can wear. */
export interface PieceModelsProps {
    entity?: Entity;
    preview?: ModelMaterial;
    /** For a preview, the placed piece whose look it copies, such as a
     *  door's open leaf or a wall's draw, without its place: the take-down
     *  draws the piece it aims at as it stands. */
    poseOf?: Entity;
    place?: PiecePlace;
}

/** Props for rendering a home piece's static draw list as `ModelView`s. */
export interface HomePieceDrawsProps {
    readonly entity?: Entity;
    readonly preview?: ModelMaterial;
    readonly draws: readonly HomePieceDraw[];
}

/** Renders `draws` in the piece's own frame, handing each static model
 *  `entity` so it stands in the sun's cached shadow, or, for the hammer's
 *  preview, no entity and `preview` in place of each draw's material. */
export function HomePieceDraws({
    entity,
    preview,
    draws,
}: HomePieceDrawsProps) {
    return draws.map((draw, index) => {
        const key = `${draw.model}:${index}`;
        const material = preview ?? draw.material;
        const materialProps = material !== undefined ? { material } : {};
        if (!draw.position && !draw.rotation && !draw.scale)
            return (
                <ModelView
                    key={key}
                    name={draw.model}
                    entity={entity}
                    {...materialProps}
                />
            );
        return (
            <group
                key={key}
                position={draw.position ? [...draw.position] : undefined}
                rotation={draw.rotation ? [...draw.rotation] : undefined}
                scale={draw.scale ? [...draw.scale] : undefined}
            >
                <ModelView
                    name={draw.model}
                    entity={entity}
                    {...materialProps}
                />
            </group>
        );
    });
}
