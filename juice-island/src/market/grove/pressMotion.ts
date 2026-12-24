import { sine } from "@spawnite/engine/core";
import {
    MathUtils,
    Matrix4,
    Vector3,
    type InstancedMesh,
    type RingGeometry,
    type Mesh,
} from "three";

import { plateau } from "../../land/layout";
import { marketSpots } from "../layout";
import { pressDuration } from "../hut";
import { type Market } from "../market";
import { stockSeconds } from "../products";
import { hopperAnchor, spoutAnchor } from "./anchors";

// A lime rolls in once the throw has landed.
const rollFrom = stockSeconds + 0.04;

export const traySize = 10;
const inputs = Array.from({ length: traySize }, (_, index) =>
    hopperAnchor(index),
);
const outputs = Array.from({ length: traySize }, (_, index) =>
    spoutAnchor(index),
);

interface PressFrame {
    market: Pick<Market, "hopper" | "spout" | "bottleAtSeconds" | "pressLevel">;
    nowSeconds: number;
    fruit: InstancedMesh;
    bottles: InstancedMesh;
    reduced: boolean;
}

export function createPressMotion() {
    const transform = new Matrix4();
    const size = new Vector3();
    const dial = { share: 0, fill: 0, cap: 0 };
    let cappedAt = -Infinity;
    const landedAt = new Float64Array(traySize);
    let lastCount: number | undefined;
    let poppedAt = -Infinity;
    let settled = 0;
    let previousHopper = -1;
    let previousRoll = -1;
    let moving = false;
    let wasReduced = false;
    return {
        bottle(nowSeconds: number) {
            cappedAt = nowSeconds;
        },
        feed(index: number, nowSeconds: number) {
            landedAt[index] = nowSeconds + stockSeconds;
            moving = true;
        },
        draw({ market, nowSeconds, fruit, bottles, reduced }: PressFrame) {
            const pressSeconds = pressDuration[market.pressLevel - 1];
            const elapsed =
                market.bottleAtSeconds > 0
                    ? MathUtils.clamp(
                          pressSeconds + nowSeconds - market.bottleAtSeconds,
                          0,
                          pressSeconds,
                      )
                    : 0;
            const roll = MathUtils.smoothstep(elapsed, rollFrom, 0.85);
            dial.share = elapsed / pressSeconds;
            dial.fill = MathUtils.smoothstep(elapsed, 0.82, pressSeconds);
            const age = nowSeconds - cappedAt;
            dial.cap =
                reduced || age >= 0.24 ? 0 : MathUtils.smoothstep(age, 0, 0.11);
            if (dial.cap > 0) dial.fill = 1;
            if (
                previousHopper === market.hopper &&
                lastCount === market.spout &&
                previousRoll === roll &&
                wasReduced === reduced &&
                !moving
            )
                return dial;
            previousHopper = market.hopper;
            previousRoll = roll;
            wasReduced = reduced;
            moving = false;
            let shown = 0;
            for (let index = 0; index < market.hopper; index++) {
                if (!reduced && nowSeconds < landedAt[index]) {
                    moving = true;
                    continue;
                }
                const [x, y, z] = inputs[index];
                const travel = index === 0 ? roll : 0;
                if (travel === 1) continue;
                const scale = 0.9 * (1 - MathUtils.smoothstep(travel, 0.7, 1));
                transform
                    .makeRotationZ(reduced ? 0 : -travel * Math.PI * 2)
                    .scale(size.setScalar(scale));
                const move = reduced ? 0 : travel;
                transform.setPosition(
                    MathUtils.lerp(x, marketSpots.pressBody[0] - 0.34, move),
                    y + 0.59 * sine(move * Math.PI) - move * 0.13,
                    z,
                );
                fruit.setMatrixAt(shown++, transform);
            }
            fruit.count = shown;
            fruit.instanceMatrix.needsUpdate = true;
            if (lastCount !== undefined && market.spout > lastCount) {
                poppedAt = nowSeconds;
                settled = lastCount;
            }
            lastCount = market.spout;
            bottles.count = market.spout;
            for (let index = 0; index < market.spout; index++) {
                const [x, y, z] = outputs[index];
                const share =
                    reduced || index < settled
                        ? 1
                        : MathUtils.smoothstep(
                              nowSeconds - poppedAt - (index - settled) * 0.04,
                              0,
                              0.3,
                          );
                if (share < 1) moving = true;
                const lift = sine(share * Math.PI);
                transform
                    .makeRotationZ(-0.24 * lift)
                    .scale(size.setScalar(1.14 + 0.45 * (1 - share)))
                    .setPosition(
                        MathUtils.lerp(
                            marketSpots.pressBody[0] + 1.06,
                            x,
                            share,
                        ),
                        MathUtils.lerp(plateau + 1.08, y, share) + 0.35 * lift,
                        MathUtils.lerp(
                            marketSpots.pressBody[1] + 0.34,
                            z,
                            share,
                        ),
                    );
                bottles.setMatrixAt(index, transform);
            }
            bottles.instanceMatrix.needsUpdate = true;
            return dial;
        },
    };
}

interface DialReading {
    share: number;
    fill: number;
    cap: number;
}
interface DialOptions {
    dial: RingGeometry;
    liquid: Mesh;
    cap: Mesh;
    reading: DialReading;
}

export function setDial({ dial, liquid, cap, reading }: DialOptions) {
    const segments = dial.parameters.thetaSegments;
    dial.setDrawRange(0, Math.round(reading.share * segments) * 6);
    liquid.visible = reading.fill > 0;
    liquid.scale.set(0.49, 0.58 * reading.fill, 0.02);
    liquid.position.y = liquid.scale.y / 2 - 0.38;
    cap.visible = reading.cap > 0;
    cap.position.y = 0.42 + 0.32 * (1 - reading.cap);
}
