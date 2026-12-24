import { sine, cosine } from "@spawnite/engine/core";
import {
    InstancedMesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    IcosahedronGeometry,
    Quaternion,
    Shape,
    ShapeGeometry,
    Vector3,
} from "three";
import { findBuildFoot } from "../grove/anchors";
import { jumps } from "../grove/growth";
import { crownScale } from "../grove/harvest";
import { trayScale } from "../grove/trayMotion";
import { heldGoods } from "../controls/crate";
import { hand } from "../stand/folk";
import {
    MarketAction,
    MarketProduct,
    MarketSite,
    type MarketMove,
} from "../market";
import { cashSlots, coinScale, coinStretch } from "../stand/anchors";
import {
    createCoinGeometry,
    createGlintGeometry,
    pile,
    stamp,
    sweepCoinSeconds,
} from "./coins";
import {
    createLimeGeometry,
    createOrangeGeometry,
    createBottleGeometry,
} from "./goods";
import { burstSeconds, type Flight } from "./flights";
import { createPopGeometry } from "./pop";

/** A six-pointed flake, so cold reads apart from the gold glints. */
function createFlakeGeometry() {
    const flake = new Shape();
    for (let index = 0; index < 12; index++) {
        const angle = (index * Math.PI) / 6;
        const reach = index % 2 ? 0.34 : 1;
        flake.lineTo(sine(angle) * reach, cosine(angle) * reach);
    }
    return new ShapeGeometry(flake);
}

export function createBatches() {
    const coins = new InstancedMesh(
        createCoinGeometry(),
        new MeshBasicMaterial({ vertexColors: true }),
        64,
    );
    const stars = new InstancedMesh(
        createGlintGeometry(),
        new MeshBasicMaterial({ color: "#fffdd7" }),
        64,
    );
    const dust = new InstancedMesh(
        new IcosahedronGeometry(1, 0),
        new MeshBasicMaterial({ color: "#ffefbc" }),
        32,
    );
    const limes = new InstancedMesh(
        createLimeGeometry(),
        new MeshStandardMaterial({ vertexColors: true }),
        24,
    );
    const oranges = new InstancedMesh(
        createOrangeGeometry(),
        new MeshStandardMaterial({ vertexColors: true }),
        24,
    );
    const bottles = new InstancedMesh(
        createBottleGeometry(),
        // Transparent, so it can draw after the name plates.
        new MeshStandardMaterial({ vertexColors: true, transparent: true }),
        24,
    );
    const pops = new InstancedMesh(
        createPopGeometry(),
        new MeshStandardMaterial({ vertexColors: true }),
        24,
    );
    const frost = new InstancedMesh(
        createFlakeGeometry(),
        new MeshBasicMaterial({ color: "#c4f7ff" }),
        64,
    );
    const batches = {
        coins,
        stars,
        dust,
        limes,
        oranges,
        bottles,
        pops,
        frost,
    };
    for (const [name, mesh] of Object.entries(batches)) {
        mesh.name = "market-" + name;
        mesh.frustumCulled = false;
        mesh.count = 0;
    }
    const goods: Record<MarketProduct, InstancedMesh> = {
        [MarketProduct.Lime]: limes,
        [MarketProduct.Orange]: oranges,
        [MarketProduct.Bottle]: bottles,
        [MarketProduct.Pop]: pops,
    };
    return {
        ...batches,
        goods,
        meshes: Object.values(batches),
        pose: new Object3D(),
    };
}
type Batches = ReturnType<typeof createBatches>;

