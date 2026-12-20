import type { Mesh, Object3D } from "three";

//  A layer every car in a scene draws in, one mesh and one draw for them
//  all: the first car to take it makes and mounts it, and the last to let
//  it go takes it down. A car takes and lets go in its effect, so a car
//  that replaces the last one in a commit, and an effect run again, each
//  meet the layer that is mounted.

/** A layer's mesh, which the scene holds while a car holds the layer, and
 *  any others it draws by another material, mounted beside it. */
export interface SceneLayer {
    mesh: Mesh;
    others?: readonly Mesh[];
}

/** One car's hold on its scene's layer. */
export interface HeldLayer<Layer extends SceneLayer> {
    layer: Layer;
    /** Lets go of the layer, once: the last car's takes it down. */
    release: () => void;
}

/** Each scene's layer made by `create`, shared by the cars that hold it. */
export function createSceneLayers<Layer extends SceneLayer>(
    create: () => Layer,
) {
    const entries = new WeakMap<Object3D, { layer: Layer; users: number }>();
    return {
        /** Holds `scene`'s layer, made and mounted if no car holds it. */
        acquire(scene: Object3D): HeldLayer<Layer> {
            let entry = entries.get(scene);
            if (!entry) {
                entry = { layer: create(), users: 0 };
                entries.set(scene, entry);
                scene.add(entry.layer.mesh, ...(entry.layer.others ?? []));
            }
            const held = entry;
            held.users++;
            let isHeld = true;
            return {
                layer: held.layer,
                release() {
                    if (!isHeld) return;
                    isHeld = false;
                    held.users--;
                    if (held.users > 0) return;
                    for (const mesh of [
                        held.layer.mesh,
                        ...(held.layer.others ?? []),
                    ]) {
                        mesh.removeFromParent();
                        mesh.geometry.dispose();
                    }
                    if (entries.get(scene) === held) entries.delete(scene);
                },
            };
        },
    };
}
