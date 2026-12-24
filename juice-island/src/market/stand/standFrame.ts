import { readDisplayCapacity } from "../hut";
import { sine, cosine } from "@spawnite/engine/core";
import { Color, MathUtils, type Camera } from "three";
import { plateau } from "../../land/layout";
import { marketSites, marketSpots } from "../layout";
import {
    MarketProduct,
    MarketRole,
    isBuilt,
    MarketSite,
    MarketStage,
    type Market,
    type MarketPerson,
} from "../market";
import type { Point } from "../../views/woodwork";
import {
    cashSlots,
    coinScale,
    coinStretch,
    displaySlot,
    ledge,
} from "./anchors";
import type { MarketScreen } from "../screen";
import type { createOrders } from "./orders";
import { crown, folk, hand } from "./folk";
import type { Passenger } from "./passenger";
import type { createStallGrowth } from "../grove/growth";
import { productDisplays, products, stockSeconds } from "../products";
import type { StandProps } from "./props";
import { isAtCounter, readOrder, readPackingShare } from "./service";
import { frostSeconds, type createTransfers } from "./transfers";

interface Pickup {
    index: number;
    startSeconds: number;
    slot: number;
}

export function createVisit(rig: Passenger, person: MarketPerson) {
    const pickups: Pickup[] = [];
    return {
        rig,
        person,
        pickups,
        lastCount: person.count,
        lastStage: person.stage,
        leaveSeconds: -Infinity,
    };
}
export type Visit = ReturnType<typeof createVisit>;
type Stock = Pick<
    Market,
    | "capacity"
    | "displayLevel"
    | "built"
    | "shelfFruit"
    | "shelfBottles"
    | "shelfPops"
    | "shelfOranges"
    | "packingAtSeconds"
    | "packingRemainingSeconds"
    | "cashierLevel"
    | "sales"
    | "tillCoins"
>;
interface OrderFrame extends MarketScreen {
    orders: ReturnType<typeof createOrders>;
    camera: Camera;
}

interface StandFrame {
    market: Stock;
    props: StandProps;
    transfers: ReturnType<typeof createTransfers>;
    visits: Visit[];
    deltaSeconds: number;
    nowSeconds: number;
    unixSeconds: number;
    reduced: boolean;
    /** Leave it out for stalls that are all grown. */
    readGrowth?: ReturnType<typeof createStallGrowth>;
    marks?: OrderFrame;
}

function readStall(
    { market, readGrowth, reduced, nowSeconds }: StandFrame,
    site: MarketSite,
) {
    const stands = isBuilt(market, site);
    const growth = readGrowth?.(site, stands, nowSeconds) ?? 1;
    return !stands ? 0 : reduced ? 1 : growth;
}

/** Turn a pop's broad face to the market camera, which always looks north,
 *  with a little sway left over as its carrier turns. */
function facePop(yaw: number) {
    return 0.3 * sine(2 * yaw);
}

// Delivered goods squash where they land and spring back. A pop dips into
// the snow the same way.
function readPress(
    { transfers, nowSeconds, reduced }: StandFrame,
    product: MarketProduct,
    index: number,
) {
    if (reduced) return 0;
    const t = transfers.settling({ product, index, nowSeconds });
    return sine(t * Math.PI) * (1 - t * 0.45);
}

function drawStock(frame: StandFrame, product: MarketProduct) {
    const { market, props, transfers, nowSeconds, reduced } = frame;
    const count = market[productDisplays[product].stock];
    const capacity = Math.max(count, readDisplayCapacity(market));
    // Fill the shelf: neighbours touch, as a grocer piles them.
    const size = capacity > 7 ? 1 : 1.16;
    const lift = (size - 1) * 0.23;
    for (let index = 0; index < count; index++) {
        if (!reduced && transfers.isLanding(product, index, nowSeconds))
            continue;
        const [x, y, z] = displaySlot({ product, index, capacity });
        const press = readPress(frame, product, index);
        if (product !== MarketProduct.Pop) {
            props.place(
                props.goods[product],
                x,
                y + lift - press * 0.045,
                z,
                size * (1 + press * 0.1),
                index * 2.4,
                1,
                0,
                1 - press * 0.24,
            );
            continue;
        }
        // Neighbours lean apart a touch, as if pushed in by hand.
        const lean = 0.075 * (index % 2 ? -1 : 1);
        props.place(
            props.pops,
            x,
            y - press * 0.075,
            z,
            size * (1 + press * 0.09),
            -lean * 2,
            1,
            lean,
            1 - press * 0.2,
        );
    }
}

