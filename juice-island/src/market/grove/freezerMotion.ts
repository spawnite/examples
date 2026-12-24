import { cosine, sine } from "@spawnite/engine/core";
import { Euler, MathUtils, Matrix4, Vector3, type InstancedMesh } from "three";
import { plateau } from "../../land/layout";
import { marketSpots } from "../layout";
import { readFreezeSeconds, type Market } from "../market";
import { stockSeconds } from "../products";
import { freezerInAnchor, freezerOutAnchor } from "./anchors";
import { lidRest } from "./freezerModel";

export const freezerTraySize = 10;
const inputs = Array.from({ length: freezerTraySize }, (_, index) =>
    freezerInAnchor(index),
);
const outputs = Array.from({ length: freezerTraySize }, (_, index) =>
    freezerOutAnchor(index),
);
const hatch = [
    marketSpots.freezerBody[0] + lidRest[0],
    plateau + lidRest[1],
    marketSpots.freezerBody[1] + lidRest[2],
] as const;

// The lime waits for a player's throw to land in the bowl.
const hopFrom = stockSeconds + 0.04;
const hopTo = hopFrom + 0.42;
const shutAt = hopTo + 0.1;
const leapSeconds = 0.52;
const squashSeconds = 0.2;
const lidHeight = 0.62;

const burstCount = 12;
const clapCount = 6;
const breathCount = 3;
const landCount = 5;
export const frostCount = burstCount + clapCount + breathCount + landCount;

export type FreezerStock = Pick<
    Market,
    "freezerFruit" | "frozenPops" | "popAtSeconds" | "popSales"
>;

interface FreezerFrame {
    market: FreezerStock;
    nowSeconds: number;
    fruit: InstancedMesh;
    pops: InstancedMesh;
    frost: InstancedMesh;
    reduced: boolean;
}

interface Puff {
    at: readonly [x: number, y: number, z: number];
    from: number;
    index: number;
    count: number;
    age: number;
    lifeSeconds: number;
    reach: number;
    rise: number;
    size: number;
}

/** Up fast, held open, then down onto the rim. */
function hold(age: number, [openAt, upAt, downAt, closedAt]: number[]) {
    return (
        MathUtils.smoothstep(age, openAt, upAt) *
        (1 - MathUtils.smoothstep(age, downAt, closedAt))
    );
}

const limeLid = [0.16, 0.3, hopTo, shutAt];
const popLid = [0, 0.08, 0.38, 0.54];

