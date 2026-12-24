import { sine, cosine } from "@spawnite/engine/core";
import {
    Color,
    Shape,
    ShapeGeometry,
    type InstancedMesh,
    type Object3D,
} from "three";
import { plateau } from "../../land/layout";
import {
    addLathe,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { marketSpots } from "../layout";

export const sweepCoinSeconds = 0.23;

export function createCoinGeometry() {
    const coin: Builder = { positions: [], colours: [] };
    addLathe(coin, {
        at: [0, 0, 0],
        segments: 12,
        outline: [
            [0, -0.08],
            [0.28, -0.08],
            [0.34, -0.03],
            [0.34, 0.026],
            [0.29, 0.08],
            [0.238, 0.08],
            [0.22, 0.055],
            [0, 0.055],
        ],
        colourAt: (height) => {
            if (height < -0.03) return new Color("#ad570a");
            if (height < 0.026) return new Color("#ffad03");
            if (height < 0.055) return new Color("#c36708");
            if (height === 0.055) return new Color("#ffb307");
            if (height < 0.08) return new Color("#b75808");
            return new Color("#ffec72");
        },
    });
    const point = (index: number): Point => {
        const angle = (index * Math.PI) / 5;
        const radius = index % 2 === 0 ? 0.21 : 0.095;
        return [sine(angle) * radius, 0.065, cosine(angle) * radius];
    };
    for (let index = 0; index < 10; index++) {
        addTriangle(coin, {
            corners: [[0, 0.085, 0], point(index), point(index + 1)],
            colour: new Color(index % 2 ? "#fff4a7" : "#fffad7"),
        });
    }
    return finishGeometry(coin);
}

export function createGlintGeometry() {
    const shape = new Shape();
    shape.moveTo(0, 1);
    shape.quadraticCurveTo(0.09, 0.12, 0.76, 0);
    shape.quadraticCurveTo(0.09, -0.12, 0, -1);
    shape.quadraticCurveTo(-0.09, -0.12, -0.76, 0);
    shape.quadraticCurveTo(-0.09, 0.12, 0, 1);
    return new ShapeGeometry(shape, 3);
}

const [pileX, pileZ] = marketSpots.pile;
export const pile: Point[] = [];
for (const [x, z, height] of [
    [0, -0.36, 7],
    [-0.4, 0.24, 3],
    [0.37, 0.26, 4],
]) {
    for (let index = 0; index < height; index++) {
        pile.push([
            pileX + x + sine(index * 2) * 0.026,
            plateau + 0.08 + index * 0.158,
            pileZ + z,
        ]);
    }
}

export function stamp(mesh: InstancedMesh, pose: Object3D) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    pose.updateMatrix();
    mesh.setMatrixAt(mesh.count++, pose.matrix);
}

interface StarterOptions {
    coins: InstancedMesh;
    stars: InstancedMesh;
    pose: Object3D;
    seconds: number;
    reduced: boolean;
}
export function drawStarter({
    coins,
    stars,
    pose,
    seconds,
    reduced,
}: StarterOptions) {
    pose.scale.setScalar(1);
    for (const position of pile) {
        pose.position.fromArray(position);
        pose.rotation.set(0, pose.position.y * 2, 0);
        stamp(coins, pose);
    }
    for (let index = 0; index < 2; index++) {
        const wave = Math.max(0, cosine(seconds * 4.8 + index * 2.2));
        const size = reduced ? 0.11 : 0.045 + 0.19 * wave * wave;
        pose.position.set(
            pileX + (index ? -0.48 : 0.18),
            plateau + (index ? 0.61 : 1.18),
            pileZ + (index ? 0.24 : -0.14),
        );
        pose.scale.setScalar(size);
        pose.rotation.set(-0.7, 0, 0.1);
        stamp(stars, pose);
    }
}