function drawCoins(
    { coins, pose }: Batches,
    { move, start, end, seconds, duration }: Flight,
) {
    const starter = move.action === MarketAction.Start;
    const paying = move.action === MarketAction.Pay;
    const sweeping = move.action === MarketAction.Sweep;
    const count = Math.min(
        starter ? pile.length : paying ? 8 : cashSlots.length,
        move.coins,
    );
    for (let index = 0; index < count; index++) {
        // The last coin on the tray lifts first. Each arrives separately,
        // even when the collector reaches the till during a sale.
        const delay = sweeping
            ? ((duration - sweepCoinSeconds) * index) / Math.max(1, count - 1)
            : (index * (paying ? 0.04 : 0.14)) / count;
        const progress = Math.max(
            0,
            (seconds - delay) /
                (sweeping ? sweepCoinSeconds : duration - delay),
        );
        if (progress >= 1) continue;
        if (!paying)
            start.fromArray(
                starter ? pile[index] : cashSlots[count - 1 - index],
            );
        const arc = 4 * progress * (1 - progress);
        pose.position.lerpVectors(start, end, progress);
        pose.position.y += arc * (paying ? 0.7 : 1.15 + 0.14 * (index % 3));
        const side = index % 2 ? 1 : -1;
        const fan = side * (0.84 + 0.24 * sine(index * 2));
        pose.position.x += arc * (paying ? 0.67 : fan);
        pose.rotation.set(
            arc * (0.84 + 0.41 * sine(index + progress * 6)),
            progress * 6 + index,
            side * 0.32 * arc,
        );
        pose.scale.setScalar(
            (starter ? 1 : sweeping ? coinScale + arc * 0.21 : 0.83) *
                (1 - 0.54 * (progress * progress) * (progress * progress)),
        );
        if (sweeping) pose.scale.y *= coinStretch;
        stamp(coins, pose);
    }
}

// The size each good rests at beside the player, so a flight never jumps as
// it leaves or lands. Goods sit larger on a branch and on a machine's outlet.
const outletScale = 1.14;
const inputScale = 0.9;
const compostScale = 0.45;
function readRestScale({ action, tray }: MarketMove) {
    switch (action) {
        case MarketAction.Pick:
            return tray ? trayScale : crownScale;
        case MarketAction.Collect:
            return outletScale;
        case MarketAction.Feed:
            return inputScale;
        case MarketAction.Discard:
            return compostScale;
        default:
            return 1;
    }
}

/** A player's bottle on its way to the rack, the flight to follow. */
function isRacking({ action, product }: MarketMove) {
    return action === MarketAction.Stock && product === MarketProduct.Bottle;
}

function readFlightScale({ move, follows }: Flight, progress: number) {
    const held = follows ? progress : 1 - progress;
    const rest = readRestScale(move);
    const arc = 4 * progress * (1 - progress);
    return (
        rest +
        (heldGoods[move.product].scale * hand - rest) * held +
        arc * (isRacking(move) ? 0.95 : 0.46)
    );
}

/** Where a good is along its way: up, and out past the hat. Only the big
 *  bottle rises over the name. The rest pass beside the face, below it. */
function placeFlight(
    { pose }: Batches,
    { move, start, end, bulge }: Flight,
    progress: number,
) {
    const arc = 4 * progress * (1 - progress);
    pose.position.lerpVectors(start, end, progress);
    pose.position.y += arc * (isRacking(move) ? 1.04 : 0.62);
    pose.position.x += arc * bulge;
}

/** Glints behind a good that is easy to lose among the others. */
function drawTrail(batches: Batches, flight: Flight, progress: number) {
    const { pose, stars } = batches;
    for (const behind of [0.14, 0.27, 0.4]) {
        const past = progress - behind;
        if (past <= 0) continue;
        placeFlight(batches, flight, past);
        pose.rotation.set(-0.7, 0, past * 5);
        pose.scale.setScalar(0.24 - behind * 0.3);
        stamp(stars, pose);
    }
}

function drawGoods(batches: Batches, flight: Flight) {
    const { pose, goods } = batches;
    const { move, seconds, duration } = flight;
    const progress = seconds / duration;
    const arc = 4 * progress * (1 - progress);
    placeFlight(batches, flight, progress);
    pose.rotation.set(
        0,
        0,
        arc * (move.product === MarketProduct.Bottle ? 0.27 : 1.3),
    );
    pose.scale.setScalar(readFlightScale(flight, progress));
    stamp(goods[move.product], pose);
    if (isRacking(move)) drawTrail(batches, flight, progress);
}