export function createFreezerMotion() {
    const transform = new Matrix4();
    const size = new Vector3();
    const turn = new Euler();
    const reading = {
        share: 0,
        fill: 0,
        lift: 0,
        shake: 0,
        bounce: 0,
        working: false,
    };
    const landedAt = new Float64Array(freezerTraySize);
    let openedAt = -Infinity;
    let poppedAt = -Infinity;
    let settled = 0;
    let previousFruit = -1;
    let previousPops: number | undefined;
    let wasHopping = false;
    let fruitMoving = false;
    let popsMoving = false;
    let wasReduced = false;

    function place(mesh: InstancedMesh, index: number, spot: Vector3) {
        transform.scale(size).setPosition(spot);
        mesh.setMatrixAt(index, transform);
    }

    const spot = new Vector3();
    function drawFruit(
        { market, nowSeconds, fruit, reduced }: FreezerFrame,
        elapsed: number,
    ) {
        const working = market.popAtSeconds > 0;
        const hopping = working && elapsed < hopTo + 0.1;
        if (
            previousFruit === market.freezerFruit &&
            !hopping &&
            !wasHopping &&
            !fruitMoving &&
            wasReduced === reduced
        )
            return;
        previousFruit = market.freezerFruit;
        wasHopping = hopping;
        fruitMoving = false;
        let shown = 0;
        for (let index = 0; index < market.freezerFruit; index++) {
            if (!reduced && nowSeconds < landedAt[index]) {
                fruitMoving = true;
                continue;
            }
            const [x, y, z] = inputs[index];
            const travel =
                working && index === 0
                    ? MathUtils.clamp(
                          (elapsed - hopFrom) / (hopTo - hopFrom),
                          0,
                          1,
                      )
                    : 0;
            if (travel === 1) continue;
            const move = reduced ? 0 : travel;
            transform.makeRotationX(-move * Math.PI * 1.5);
            size.setScalar(
                0.9 * (1 - 0.55 * MathUtils.smoothstep(move, 0.7, 1)),
            );
            spot.set(
                MathUtils.lerp(x, hatch[0], move),
                MathUtils.lerp(y, hatch[1], move) +
                    4 * 0.78 * move * (1 - move),
                MathUtils.lerp(z, hatch[2], move),
            );
            place(fruit, shown++, spot);
        }
        fruit.count = shown;
        fruit.instanceMatrix.needsUpdate = true;
    }

    function drawPops({ market, nowSeconds, pops, reduced }: FreezerFrame) {
        if (previousPops !== undefined && market.frozenPops > previousPops) {
            poppedAt = nowSeconds;
            settled = previousPops;
            // The room's event and its count can land a frame apart.
            if (nowSeconds - openedAt > 0.3) openedAt = nowSeconds;
        } else if (
            previousPops === market.frozenPops &&
            !popsMoving &&
            wasReduced === reduced
        )
            return;
        previousPops = market.frozenPops;
        popsMoving = false;
        pops.count = market.frozenPops;
        for (let index = 0; index < market.frozenPops; index++) {
            const [x, y, z] = outputs[index];
            const age =
                reduced || index < settled
                    ? Infinity
                    : nowSeconds - poppedAt - (index - settled) * 0.06;
            const share = MathUtils.clamp(age / leapSeconds, 0, 1);
            const landed = MathUtils.clamp(
                (age - leapSeconds) / squashSeconds,
                0,
                1,
            );
            if (landed < 1) popsMoving = true;
            const squash =
                landed < 1 ? -0.3 * sine(landed * Math.PI) * (1 - landed) : 0;
            const swell = 0.5 * sine(share * Math.PI);
            const grown =
                1.14 * (0.55 + 0.45 * MathUtils.smoothstep(share, 0, 0.3));
            transform.makeRotationZ((share - 1) * Math.PI * 2);
            size.set(
                grown + swell - squash * 0.7,
                grown + swell + squash,
                grown + swell,
            );
            spot.set(
                MathUtils.lerp(hatch[0], x, share),
                MathUtils.lerp(hatch[1], y, share) +
                    4 * 1.05 * share * (1 - share) +
                    squash * 0.33,
                MathUtils.lerp(hatch[2], z, share),
            );
            place(pops, index, spot);
        }
        pops.instanceMatrix.needsUpdate = true;
    }

    function landing(count: number) {
        const [x, y, z] = outputs[count - 1];
        return [x, y - 0.3, z] as const;
    }

    let shownFrost = 0;
    function addPuffs(frost: InstancedMesh, puff: Puff) {
        const { age, lifeSeconds, count, index: first } = puff;
        if (age < 0 || age >= lifeSeconds) return;
        const share = age / lifeSeconds;
        const out = 1 - (1 - share) * (1 - share);
        for (let index = 0; index < count; index++) {
            const angle = (first + index) * 2.4;
            const vary = 0.7 + 0.3 * sine((first + index) * 5.1);
            const radius = puff.from + puff.reach * out * vary;
            spot.set(
                puff.at[0] + cosine(angle) * radius,
                puff.at[1] + puff.rise * out * vary - 0.35 * share * share,
                puff.at[2] + sine(angle) * radius * 0.8,
            );
            turn.set(angle, share * 3 * vary, angle * 2);
            transform.makeRotationFromEuler(turn);
            size.setScalar(
                puff.size *
                    vary *
                    MathUtils.smoothstep(share, -0.25, 0.2) *
                    (1 - share * share),
            );
            place(frost, shownFrost++, spot);
        }
    }

    function drawFrost(
        { nowSeconds, frost, reduced }: FreezerFrame,
        elapsed: number,
    ) {
        shownFrost = 0;
        if (!reduced) {
            addPuffs(frost, {
                index: 0,
                count: burstCount,
                age: nowSeconds - openedAt,
                lifeSeconds: 0.62,
                at: hatch,
                from: 0.35,
                reach: 1,
                rise: 0.95,
                size: 0.2,
            });
            if (previousPops)
                addPuffs(frost, {
                    index: burstCount + clapCount + breathCount,
                    count: landCount,
                    age: nowSeconds - poppedAt - leapSeconds,
                    lifeSeconds: 0.38,
                    at: landing(previousPops),
                    from: 0.1,
                    reach: 0.3,
                    rise: 0.3,
                    size: 0.09,
                });
            addPuffs(frost, {
                index: burstCount,
                count: clapCount,
                age: elapsed - shutAt + 0.04,
                lifeSeconds: 0.42,
                at: hatch,
                from: 0.5,
                reach: 0.36,
                rise: 0.16,
                size: 0.13,
            });
            if (elapsed > 1.3)
                for (let index = 0; index < breathCount; index++)
                    addPuffs(frost, {
                        index: burstCount + clapCount + index,
                        count: 1,
                        age: (elapsed + index * 0.5) % 1.5,
                        lifeSeconds: 0.9,
                        at: hatch,
                        from: 0.45,
                        reach: 0.2,
                        rise: 0.5,
                        size: 0.09,
                    });
        }
        if (!shownFrost && !frost.count) return;
        frost.count = shownFrost;
        frost.instanceMatrix.needsUpdate = true;
    }

    return {
        feed(index: number, nowSeconds: number) {
            landedAt[index] = nowSeconds + stockSeconds;
            fruitMoving = true;
        },
        /** The room has finished a pop, whether or not one stays in the tray. */
        freeze(nowSeconds: number) {
            openedAt = nowSeconds;
        },
        draw(frame: FreezerFrame) {
            const { market, nowSeconds, reduced } = frame;
            const working = market.popAtSeconds > 0;
            const freezeSeconds = readFreezeSeconds(market);
            const elapsed = working
                ? MathUtils.clamp(
                      freezeSeconds + nowSeconds - market.popAtSeconds,
                      0,
                      freezeSeconds,
                  )
                : 0;
            drawFruit(frame, elapsed);
            drawPops(frame);
            drawFrost(frame, elapsed);
            wasReduced = reduced;

            const share = elapsed / freezeSeconds;
            reading.working = working;
            reading.share = share;
            reading.fill = MathUtils.clamp(
                (elapsed - shutAt) / (freezeSeconds - shutAt),
                0,
                1,
            );
            if (reduced) {
                reading.lift = reading.shake = reading.bounce = 0;
                return reading;
            }
            const age = nowSeconds - openedAt;
            const strain =
                MathUtils.smoothstep(elapsed, shutAt, 1.3) *
                (0.16 + 0.84 * MathUtils.smoothstep(share, 0.84, 1));
            reading.shake = strain * sine(nowSeconds * 41);
            reading.lift =
                lidHeight *
                    Math.max(
                        working ? hold(elapsed, limeLid) : 0,
                        hold(age, popLid),
                    ) +
                0.035 * Math.abs(reading.shake);
            const clap = Math.min(age, working ? elapsed - shutAt : Infinity);
            const recoil = clap < 0 ? age : clap;
            reading.bounce =
                recoil < 0.6
                    ? -0.05 * Math.exp(-recoil * 7) * sine(recoil * 26)
                    : 0;
            return reading;
        },
    };
}
