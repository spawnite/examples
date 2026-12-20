import {
    AdditiveBlending,
    Color,
    DataTexture,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedMesh,
    Matrix4,
    type Mesh,
    NearestFilter,
    NormalBlending,
    PlaneGeometry,
    Quaternion,
    SRGBColorSpace,
    Vector3,
    type Camera,
} from "three";
import { instancedBufferAttribute } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { useEffect } from "react";

/** What holds memory on the graphics card until told to let go. */
interface Disposable {
    dispose(): void;
}

/** Lets go of what a view made itself and draws through `primitive`, which
 *  React Three Fiber leaves to its maker, as the view leaves. */
export function useDisposal(...owned: readonly Disposable[]) {
    useEffect(
        () => () => {
            for (const each of owned) each.dispose();
        },
        owned,
    );
}

/** 0 to 1 as `value` goes `from` to `to`, eased at both ends. */
export const smooth = (from: number, to: number, value: number) => {
    const share = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return share * share * (3 - 2 * share);
};
export const fraction = (value: number) => value - Math.floor(value);
/** A fixed draw of 0 to 1 for a mark's number. */
export const draw = (index: number, salt: number) =>
    fraction(Math.sin(index * 127.1 + salt * 311.7) * 43758.5453);

/** A small picture from rows of characters, each a colour with its
 *  alpha, or none. */
export function paint(
    rows: readonly string[],
    colours: Record<string, number[]>,
) {
    const height = rows.length;
    const width = rows[0].length;
    const data = new Uint8Array(width * height * 4);
    rows.forEach((row, y) =>
        Array.from(row).forEach((cell, x) =>
            data.set(
                colours[cell] ?? [0, 0, 0, 0],
                ((height - 1 - y) * width + x) * 4,
            ),
        ),
    );
    const texture = new DataTexture(data, width, height);
    texture.magFilter = texture.minFilter = NearestFilter;
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

interface CardsOptions {
    capacity: number;
    map: DataTexture;
    isGlowing?: boolean;
}

/** One instanced draw of small pictures, written anew each frame. */
export class Cards {
    readonly mesh: InstancedMesh<PlaneGeometry, MeshBasicNodeMaterial>;
    private readonly map: DataTexture;
    private readonly opacity: InstancedBufferAttribute;
    private readonly matrix = new Matrix4();
    private count = 0;
    constructor({ capacity, map, isGlowing = false }: CardsOptions) {
        this.map = map;
        this.opacity = new InstancedBufferAttribute(
            new Float32Array(capacity),
            1,
        );
        this.opacity.setUsage(DynamicDrawUsage);
        const material = new MeshBasicNodeMaterial({
            map,
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: isGlowing ? AdditiveBlending : NormalBlending,
        });
        material.opacityNode = instancedBufferAttribute<"float">(
            this.opacity,
            "float",
        );
        this.mesh = new InstancedMesh(
            new PlaneGeometry(1, 1),
            material,
            capacity,
        );
        this.mesh.instanceColor = new InstancedBufferAttribute(
            new Float32Array(capacity * 3).fill(1),
            3,
        );
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 10;
    }
    dispose() {
        this.map.dispose();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.dispose();
    }
    begin() {
        this.count = 0;
    }
    add(
        at: Vector3,
        turn: Quaternion,
        size: Vector3,
        colour: Color,
        opacity: number,
    ) {
        if (opacity <= 0.01 || this.count >= this.opacity.count) return;
        this.mesh.setMatrixAt(this.count, this.matrix.compose(at, turn, size));
        this.mesh.setColorAt(this.count, colour);
        this.opacity.setX(this.count, opacity);
        this.count += 1;
    }
    end() {
        this.mesh.count = this.count;
        this.mesh.visible = this.count > 0;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.opacity.needsUpdate = true;
        if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
}

/** Turns a card to the camera. */
export function faceCamera(mesh: Mesh, camera: Camera) {
    mesh.quaternion.copy(camera.quaternion);
}

/** Points a plane's corners at one cell of an atlas, its rows counted
 *  down from the image's top. */
export function setCell(
    geometry: PlaneGeometry,
    atlas: { width: number; height: number },
    cell: { x: number; y: number; width: number; height: number },
) {
    const uv = geometry.attributes.uv;
    const left = cell.x / atlas.width;
    const right = (cell.x + cell.width) / atlas.width;
    const top = 1 - cell.y / atlas.height;
    const bottom = 1 - (cell.y + cell.height) / atlas.height;
    uv.setXY(0, left, top);
    uv.setXY(1, right, top);
    uv.setXY(2, left, bottom);
    uv.setXY(3, right, bottom);
    uv.needsUpdate = true;
}

/** Moves `at` toward the camera by `metres` and shrinks `size` with it,
 *  so it stands where it stood on the screen but passes over the knee-high
 *  cover and still behind the player's character. */
export function pull(
    at: Vector3,
    size: Vector3,
    camera: Camera,
    metres: number,
) {
    const distance = at.distanceTo(camera.position);
    const share = metres / distance;
    at.lerp(camera.position, share);
    size.multiplyScalar(1 - share);
}
