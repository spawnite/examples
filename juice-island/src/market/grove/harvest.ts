import { sine } from "@spawnite/engine/core";
import {
    Color,
    MathUtils,
    Matrix4,
    type Group,
    type InstancedMesh,
} from "three";
import { MarketSite } from "../market";
import { fruitSpots } from "./anchors";
import { giftSeconds, readGrowth, spring } from "./growth";

interface Ripening {
    /** How many fruit the tree holds before it stops growing. */
    limit: number;
    /** How many turn ripe together. */
    growing: number;
}

interface HarvestFrame {
    group: Group;
    mesh: InstancedMesh;
    count: number;
    deltaSeconds: number;
    reduced: boolean;
    /** Shows the fruit still to come as green buds that ripen. */
    ripening?: Ripening;
}

interface Buds extends Ripening {
    shown: number;
}

const settleSeconds = 0.34;
const swellSeconds = 0.3;
const shakeSeconds = 0.55;
const growSeconds = 7.5;
const budSeconds = 0.35;

/** The size of a fruit in the crown. */
export const crownScale = 1.32;

// These multiply an orange's own colours. Ripe fruit keeps them as they are.
const ripe = new Color(1, 1, 1);
const budding = new Color(0.1, 1, 3);
const turning = new Color(0.8, 1.7, 1.5);
const peel = new Color();

export function createHarvest(site: MarketSite) {
    const spots = fruitSpots(site === MarketSite.SecondTree);
    const transform = new Matrix4();
    let plantedSeconds = Infinity;
    let pickedSeconds = Infinity;
    let grownSeconds = Infinity;
    let leaving = 0;
    let ripened = 0;
    let shaking = false;
    let turningSeconds = 0;
    let emptied = 0;
    let emptiedSeconds = Infinity;
    let previous: number | undefined;

    // The page never learns the crop's clock, so a late pair waits short of
    // ripe until the island counts it.
    function drawBuds(mesh: InstancedMesh, { shown, limit, growing }: Buds) {
        const turned = Math.min(1, turningSeconds / growSeconds);
        for (let index = shown; index < limit; index++) {
            const share = index < shown + growing ? turned : 0;
            const opened =
                index < emptied
                    ? spring(Math.min(1, emptiedSeconds / budSeconds))
                    : 1;
            const scale = crownScale * (0.42 + 0.42 * share) * opened;
            const [x, y, z] = spots[index];
            transform.makeScale(scale, scale, scale).setPosition(x, y, z);
            mesh.setMatrixAt(index, transform);
            // Leaf green until well on its way, then toward gold.
            mesh.setColorAt(
                index,
                peel.lerpColors(budding, turning, share * share),
            );
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    return {
        plant() {
            plantedSeconds = 0;
        },
        pick(count: number) {
            if (plantedSeconds === 0) leaving += count;
            pickedSeconds = 0;
            shaking = false;
        },
        /** The picker shakes the tree to loosen a fruit. */
        shake() {
            pickedSeconds = 0;
            shaking = true;
        },
        draw(frame: HarvestFrame) {
            const { group, mesh, count, deltaSeconds, reduced, ripening } =
                frame;
            plantedSeconds += deltaSeconds;
            if (reduced || plantedSeconds >= giftSeconds) leaving = 0;
            if (!leaving) pickedSeconds += deltaSeconds;
            const shown = Math.min(count + leaving, spots.length);
            const limit = Math.min(ripening?.limit ?? 0, spots.length);
            emptiedSeconds += deltaSeconds;
            turningSeconds += deltaSeconds;
            if (previous !== undefined && shown > previous) {
                ripened = previous;
                grownSeconds = turningSeconds = 0;
            }
            if (previous !== undefined && shown < previous) {
                emptied = previous;
                emptiedSeconds = 0;
            }
            // A full tree starts its next pair at the first pick.
            if (shown >= limit) turningSeconds = 0;
            if (reduced)
                plantedSeconds =
                    pickedSeconds =
                    grownSeconds =
                    emptiedSeconds =
                        Infinity;
            const stretch = readGrowth(plantedSeconds);
            const sway = Math.min(
                1,
                pickedSeconds / (shaking ? shakeSeconds : settleSeconds),
            );
            const pull =
                sway === 1
                    ? 0
                    : sine(sway * (shaking ? 6 : 3) * Math.PI) *
                      (1 - sway) *
                      (shaking ? 1.5 : 1);
            group.rotation.z = pull * 0.085;
            group.scale.set(
                stretch + pull * 0.045,
                stretch - pull * 0.06,
                stretch,
            );
            if (
                shown === previous &&
                shown === mesh.count &&
                shown >= limit &&
                grownSeconds >= swellSeconds
            )
                return;
            previous = shown;
            grownSeconds += deltaSeconds;
            mesh.count = Math.max(shown, limit);
            for (let index = 0; index < shown; index++) {
                const share =
                    index < ripened
                        ? 1
                        : MathUtils.clamp(grownSeconds / swellSeconds, 0, 1);
                const scale = crownScale * spring(share);
                const [x, y, z] = spots[index];
                transform
                    .makeScale(scale, scale, scale)
                    .setPosition(x, y + 0.12 * (1 - share), z);
                mesh.setMatrixAt(index, transform);
                if (ripening) mesh.setColorAt(index, ripe);
            }
            if (ripening) drawBuds(mesh, { ...ripening, shown, limit });
            mesh.instanceMatrix.needsUpdate = true;
        },
    };
}
