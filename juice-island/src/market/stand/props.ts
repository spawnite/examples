import {
    Float32BufferAttribute,
    RingGeometry,
    Color,
    Group,
    InstancedMesh,
    MeshBasicMaterial,
    Object3D,
    type BufferGeometry,
    type Material,
} from "three";
import {
    addBox,
    addLathe,
    finishGeometry,
    woodworkMaterial,
    type Builder,
} from "../../views/woodwork";
import { createCoinGeometry } from "../cues/coins";
import {
    createLimeGeometry,
    createOrangeGeometry,
    createBottleGeometry,
} from "../cues/goods";
import { createPopGeometry } from "../cues/pop";
import { MarketProduct } from "../market";
import { cashSlots } from "./anchors";

function createBag() {
    const bag: Builder = { positions: [], colours: [] };
    const straw = new Color("#ffc966");
    const weave = new Color("#cc702e");
    addLathe(bag, {
        at: [0, 0, 0],
        outline: [
            [0.26, -0.22],
            [0.34, 0.09],
            [0.35, 0.17],
            [0.29, 0.17],
            [0.25, -0.08],
            [0, -0.08],
        ],
        segments: 8,
        colourAt: (height) =>
            height < -0.07 ? weave : height < 0.12 ? straw : weave,
    });
    for (const side of [-1, 1]) {
        addBox(bag, {
            foot: [0, -0.06, side * 0.31],
            size: [0.23, 0.19, 0.035],
            turn: 0,
            colour: new Color("#008c8e"),
        });
    }
    return finishGeometry(bag).scale(1, 0.94, 0.78);
}

function createWrap() {
    const cover: Builder = { positions: [], colours: [] };
    addLathe(cover, {
        at: [0, 0, 0],
        outline: [
            [0.34, 0],
            [0.25, 0.115],
            [0, 0.13],
        ],
        segments: 8,
        colourAt: () => new Color("#ffdc89"),
    });
    const ribbon = new Color("#e02623");
    for (const turn of [0, Math.PI / 2])
        addBox(cover, {
            foot: [0, turn ? 0.094 : 0.102, 0],
            size: [0.14, 0.054, 0.52],
            turn,
            colour: ribbon,
        });
    addLathe(cover, {
        at: [0, 0.15, 0],
        segments: 8,
        outline: [
            [0.11, 0],
            [0.095, 0.065],
            [0, 0.065],
        ],
        colourAt: () => new Color("#008277"),
    });
    return finishGeometry(cover).scale(1, 1, 0.8);
}

function createVisor() {
    const hat: Builder = { positions: [], colours: [] };
    const cloth = new Color("#ffffff");
    const band = new Color("#a65234");
    addLathe(hat, {
        at: [0, 0, 0],
        outline: [
            [0.255, 0],
            [0.26, 0.056],
            [0.246, 0.155],
            [0.185, 0.216],
            [0, 0.236],
        ],
        segments: 12,
        colourAt: (height) => (height < 0.05 ? band : cloth),
    });
    addLathe(hat, {
        at: [0, 0, 0.225],
        outline: [
            [0.234, 0],
            [0.234, 0.047],
            [0, 0.055],
        ],
        segments: 10,
        colourAt: () => cloth,
    });
    addBox(hat, {
        foot: [0, 0.065, 0.246],
        size: [0.13, 0.085, 0.035],
        turn: 0,
        colour: band,
    });
    return finishGeometry(hat);
}

function createFlake() {
    const flake: Builder = { positions: [], colours: [] };
    addLathe(flake, {
        at: [0, 0, 0],
        outline: [
            [0, -0.1],
            [0.05, 0],
            [0, 0.1],
        ],
        segments: 4,
        colourAt: () => new Color("#8eecff"),
    });
    return finishGeometry(flake);
}

function createShade() {
    const shade = new RingGeometry(0, 0.56, 12, 3);
    const position = shade.getAttribute("position");
    const colours = [];
    for (let index = 0; index < position.count; index++) {
        const distance =
            Math.hypot(position.getX(index), position.getY(index)) / 0.56;
        colours.push(1, 1, 1, Math.max(0, 1 - distance * distance));
    }
    shade.setAttribute("color", new Float32BufferAttribute(colours, 4));
    return shade.rotateX(-Math.PI / 2).scale(1, 1, 0.75);
}

export function createProps() {
    const group = new Group();
    const placement = new Object3D();
    const shadeMaterial = new MeshBasicMaterial({
        color: "#493125",
        transparent: true,
        opacity: 0.5,
        vertexColors: true,
        depthWrite: false,
    });
    const make = (
        geometry: BufferGeometry,
        limit: number,
        material: Material = woodworkMaterial,
    ) => {
        const mesh = new InstancedMesh(geometry, material, limit);
        mesh.count = 0;
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
    };
    // One load per shopper, up to four goods each, plus fourteen shelf slots and two runners.
    const limes = make(createLimeGeometry(), 68);
    const bottles = make(createBottleGeometry(), 68);
    const oranges = make(createOrangeGeometry(), 68);
    const pops = make(createPopGeometry(), 68);
    const flakes = make(createFlake(), 96);
    const bags = make(createBag(), 14);
    const covers = make(createWrap(), 12);
    const visor = make(createVisor(), 3);
    const coins = make(createCoinGeometry(), cashSlots.length * 2);
    // One for each of the five stalls, two for each of the sixteen people.
    const shadows = make(createShade(), 37, shadeMaterial);
    const batches = [
        oranges,
        limes,
        bottles,
        pops,
        flakes,
        bags,
        covers,
        visor,
        coins,
        shadows,
    ];
    const goods: Record<MarketProduct, InstancedMesh> = {
        [MarketProduct.Orange]: oranges,
        [MarketProduct.Lime]: limes,
        [MarketProduct.Bottle]: bottles,
        [MarketProduct.Pop]: pops,
    };
    return {
        group,
        bags,
        covers,
        visor,
        coins,
        shadows,
        limes,
        bottles,
        pops,
        oranges,
        goods,
        flakes,
        begin() {
            for (const mesh of batches) mesh.count = 0;
        },
        place(
            mesh: InstancedMesh,
            x: number,
            y: number,
            z: number,
            scale = 1,
            yaw = 0,
            depth = 1,
            roll = 0,
            stretch = 1,
        ) {
            placement.position.set(x, y, z);
            placement.rotation.set(0, yaw, roll);
            placement.scale.set(scale, stretch * scale, depth * scale);
            placement.updateMatrix();
            mesh.setMatrixAt(mesh.count++, placement.matrix);
        },
        finish() {
            if (visor.instanceColor) visor.instanceColor.needsUpdate = true;
            for (const mesh of batches) {
                mesh.visible = mesh.count > 0;
                if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
            }
        },
        dispose() {
            for (const mesh of batches) {
                mesh.dispose();
                mesh.geometry.dispose();
            }
            shadeMaterial.dispose();
        },
    };
}
export type StandProps = ReturnType<typeof createProps>;
