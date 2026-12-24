import { cosine as readCosine, sine as readSine } from "@spawnite/engine/core";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DynamicDrawUsage,
    Mesh,
    MeshBasicMaterial,
    Vector3,
    type Camera,
    type Vector2Like,
} from "three";
import type { Size } from "@react-three/fiber";
import { plateau } from "../../land/layout";
import type { MarketSpot } from "../layout";
import { columns, rows, type Picture, type paintPictures } from "./pictures";

interface MarkOptions extends Vector2Like {
    width: number;
    height?: number;
    signVariant?: number;
    angleRadians?: number;
    colour?: string;
    opacity?: number;
}
type Pictures = NonNullable<ReturnType<typeof paintPictures>>;
export type ScreenSize = Pick<Size, "width" | "height">;
export const paymentStops = 20;
/** The draw order of the marks painted on the ground. */
export const groundMarkOrder = 1;

export function readPixelsPerMetre({ camera, size }: ViewOptions) {
    return (camera.projectionMatrix.elements[0] * size.width) / 2;
}

const corners = [
    [-0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
    [0.5, -0.5],
];

/** Two draws share the pictures. A character can cover a ground mark.
 * A price and the edge pointer must stay legible even during a purchase. */
export function createMarks(pictures: Pictures, ground: boolean) {
    const geometry = new BufferGeometry();
    const capacity = ground ? 3 * paymentStops + 10 : 48;
    const position = new BufferAttribute(
        new Float32Array(capacity * 12),
        3,
    ).setUsage(DynamicDrawUsage);
    const uv = new BufferAttribute(new Float32Array(capacity * 8), 2).setUsage(
        DynamicDrawUsage,
    );
    const colours = new BufferAttribute(
        new Float32Array(capacity * 16),
        4,
    ).setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    geometry.setAttribute("uv", uv);
    geometry.setAttribute("color", colours);
    const indices: number[] = [];
    for (let start = 0; start < capacity * 4; start += 4)
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    geometry.setIndex(indices);
    geometry.setDrawRange(0, 0);
    const material = new MeshBasicMaterial({
        map: pictures.map,
        transparent: true,
        depthWrite: false,
        depthTest: ground,
        vertexColors: true,
        toneMapped: false,
        fog: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = ground ? groundMarkOrder : 25;
    mesh.raycast = () => undefined;
    const tint = new Color();
    const projected = new Vector3();
    let count = 0;
    return {
        mesh,
        draw(
            picture: Picture,
            {
                x,
                y,
                width,
                height = width,
                signVariant,
                angleRadians = 0,
                colour = "#ffffff",
                opacity = 1,
            }: MarkOptions,
        ) {
            const cell = pictures.cells.get(picture);
            if (cell === undefined || count >= capacity)
                throw new Error(
                    "Market guidance needs a picture slot for " + picture,
                );
            const cosine = readCosine(angleRadians);
            const sine = readSine(angleRadians);
            const span = signVariant === undefined ? 1 : 2;
            const column = (cell % columns) + (signVariant ?? 0) * span;
            tint.set(colour);
            for (let index = 0; index < 4; index++) {
                const [across, down] = corners[index];
                const left = x + across * width * cosine - down * height * sine;
                const top = y + down * height * cosine + across * width * sine;
                const vertex = count * 4 + index;
                if (ground) position.setXYZ(vertex, left, plateau + 0.027, top);
                else position.setXYZ(vertex, left, -top, 0);
                uv.setXY(
                    vertex,
                    (column + (0.5 + across) * span) / columns,
                    1 - (Math.floor(cell / columns) + 0.5 + down) / rows,
                );
                colours.setXYZW(vertex, tint.r, tint.g, tint.b, opacity);
            }
            count++;
        },
        project([x, z]: MarketSpot, { camera, size }: ViewOptions, height = 0) {
            projected.set(x, plateau + height, z).project(camera);
            return {
                x: ((1 + projected.x) * size.width) / 2,
                y: ((1 - projected.y) * size.height) / 2,
            };
        },
        finish({ camera, size }: ViewOptions) {
            if (!ground) {
                mesh.position.set(-1, 1, 0.5).unproject(camera);
                mesh.quaternion.copy(camera.quaternion);
                mesh.scale.set(
                    2 / (camera.projectionMatrix.elements[0] * size.width),
                    2 / (camera.projectionMatrix.elements[5] * size.height),
                    1,
                );
            }
            geometry.setDrawRange(0, count * 6);
            mesh.visible = count > 0;
            position.needsUpdate = uv.needsUpdate = colours.needsUpdate = true;
            count = 0;
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}
export interface ViewOptions {
    camera: Camera;
    size: ScreenSize;
}
export type Marks = ReturnType<typeof createMarks>;