const flakesPerPuff = 7;
const glints = 3;
// Flakes hop off the snow where a pop lands or leaves. Between visits a
// glint wanders along the bed, so the case still reads as cold when empty.
function drawFrost(frame: StandFrame) {
    const { market, props, transfers, nowSeconds, reduced } = frame;
    // The snow lies at full height, so it waits for the grown case.
    if (reduced || readStall(frame, MarketSite.PopCase) !== 1) return;
    const { flakes } = props;
    const capacity = Math.max(market.shelfPops, readDisplayCapacity(market));
    const limit = flakes.instanceMatrix.count;
    for (const { index, startSeconds, lands } of transfers.puffs(nowSeconds)) {
        const t = (nowSeconds - startSeconds) / frostSeconds;
        if (t < 0 || t >= 1 || flakes.count + flakesPerPuff > limit) continue;
        const [x, y, z] = displaySlot({
            product: MarketProduct.Pop,
            index,
            capacity,
        });
        const spread = 1 - (1 - t) ** 3;
        for (let flake = 0; flake < flakesPerPuff; flake++) {
            const angle = ((flake + 0.5) / flakesPerPuff) * Math.PI * 2;
            const radius = 0.1 + spread * (lands ? 0.31 : 0.2);
            props.place(
                flakes,
                x + cosine(angle) * radius,
                y - 0.17 + (lands ? 1.1 : 1.7) * t * (1 - t) - 0.05 * t,
                z + 0.05 + sine(angle) * radius * 0.7,
                (1 - t) * (flake % 2 ? 0.75 : 1.15),
                0,
                1,
                angle + t * 3,
            );
        }
    }
    const [x, y, z] = displaySlot({
        product: MarketProduct.Pop,
        index: 0,
        capacity,
    });
    const across = marketSites[MarketSite.PopCase][0] - x;
    for (let glint = 0; glint < glints; glint++) {
        const phase = nowSeconds * 0.5 + glint / glints;
        const turn = Math.floor(phase);
        const t = (phase - turn) / 0.36;
        if (t >= 1 || flakes.count >= limit) continue;
        // Step by an irrational share to keep the glints from repeating.
        const share = ((turn * glints + glint) * 0.618) % 1;
        props.place(
            flakes,
            x + across + (share - 0.5) * 1.9,
            y - 0.13,
            z + 0.36,
            sine(t * Math.PI) * 0.95,
            0,
            1,
            t * 1.4,
        );
    }
}

function drawCash({
    market,
    props,
    transfers,
    nowSeconds,
    reduced,
}: StandFrame) {
    const waiting = reduced
        ? market.tillCoins
        : transfers.pile(market.tillCoins, nowSeconds);
    const count = Math.min(cashSlots.length, waiting);
    for (let index = 0; index < count; index++) {
        const [x, y, z] = cashSlots[index];
        props.place(
            props.coins,
            x,
            y,
            z,
            coinScale,
            index * 0.7,
            1,
            0,
            coinStretch,
        );
    }
    if (reduced) return;
    const payment = Math.min(cashSlots.length, transfers.saleCoins(nowSeconds));
    if (!payment) return;
    const progress = transfers.saleProgress(nowSeconds);
    // Fan the payment from the buyer's hand. The last coin comes to rest
    // before the sweep starts, even when a player is already at the till.
    for (let index = 0; index < payment; index++) {
        const lag = (0.24 * index) / Math.max(1, payment - 1);
        const t = Math.min(1, Math.max(0, (progress - lag) / 0.46));
        const slot = count + index;
        if (t === 1 && slot >= cashSlots.length) continue;
        const [x, y, z] =
            cashSlots[
                slot < cashSlots.length
                    ? slot
                    : cashSlots.length - 6 + (slot % 6)
            ];
        const arc = 4 * t * (1 - t);
        const turn = (index % 3) - 1;
        props.place(
            props.coins,
            MathUtils.lerp(marketSpots.till[0] - 0.27, x, t),
            MathUtils.lerp(ledge[1] + 0.32, y, t) + arc * (0.61 + 0.14 * turn),
            MathUtils.lerp(ledge[2] - 0.55, z, t),
            coinScale * (1 + arc * 0.5),
            (1 - t) * Math.PI + slot * 0.7,
            1,
            0,
            coinStretch,
        );
    }
}

