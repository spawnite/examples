import { Color, type Object3D } from "three";
import type { Side } from "../../rules/sides";
import { createGlowCard, writeSideGlow } from "./effectLook";
import {
    readFanRays,
    readGlow,
    readHotCore,
    readRing,
    readThinRing,
} from "./effectSprites";
import type { DrawnEffectCard, PointEffectCard } from "./sandFan";

//  The glow cards a point effect draws from its card timeline: one mesh a
//  card, built hidden, and each frame placed, sized and tinted from its
//  drawn record.

/** Each card sprite's texture. */
const cardSprites: Record<
    PointEffectCard["sprite"],
    () => ReturnType<typeof readGlow>
> = {
    core: readHotCore,
    glow: readGlow,
    ring: readRing,
    thin: readThinRing,
    rays: readFanRays,
};

/** The warm white of a flash, and the pearl's pink-white, before their
 *  brightness. */
const cardTints = {
    warm: new Color(1, 0.9, 0.72),
    pearl: new Color(1, 0.84, 0.9),
};

/** Hides each of an idle effect's `meshes` again, on every idle frame.
 *  ponytail: the engine's warm passes can leave a mesh that was built
 *  hidden shown, which drew the bloom's pearl at the court's centre before
 *  any bloom played. Lift it once the engine puts back each part it shows. */
export function holdHidden(meshes: readonly Object3D[]) {
    for (const mesh of meshes) mesh.visible = false;
}

/** A mesh for each card of `list`, hidden, in its order. */
export function createEffectCardMeshes(list: readonly PointEffectCard[]) {
    return list.map((card) => {
        const mesh = createGlowCard(cardSprites[card.sprite](), {
            renderOrder: 2,
        });
        //  A flash draws over the ball, as the hit's contact cards do, so
        //  the ball bursts into it.
        if (card.isFlash) {
            mesh.material.depthTest = false;
            mesh.renderOrder = 3;
        }
        if (card.facing === "ground") mesh.rotation.x = -Math.PI / 2;
        //  Turned at each draw to the camera that draws it, so a still from
        //  another camera sees it face on as the player's does.
        else
            mesh.onBeforeRender = (_renderer, _scene, camera) => {
                mesh.quaternion.copy(camera.quaternion);
                mesh.updateMatrixWorld();
            };
        return mesh;
    });
}

/** The meshes `createEffectCardMeshes` made, each written from its drawn
 *  record, tinted for `side`. */
export function writeEffectCardMeshes(
    list: readonly PointEffectCard[],
    meshes: readonly ReturnType<typeof createGlowCard>[],
    { drawn, side }: EffectCardFrame,
) {
    list.forEach((card, index) => {
        const mesh = meshes[index];
        const record = drawn[index];
        if (!mesh || !record) return;
        mesh.visible = record.opacity > 0;
        if (!mesh.visible) return;
        mesh.position.set(record.x, record.y, record.z);
        mesh.scale.set(record.width, record.height, 1);
        const { color } = mesh.material;
        if (card.tint === "side")
            writeSideGlow(color, side, card.glow, card.heat);
        else color.copy(cardTints[card.tint]).multiplyScalar(card.glow);
        mesh.material.opacity = record.opacity;
    });
}

/** A frame of an effect's cards: their drawn records and the scoring
 *  side. */
export interface EffectCardFrame {
    drawn: readonly DrawnEffectCard[];
    side: Side;
}