const upright = new Quaternion();
const twirl = new Quaternion();
const vertical = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);

/** One full twirl shows both faces and squares the pop to its slot, whichever
 * way the basket turns on the way. */
function drawPop(batches: Batches, flight: Flight) {
    const { pose, pops } = batches;
    const { bulge, turn, seconds, duration, follows } = flight;
    const progress = seconds / duration;
    const arc = 4 * progress * (1 - progress);
    const held = follows ? progress : 1 - progress;
    placeFlight(batches, flight, progress);
    const side = bulge < 0 ? -1 : 1;
    const eased = progress * progress * (3 - 2 * progress);
    pose.quaternion
        .setFromAxisAngle(forward, arc * -0.36 * side)
        .multiply(twirl.copy(upright).slerp(turn, held))
        .multiply(twirl.setFromAxisAngle(vertical, eased * Math.PI * 2 * side));
    const size = readFlightScale(flight, progress);
    // Stretch along the leap and round off at its crest.
    const stretch = 0.08 * (1 - cosine(progress * Math.PI * 4));
    pose.scale.set(
        size * (1 - stretch / 2),
        size * (1 + stretch),
        size * (1 - stretch / 2),
    );
    stamp(pops, pose);
    drawTrail(batches, flight, progress);
}

const flakes = 6;
function drawFrost(
    { frost, pose }: Batches,
    { at, seconds }: { at: Vector3; seconds: number },
) {
    const progress = seconds / burstSeconds;
    if (progress >= 1) return;
    const left = 1 - progress;
    const distance = 0.62 * (1 - left * left * left);
    for (let index = 0; index < flakes; index++) {
        const angle = (2 * Math.PI * (index + 0.5)) / flakes;
        pose.position.copy(at);
        pose.position.x += cosine(angle) * distance;
        pose.position.z += sine(angle) * distance * 0.7;
        // Cold air lifts a little, then sinks as each flake melts away.
        pose.position.y +=
            0.2 +
            (0.62 + 0.2 * cosine(index * 2)) * progress * (1.7 - progress);
        pose.rotation.set(-0.7, 0, progress * (index % 2 ? 1.1 : -1.1));
        pose.scale.setScalar(0.14 * sine(Math.PI * Math.sqrt(progress)));
        stamp(frost, pose);
    }
}
function drawBurst(
    { stars, dust, pose }: Batches,
    { move, end, seconds, duration }: Flight,
) {
    const progress = (seconds - duration) / burstSeconds;
    const building = move.action === MarketAction.Build;
    const sale = move.action === MarketAction.Sell;
    const count = building
        ? 10
        : sale
          ? Math.min(12, 3 + Math.ceil(move.coins / 2))
          : 4;
    const left = 1 - progress;
    const reach = building ? 1.45 : sale ? 0.7 + count * 0.06 : 0.68;
    const distance = reach * (1 - left * left * left);
    for (let index = 0; index < count; index++) {
        const angle = (2 * Math.PI * index) / count;
        pose.position.copy(end);
        pose.position.x += cosine(angle) * distance;
        pose.position.z += sine(angle) * distance * 0.7;
        pose.rotation.set(-0.7, 0, progress * 0.72);
        if (building) {
            const size = (0.36 + 0.06 * sine(index * 4)) * left * left;
            pose.scale.set(size, size * 0.7, size);
            stamp(dust, pose);
        }
        pose.position.y +=
            0.16 +
            progress * (building ? 1.7 : 0.78) * (1 + 0.44 * cosine(index * 2));
        pose.scale.setScalar(
            (building || sale ? 0.22 : 0.14) *
                sine(Math.PI * Math.sqrt(progress)),
        );
        stamp(stars, pose);
    }
}

const smallCoins = 7;
/** The coin that pays for a build, large enough to follow to the plot and
 *  small enough to leave its buyer in view. */