const cashierCap = new Color("#ff3025");
const runnerCap = new Color("#ffba11");

// The picker keeps hold of the branches between two fruit, and each pull
// shakes them once.
const gripSeconds = 0.42;
function readGrip({ transfers, nowSeconds, reduced }: StandFrame) {
    const since = nowSeconds - transfers.pickerSeconds();
    if (reduced || since >= gripSeconds + 0.2) return { grip: 0, sway: 0 };
    const pull = Math.min(1, since / 0.2);
    return {
        grip: 1 - MathUtils.smoothstep(since, gripSeconds, gripSeconds + 0.2),
        sway: sine(pull * Math.PI * 2) * (1 - pull * 0.4),
    };
}

/** What a runner's hands are busy with, from the goods in the air. */
function readHandling(
    { transfers, nowSeconds, market }: StandFrame,
    { number, count }: MarketPerson,
) {
    let focus: Point | undefined;
    let reach = 0;
    for (let slot = 0; slot < count; slot++) {
        const pickup = transfers.runnerPickup({
            runner: number,
            slot,
            nowSeconds,
        });
        if (!pickup) continue;
        focus = pickup.from;
        const t = (nowSeconds - pickup.startSeconds) / stockSeconds;
        reach = Math.max(reach, sine(t * Math.PI));
    }
    for (const drop of transfers.drops(nowSeconds)) {
        if (drop.runner !== number) continue;
        focus = displaySlot({
            product: drop.product,
            index: drop.index,
            capacity: readDisplayCapacity(market),
        });
        const t = (drop.arrivesSeconds - nowSeconds) / stockSeconds;
        reach = Math.max(reach, sine(t * Math.PI));
    }
    return { focus, reach };
}

const passing = 1.3;
const stepAside = 0.42;
const helpers = new Set([MarketRole.Runner, MarketRole.Picker]);
/** Helpers walk the same aisles, so two that meet each step to their right,
 *  and of two going the same way the later hire keeps left. */
export function readAside(
    person: MarketPerson,
    visits: readonly { person: MarketPerson }[],
): [x: number, z: number] {
    const across = person.targetX - person.x;
    const along = person.targetZ - person.z;
    const reach = Math.hypot(across, along);
    if (!helpers.has(person.kind) || reach < 0.04) return [0, 0];
    const rightX = -along / reach;
    const rightZ = across / reach;
    let shift = 0;
    for (const { person: other } of visits) {
        if (other === person || !helpers.has(other.kind)) continue;
        const dx = other.x - person.x;
        const dz = other.z - person.z;
        const near = 1 - MathUtils.smoothstep(Math.hypot(dx, dz), 0.6, passing);
        if (!near) continue;
        const beside = dx * rightX + dz * rightZ;
        const meets =
            across * (other.targetX - other.x) +
                along * (other.targetZ - other.z) <=
            0;
        const side =
            Math.abs(beside) > 0.1
                ? -Math.sign(beside)
                : meets || person.number < other.number
                  ? 1
                  : -1;
        if (near > Math.abs(shift)) shift = near * side;
    }
    if (!shift) return [0, 0];
    return [shift * stepAside * rightX, shift * stepAside * rightZ];
}

