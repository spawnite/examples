import { cosine, sine } from "@spawnite/engine/core";
import { MathUtils, Vector3, type InstancedMesh, type Object3D } from "three";
import { hashPoint } from "../../views/scatter";
import { plateau } from "../../land/layout";
import type { MarketSite } from "../market";
import { stamp } from "../cues/coins";
import { fruitAnchor, trayAnchor } from "./anchors";
import { spring } from "./growth";
import { crownScale } from "./harvest";
import { findTrayMiddle } from "./trayModel";

interface FruitDrop {
    /** The fruit's place in the crown. */
    from: number;
    /** Its place in the tray. */
    to: number;
}

interface Falling extends FruitDrop {
    seconds: number;
    isStocked: boolean;
}

interface TrayFrame {
    trays: InstancedMesh;
    fruit: InstancedMesh;
    leaves: InstancedMesh;
    pose: Object3D;
    stock: number;
    deltaSeconds: number;
    reduced: boolean;
}

// A tray's places are closer together than the crown's.
export const trayScale = 0.94;

const riseSeconds = 0.42;
// The branches shake before they let go.
const holdSeconds = 0.09;
const fallSeconds = 0.4;
const settleSeconds = 0.3;
const landsSeconds = holdSeconds + fallSeconds;
const leafSeconds = 0.95;
const leavesEach = 3;
// A ripe fruit's outline is a disc behind it, so it only turns about the
// line to the market camera, 40 degrees up.
const pitch = (40 * Math.PI) / 180;
const towardCamera = new Vector3(0, sine(pitch), cosine(pitch));
const clearOfLeaves = 1.5;

export function createTrayMotion(site: MarketSite) {
    const falling: Falling[] = [];
    const middle = findTrayMiddle(site);
    let raisedSeconds = Infinity;
    let landedSeconds = Infinity;

    function drawLeaves({ leaves, pose }: TrayFrame, drop: Falling) {
        const share = (drop.seconds - holdSeconds / 2) / leafSeconds;
        if (share <= 0 || share >= 1) return;
        const [x, y, z] = fruitAnchor(site, drop.from);
        for (let leaf = 0; leaf < leavesEach; leaf++) {
            const side = hashPoint(drop.from, leaf, 2) * 2 - 1;
            const phase = hashPoint(drop.from, leaf, 3) * Math.PI * 2;
            const flutter = sine(phase + share * 9);
            pose.position.set(
                x + side * (0.2 + 0.4 * share) + flutter * 0.1,
                y + 0.16 - share * share * (1.5 + 0.4 * side),
                z + 0.3 + share * 0.3,
            );
            pose.rotation.set(
                -0.6 + flutter * 0.7,
                phase + share * 3,
                flutter * 0.9,
            );
            pose.scale.setScalar(Math.min(1, (1 - share) * 4));
            stamp(leaves, pose);
        }
    }

    function drawFalling({ fruit, pose }: TrayFrame, drop: Falling) {
        const [fromX, fromY, fromZ] = fruitAnchor(site, drop.from);
        const [toX, toY, toZ] = trayAnchor(site, drop.to);
        const share = MathUtils.clamp(
            (drop.seconds - holdSeconds) / fallSeconds,
            0,
            1,
        );
        const shaken = Math.min(1, drop.seconds / holdSeconds);
        const across = share * (1.6 - 0.6 * share);
        // It hops off the branch, then gathers speed like any fallen fruit.
        const fall = share * (1.35 * share - 0.35);
        pose.position.set(
            MathUtils.lerp(fromX, toX, across) +
                (share ? 0 : sine(shaken * Math.PI * 2) * 0.05),
            MathUtils.lerp(fromY, toY, fall),
            MathUtils.lerp(fromZ, toZ, across),
        );
        // The camera is orthographic, so coming nearer keeps the fruit's
        // path on the screen and brings it out in front of the leaves.
        pose.position.addScaledVector(
            towardCamera,
            clearOfLeaves * 2 * Math.sqrt(share * (1 - share)),
        );
        const side = toX > fromX ? -1 : 1;
        pose.quaternion.setFromAxisAngle(
            towardCamera,
            side * Math.PI * 2 * across,
        );
        pose.scale.setScalar(MathUtils.lerp(crownScale, trayScale, across));
        stamp(fruit, pose);
    }

    return {
        /** A newly bought tray springs out of the ground. */
        raise(delaySeconds = 0) {
            raisedSeconds = -delaySeconds;
        },
        /** The picker shakes one fruit from the crown into the tray. */
        drop({ from, to }: FruitDrop) {
            this.take(to);
            falling.push({ from, to, seconds: 0, isStocked: false });
        },
        /** Someone takes the fruit in this place, landed or not. */
        take(place: number) {
            const index = falling.findIndex(({ to }) => to === place);
            if (index >= 0) falling.splice(index, 1);
        },
        draw(frame: TrayFrame) {
            const { trays, fruit, pose, stock, deltaSeconds, reduced } = frame;
            if (reduced) {
                falling.length = 0;
                raisedSeconds = landedSeconds = Infinity;
            }
            raisedSeconds += deltaSeconds;
            landedSeconds += deltaSeconds;
            let kept = 0;
            for (const drop of falling) {
                const before = drop.seconds;
                drop.seconds += deltaSeconds;
                const isStocked = drop.to < stock;
                // The place emptied with no move to say who took the fruit.
                if (drop.isStocked && !isStocked) continue;
                drop.isStocked = isStocked;
                if (before < landsSeconds && drop.seconds >= landsSeconds)
                    landedSeconds = drop.seconds - landsSeconds;
                if (
                    drop.seconds <
                    Math.max(
                        landsSeconds + settleSeconds,
                        leafSeconds + holdSeconds,
                    )
                )
                    falling[kept++] = drop;
            }
            falling.length = kept;

            // Each landing dips the tray and everything already in it.
            const settling = Math.min(1, landedSeconds / settleSeconds);
            const dip =
                -0.045 * sine(settling * Math.PI * 1.5) * (1 - settling);
            const rise = spring(
                MathUtils.clamp(raisedSeconds / riseSeconds, 0, 1),
            );
            pose.position.set(middle[0], plateau + dip, middle[1]);
            pose.rotation.set(0, 0, 0);
            pose.scale.set(1, rise, 1);
            if (rise > 0) stamp(trays, pose);

            for (let place = 0; place < stock; place++) {
                const drop = falling.find(({ to }) => to === place);
                const landed = drop ? drop.seconds - landsSeconds : Infinity;
                if (landed < 0) continue;
                const share = Math.min(1, landed / settleSeconds);
                const squash =
                    0.26 * cosine(share * Math.PI * 1.5) * (1 - share);
                const [x, y, z] = trayAnchor(site, place);
                pose.position.set(x, y + dip - squash * 0.2, z);
                pose.rotation.set(0, 0, 0);
                pose.scale.set(
                    trayScale * (1 + squash * 0.5),
                    trayScale * (1 - squash),
                    trayScale * (1 + squash * 0.5),
                );
                stamp(fruit, pose);
            }
            for (const drop of falling) {
                if (drop.seconds < landsSeconds) drawFalling(frame, drop);
                drawLeaves(frame, drop);
            }
        },
    };
}
