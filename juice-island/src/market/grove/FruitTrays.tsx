import { useFrame } from "@react-three/fiber";
import { isMotionReduced, useEvent, useSettings } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { InstancedMesh, Object3D, type BufferGeometry } from "three";
import { woodworkMaterial } from "../../views/woodwork";
import { trees } from "../goods";
import {
    isBuilt,
    MarketAction,
    MarketMovedEvent,
    MarketProduct,
    pickerNumber,
    MarketSite,
    type Market,
} from "../market";
import { jumps, lastCoinSeconds } from "./growth";
import { ripeLime, ripeOrange } from "./ripeFruit";
import { createLooseLeaf, createTray } from "./trayModel";
import { createTrayMotion } from "./trayMotion";

const tray = createTray();
const looseLeaf = createLooseLeaf();
/** A tray holds ten with a full crew, and one more can be on its way. */
const trayPlaces = 11;

function createBatch(name: string, geometry: BufferGeometry, count: number) {
    const mesh = new InstancedMesh(geometry, woodworkMaterial, count);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.count = 0;
    return mesh;
}

function createBatches() {
    const batches = {
        trays: createBatch("fruit trays", tray, trees.length),
        limes: createBatch("tray limes", ripeLime, trayPlaces * 2),
        oranges: createBatch("tray oranges", ripeOrange, trayPlaces * 3),
        leaves: createBatch("loose leaves", looseLeaf, 36),
    };
    return { ...batches, meshes: Object.values(batches), pose: new Object3D() };
}

interface FruitTraysProps {
    market: Market;
}

/** The picker's trays, one at each trunk the crew owns. Every tray and all
 * their fruit share four draws. */
export function FruitTrays({ market }: FruitTraysProps) {
    const reduced = useSettings(isMotionReduced);
    const batches = useMemo(() => createBatches(), []);
    const plots = useMemo(
        () =>
            trees.map((tree) => ({
                tree,
                motion: createTrayMotion(tree.site),
            })),
        [],
    );
    useEffect(
        () => () => {
            for (const mesh of batches.meshes) mesh.dispose();
        },
        [batches],
    );
    useEvent(MarketMovedEvent, ({ record }) => {
        const { action, site, stockIndex, loadIndex } = record;
        if (action === MarketAction.Build) {
            let delaySeconds = 0.12;
            for (const { tree, motion } of plots) {
                if (site === MarketSite.Picker) {
                    motion.raise(delaySeconds);
                    delaySeconds += 0.09;
                } else if (site === tree.site)
                    motion.raise(lastCoinSeconds + jumps[2].atSeconds);
            }
        }
        if (action !== MarketAction.Pick) return;
        const plot = plots.find(({ tree }) => tree.site === site);
        if (record.tray) plot?.motion.take(stockIndex);
        else if (record.helper === pickerNumber)
            plot?.motion.drop({ from: stockIndex, to: loadIndex });
    });
    useFrame((_, deltaSeconds) => {
        const { trays, limes, oranges, leaves, meshes, pose } = batches;
        for (const mesh of meshes) mesh.count = 0;
        if (isBuilt(market, MarketSite.Picker))
            for (const { tree, motion } of plots) {
                if (!isBuilt(market, tree.site)) continue;
                motion.draw({
                    trays,
                    fruit:
                        tree.product === MarketProduct.Orange ? oranges : limes,
                    leaves,
                    pose,
                    stock: market[tree.tray],
                    deltaSeconds,
                    reduced,
                });
            }
        for (const mesh of meshes) {
            mesh.visible = mesh.count > 0;
            if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
        }
    });
    return batches.meshes.map((mesh) => (
        <primitive key={mesh.name} object={mesh} />
    ));
}