// The wrists' middle is where the forearms end. The bag hangs past them.
const bagReach = 0.13;
function drawBag(frame: StandFrame, visit: Visit) {
    const {
        nowSeconds,
        props,
        market,
        reduced,
        deltaSeconds,
        unixSeconds,
        marks,
    } = frame;
    const { person, rig, pickups } = visit;
    const { body, handsAt, headAt } = rig;
    const atTill = isAtCounter(person);
    const leaving = person.stage === MarketStage.Leave;
    const share = atTill ? readPackingShare(market, unixSeconds) : 0;
    const sinceSale = nowSeconds - visit.leaveSeconds;
    const cheer = sinceSale < 0.45 ? sine((sinceSale / 0.45) * Math.PI) : 0;
    const runner = person.kind === MarketRole.Runner;
    const handling = runner ? readHandling(frame, person) : undefined;
    const pull =
        person.kind === MarketRole.Picker ? readGrip(frame) : undefined;
    const taking = pickups.reduce((amount, pickup) => {
        const t = (nowSeconds - pickup.startSeconds) / stockSeconds;
        return t > 0 && t < 1 ? Math.max(amount, sine(t * Math.PI)) : amount;
    }, 0);
    const reach = handling?.reach ?? taking;
    rig.update({
        person,
        deltaSeconds,
        reduced,
        active: market.packingAtSeconds > 0,
        packingShare:
            person.kind === MarketRole.Cashier
                ? readPackingShare(market, unixSeconds)
                : 0,
        reach,
        cheer,
        focus: handling?.focus,
        aside: reduced ? undefined : readAside(person, frame.visits),
        ...pull,
    });
    const { x, z } = body.position;
    // A small dark patch in the soft one holds the feet to the paving.
    for (const share of [1, 0.55])
        props.place(props.shadows, x, plateau + 0.035, z, body.scale.y * share);
    const yaw = body.rotation.y;
    // 1 once they are off the boat.
    const grown = body.scale.y / folk.body;
    // The picker's straw hat tells them apart from the two caps.
    if (person.kind === MarketRole.Picker) return;
    if (person.kind !== MarketRole.Shopper) {
        const cashier = person.kind === MarketRole.Cashier;
        props.visor.setColorAt(
            props.visor.count,
            cashier ? cashierCap : runnerCap,
        );
        props.place(
            props.visor,
            headAt.x,
            headAt.y + 0.15 * grown * crown,
            headAt.z,
            grown * crown * (cashier ? 0.88 : 0.93),
            yaw,
        );
        if (cashier) return;
    }
    if (marks && person.kind === MarketRole.Shopper) {
        const order = readOrder(person, {
            visits: frame.visits,
            flying: pickups.length,
        });
        const smile = !reduced && sinceSale < 0.58;
        if (order || smile) {
            marks.orders.add(marks.camera, {
                x,
                y: plateau + 3.19,
                z,
                order,
                size: (smile ? 1.38 : 1.83) * grown,
            });
        }
    }
    if (person.count === 0) return;
    const fold = leaving ? 1 : MathUtils.smoothstep(share, 0.67, 0.9);
    const counterWeight = atTill
        ? MathUtils.smoothstep(share, 0, 0.23)
        : leaving && !reduced
          ? 1 - MathUtils.smoothstep(sinceSale, 0, 0.18)
          : 0;
    const bagX = MathUtils.lerp(
        handsAt.x + sine(yaw) * bagReach,
        0.1 + marketSpots.till[0],
        counterWeight,
    );
    const lift = reduced ? 0 : sine(counterWeight * Math.PI);
    const bagY =
        MathUtils.lerp(handsAt.y, ledge[1] + 0.26, counterWeight) + lift * 0.31;
    const bagZ = MathUtils.lerp(
        handsAt.z + cosine(yaw) * bagReach,
        ledge[2] - 0.08,
        counterWeight,
    );
    const bagYaw = MathUtils.lerp(yaw, 0, counterWeight);
    // A bag fills its carrier's hands, then settles to the counter's size.
    const fill = MathUtils.lerp(hand, 1, counterWeight);
    const size =
        fill +
        counterWeight * 0.28 +
        (reduced
            ? 0
            : reach * 0.09 +
              lift * 0.14 +
              cheer * 0.19 -
              sine(fold * Math.PI) * 0.12);
    props.place(props.bags, bagX, bagY, bagZ, size, bagYaw);
    if (fold > 0)
        props.place(
            props.covers,
            bagX,
            bagY + 0.14 * size,
            bagZ,
            size,
            bagYaw,
            fold,
        );
    const isPop = person.product === MarketProduct.Pop;
    for (let slot = 0; slot < person.count; slot++) {
        const pickup = runner
            ? frame.transfers.runnerPickup({
                  runner: person.number,
                  slot,
                  nowSeconds,
              })
            : pickups.find((item) => item.slot === slot);
        if (pickup && nowSeconds < pickup.startSeconds) continue;
        const along =
            person.count === 1 ? 0 : slot % 2 ? 0.137 * fill : -0.137 * fill;
        const depth =
            person.count < 3 ? 0 : slot < 2 ? 0.09 * fill : -0.09 * fill;
        let px = bagX + cosine(bagYaw) * along + sine(bagYaw) * depth;
        let py = bagY + (0.21 - 0.18 * fold) * fill;
        let pz = bagZ - sine(bagYaw) * along + cosine(bagYaw) * depth;
        let scale = (1 - fold) * fill * (person.count > 2 ? 0.49 : 0.6);
        // Fan the sticks inside the bag. A pop turns once on its way in.
        let roll = isPop ? along * -2.4 : 0;
        if (atTill) {
            const start = 0.19 + (0.22 * slot) / Math.max(1, person.count - 1);
            const t = MathUtils.smoothstep(share, start, start + 0.23);
            const hop = reduced ? 0 : 4 * t * (1 - t);
            px += along * (counterWeight * 0.35 + hop * 0.65);
            py += hop * 0.41 - t * 0.07;
            pz += hop * 0.08;
            scale *= 1 + counterWeight * 0.2 + hop * 0.36;
            if (isPop && !reduced) roll += t * Math.PI * (slot % 2 ? 2 : -2);
        }
        if (pickup) {
            const t = (nowSeconds - pickup.startSeconds) / stockSeconds;
            const [fromX, fromY, fromZ] =
                "from" in pickup
                    ? pickup.from
                    : displaySlot({
                          product: person.product,
                          capacity: readDisplayCapacity(market),
                          index: pickup.index,
                      });
            px = MathUtils.lerp(fromX, px, t);
            py = MathUtils.lerp(fromY, py, t) + 2.4 * t * (1 - t);
            pz = MathUtils.lerp(fromZ, pz, t);
            scale = MathUtils.lerp(1, scale, t);
            if (isPop) roll = roll * t - sine(t * Math.PI) * 0.55;
        }
        if (scale > 0.08)
            props.place(
                props.goods[person.product],
                px,
                py,
                pz,
                scale,
                isPop ? facePop(bagYaw) : bagYaw,
                1,
                roll,
            );
    }
}