function drawLastCoin(
    { coins, stars, pose }: Batches,
    { start, end, seconds, duration }: Flight,
) {
    const progress = seconds / duration;
    const arc = 4 * progress * (1 - progress);
    pose.position.lerpVectors(start, end, progress);
    pose.position.y += arc * 1.5;
    // Rock about the camera's line, so the gold face never turns away.
    pose.rotation.set(
        0.85 + 0.35 * sine(progress * 9),
        0,
        0.5 * sine(progress * 6),
    );
    pose.scale.setScalar(1.15 + arc * 0.35);
    stamp(coins, pose);
    // Two glints trail it.
    for (const behind of [0.16, 0.32]) {
        const past = progress - behind;
        if (past <= 0) continue;
        pose.position.lerpVectors(start, end, past);
        pose.position.y += 4 * past * (1 - past) * 1.5;
        pose.rotation.set(-0.7, 0, past * 4);
        pose.scale.setScalar(0.3 - behind * 0.4);
        stamp(stars, pose);
    }
}

/** Dust and glints at each jump of a build, over the coin breaking into
 *  small change at the first. */
function drawGrowth(batches: Batches, { end, seconds, duration }: Flight) {
    const { coins, stars, dust, pose } = batches;
    const since = seconds - duration;
    for (const [jump, { atSeconds, height }] of jumps.entries()) {
        const progress = (since - atSeconds) / burstSeconds;
        if (progress < 0 || progress >= 1) continue;
        const left = 1 - progress;
        const spread = 1 - left * left * left;
        const reach = 1.5 + jump * 0.3;
        for (let index = 0; index < 12; index++) {
            const angle = (2 * Math.PI * (index + jump * 0.5)) / 12;
            pose.position.copy(end);
            pose.position.x += cosine(angle) * reach * spread;
            pose.position.y += 0.1 + progress * 0.5;
            pose.position.z += sine(angle) * reach * spread * 0.6;
            pose.rotation.set(0, angle, progress * 0.7);
            const size = (0.42 + 0.08 * sine(index * 4)) * left;
            pose.scale.set(size, size * 0.8, size);
            stamp(dust, pose);
            pose.position.y += height * 1.6 + progress * (1.1 + (index % 3));
            pose.rotation.set(-0.7, 0, progress * 0.72);
            pose.scale.setScalar(0.27 * sine(Math.PI * Math.sqrt(progress)));
            stamp(stars, pose);
        }
        if (jump) continue;
        for (let index = 0; index < smallCoins; index++) {
            const angle = (2 * Math.PI * index) / smallCoins + 0.4;
            pose.position.copy(end);
            pose.position.x += cosine(angle) * 1.25 * spread;
            pose.position.y += 0.2 + 5.6 * progress * left;
            pose.position.z += sine(angle) * 0.9 * spread;
            pose.rotation.set(progress * 9 + index, index, 0);
            pose.scale.setScalar(0.62 * Math.min(1, left * 3));
            stamp(coins, pose);
        }
    }
}

export function drawFlight(batches: Batches, flight: Flight) {
    const {
        seconds,
        duration,
        start,
        end,
        move: { action, site, product },
    } = flight;
    if (action === MarketAction.Build && findBuildFoot(site)) {
        if (seconds < duration) drawLastCoin(batches, flight);
        else drawGrowth(batches, flight);
        return;
    }
    const isPop = product === MarketProduct.Pop;
    const chilled = isPop && action === MarketAction.Collect;
    if (chilled) drawFrost(batches, { at: start, seconds });
    if (seconds >= duration) {
        if (site === MarketSite.Freezer && action === MarketAction.Feed)
            drawFrost(batches, { at: end, seconds: seconds - duration });
        else if (chilled) return;
        else if (action !== MarketAction.Pay && action !== MarketAction.Discard)
            drawBurst(batches, flight);
    } else if (
        action === MarketAction.Start ||
        action === MarketAction.Sweep ||
        action === MarketAction.Pay
    )
        drawCoins(batches, flight);
    else if (action !== MarketAction.Build && action !== MarketAction.Sell) {
        if (isPop) drawPop(batches, flight);
        else drawGoods(batches, flight);
    }
}
