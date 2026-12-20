import { keepUpdatedWhileCulled } from "@spawnite/engine";
import {
    type Camera,
    DynamicDrawUsage,
    Frustum,
    Matrix4,
    Object3D,
    type Scene,
    Sphere,
    Vector3,
} from "three";
import { readNightGlowFactor } from "../effects/heldGlow";
import { worldPlayerCap } from "../room";
import {
    createLanternCores,
    type LanternCoreProps,
    readCoreBreath,
} from "./LanternCore";

export type RemoteLanternCoreState = Pick<
    LanternCoreProps,
    "size" | "intensity" | "tint"
> & { seconds: number; phase: number };

interface RemoteLanternCore {
    glass: Object3D;
    state: RemoteLanternCoreState;
}

interface RemoteLanternCoreRegistration extends RemoteLanternCore {
    scene: Scene;
}

interface RemoteLanternCoreFrame {
    mesh: ReturnType<typeof createLanternCores>;
    scene: Scene;
    camera: Camera;
    cores: Iterable<RemoteLanternCore>;
}

const cameraAt = new Vector3();
const sizeInWorld = new Vector3();
const sphere = new Sphere();
const projection = new Matrix4();
const frustum = new Frustum();
const placed = new Matrix4();
const toMesh = new Matrix4();

/** The anchor's old draw stood under the carrier. Keep the same visibility
 *  when a parent is hidden or the socket leaves the scene. */
function isShown(glass: Object3D, scene: Scene) {
    for (let node: Object3D | null = glass; node; node = node.parent) {
        if (!node.visible) return false;
        if (node === scene) return true;
    }
    return false;
}

/** Writes the visible cores after three walks the scene, so a turn or
 *  teleport reaches the glass and its glow on the same frame. The carried
 *  socket keeps a uniform scale in the carrier's metres. */
export function updateRemoteLanternCores({
    mesh,
    scene,
    camera,
    cores,
}: RemoteLanternCoreFrame) {
    cameraAt.setFromMatrixPosition(camera.matrixWorld);
    frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        ),
        camera.coordinateSystem,
        camera.reversedDepth,
    );
    toMesh.copy(mesh.matrixWorld).invert();
    const colors = mesh.instanceColor;
    const strength = readNightGlowFactor(0);
    let index = 0;
    for (const { glass, state } of cores) {
        if (state.intensity === 0 || !isShown(glass, scene)) continue;
        const breath = readCoreBreath(state.seconds, state.phase);
        const size =
            state.size *
            (1 + breath * 0.5) *
            glass.matrixWorld.getMaxScaleOnAxis();
        sphere.center.setFromMatrixPosition(glass.matrixWorld);
        // A unit card's bound is the distance from its middle to a corner.
        sphere.radius = Math.SQRT1_2 * size;
        if (!frustum.intersectsSphere(sphere)) continue;

        // Face the camera's eye, as the plain carried core does.
        placed
            .lookAt(cameraAt, sphere.center, Object3D.DEFAULT_UP)
            .scale(sizeInWorld.setScalar(size))
            .setPosition(sphere.center)
            .premultiply(toMesh);
        mesh.setMatrixAt(index, placed);
        const value = state.intensity * strength * (1 + breath);
        const { tint } = state;
        colors.setXYZ(
            index,
            (tint?.r ?? 1) * value,
            (tint?.g ?? 1) * value,
            (tint?.b ?? 1) * value,
        );
        index += 1;
    }
    mesh.count = index;
    if (index === 0) return;
    mesh.instanceMatrix.addUpdateRange(0, index * 16);
    colors.addUpdateRange(0, index * 3);
    mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
}

const batches = new WeakMap<
    Scene,
    {
        mesh: ReturnType<typeof createLanternCores>;
        cores: Set<RemoteLanternCore>;
    }
>();

function addRemoteLanternCoreBatch(scene: Scene) {
    // One carrier per player fits in the room; the player's own core draws
    // apart. Keep the buffers stable as players arrive and leave.
    const mesh = createLanternCores(worldPlayerCap);
    mesh.name = "remote-lantern-cores";
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    const cores = new Set<RemoteLanternCore>();
    mesh.onBeforeRender = function drawRemoteLanternCores(
        _renderer,
        _scene,
        camera,
    ) {
        updateRemoteLanternCores({ mesh, scene, camera, cores });
    };
    const batch = { mesh, cores };
    batches.set(scene, batch);
    scene.add(mesh);
    return batch;
}

/** Registers a mounted glass in the batch for its scene until the
 *  returned function releases it. */
export function registerRemoteLanternCore({
    glass,
    scene,
    state,
}: RemoteLanternCoreRegistration) {
    const batch = batches.get(scene) ?? addRemoteLanternCoreBatch(scene);
    // A culled carrier can still move before the moth emitter mounts.
    const releaseGlass = keepUpdatedWhileCulled(glass);
    const core = { glass, state };
    batch.cores.add(core);
    return () => {
        if (!batch.cores.delete(core)) return;
        releaseGlass();
        if (batch.cores.size > 0) return;
        scene.remove(batch.mesh);
        batch.mesh.material.dispose();
        batch.mesh.dispose();
        batches.delete(scene);
    };
}
