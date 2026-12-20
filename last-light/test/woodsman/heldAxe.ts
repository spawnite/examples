import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Entity } from "@spawnite/engine";
import { HandRefTrait } from "@spawnite/engine/core";
import { Tool } from "../../src/gathering/tool";
import { keeperToolItemHolds } from "../../src/woodsman/toolPose";

const inGrip = (tool: Tool.Axe | Tool.Pick) => {
    const { position, rotation, scale } = keeperToolItemHolds[tool];
    return new Matrix4().compose(
        new Vector3(...(position ?? [0, 0, 0])),
        new Quaternion().setFromEuler(new Euler(...(rotation ?? [0, 0, 0]))),
        new Vector3().setScalar(scale ?? 1),
    );
};
const toolsInGrip = {
    [Tool.Axe]: inGrip(Tool.Axe),
    [Tool.Pick]: inGrip(Tool.Pick),
};

/** Where a swung tool's model stands in the world in `character`'s right
 *  hand as posed now: hung from his right grip by its hold's place and
 *  turn, as `HeldItem` hangs a hand-placed item. `WoodsmanTool` turns the
 *  model half round inside a `ModelView` that turns it half round again,
 *  so the frame is the model's own axes. */
export function readToolFrame(
    character: Entity,
    tool: Tool.Axe | Tool.Pick,
    into = new Matrix4(),
) {
    const grip = character.get(HandRefTrait)?.object;
    if (!grip) throw new Error("The keeper's body hangs no right grip.");
    grip.updateWorldMatrix(true, false);
    return into.multiplyMatrices(grip.matrixWorld, toolsInGrip[tool]);
}

/** Where the hatchet's model stands in the world, as `readToolFrame`. */
export function readAxeFrame(character: Entity, into = new Matrix4()) {
    return readToolFrame(character, Tool.Axe, into);
}