const fixtures = [
    MarketSite.Till,
    ...products.map((product) => productDisplays[product].site),
];
// How many goods the shoppers in this frame have already drawn from.
const left: Record<MarketProduct, number> = {
    [MarketProduct.Orange]: 0,
    [MarketProduct.Lime]: 0,
    [MarketProduct.Bottle]: 0,
    [MarketProduct.Pop]: 0,
};

export function drawFrame(frame: StandFrame) {
    const { props, market, transfers, visits, reduced, nowSeconds } = frame;
    props.begin();
    for (const site of fixtures) {
        const growth = Math.min(1, readStall(frame, site));
        if (!growth) continue;
        const [x, z] = marketSites[site];
        const till = site === MarketSite.Till;
        props.place(
            props.shadows,
            x,
            plateau + 0.034,
            z - 0.93,
            (till ? 5.2 : 3.35) * growth,
            0,
            till ? 0.43 : 0.65,
        );
    }
    for (const product of products) {
        drawStock(frame, product);
        left[product] = market[productDisplays[product].stock];
    }
    drawCash(frame);
    const drops = transfers.drops(nowSeconds);
    for (const visit of visits) {
        const { person, lastCount, lastStage, pickups } = visit;
        if (person.kind === MarketRole.Shopper) {
            if (
                lastStage !== MarketStage.Leave &&
                person.stage === MarketStage.Leave
            )
                visit.leaveSeconds = nowSeconds;
            const count = person.count - lastCount;
            if (count > 0 && !reduced) {
                const { product } = person;
                const items = transfers.take({
                    product,
                    count,
                    remaining: left[product],
                    nowSeconds,
                });
                items.forEach((item, index) =>
                    pickups.push({ ...item, slot: lastCount + index }),
                );
                left[product] += count;
            }
            while (
                pickups.length &&
                nowSeconds - pickups[0].startSeconds >= stockSeconds
            )
                pickups.shift();
        }
        visit.lastCount = person.count;
        visit.lastStage = person.stage;
        drawBag(frame, visit);
        if (person.kind === MarketRole.Runner && !reduced) {
            for (const { product, index, arrivesSeconds, runner } of drops) {
                if (runner !== person.number) continue;
                const [x, y, z] = displaySlot({
                    product,
                    index,
                    capacity: readDisplayCapacity(market),
                });
                const start = visit.rig.handsAt;
                const t = 1 - (arrivesSeconds - nowSeconds) / stockSeconds;
                props.place(
                    props.goods[product],
                    MathUtils.lerp(start.x, x, t),
                    MathUtils.lerp(start.y, y, t) + 2 * t * (1 - t),
                    MathUtils.lerp(start.z, z, t),
                    0.6 + 0.4 * t,
                    0,
                    1,
                    product === MarketProduct.Pop
                        ? sine(t * Math.PI) * 0.55
                        : 0,
                );
            }
        }
    }
    drawFrost(frame);
    props.finish();
    frame.marks?.orders.finish(frame.marks);
}
