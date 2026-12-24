import {
    defineSoundConcurrency,
    playSoundIfReady,
    preloadSound,
    readUnixSeconds,
    readField,
    TransformTrait,
    useCharacter,
    useWorld,
} from "@spawnite/engine";
import { measureLength } from "@spawnite/engine/core";
import { MathUtils } from "three";
import { marketSpots } from "../layout";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { readSaleTier } from "./sale";
import {
    MarketProduct,
    MarketAction,
    isHire,
    type Market,
    type MarketMove,
} from "../market";

import { pressDuration } from "../hut";

const pick = "assets/sounds/pick.mp3";
const lift = "assets/sounds/lift.mp3";
const drop = "assets/sounds/drop.mp3";
const glass = "assets/sounds/glass.mp3";
const pay = "assets/sounds/pay.mp3";
const build = "assets/sounds/build.mp3";
const hire = "assets/sounds/hire.mp3";
const sweep = "assets/sounds/sweep.mp3";
const sale = "assets/sounds/sale.mp3";
const press = "assets/sounds/press.mp3";
const cap = "assets/sounds/cap.mp3";
const miss = "assets/sounds/miss.mp3";

preloadSound([sweep, pay, build, pick, drop, miss, sale]);
preloadSound([hire, press, cap, lift, glass], { afterLoadingScreen: true });

const paymentClicks = defineSoundConcurrency({
    name: "market-deposit",
    maxCount: 2,
});
// Coins going into a price climb a scale, so a purchase sounds like it is
// getting somewhere. A pause starts it over.
const paymentScale = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2];
const paymentGapSeconds = 0.1;
const paymentPauseSeconds = 0.4;
/** Which coins of a payment to hear, and how high up the scale each rings. */
export function createPaymentScale() {
    let step = 0;
    let lastSeconds = -Infinity;
    return (nowSeconds: number) => {
        const since = nowSeconds - lastSeconds;
        if (since < paymentGapSeconds) return undefined;
        step = since < paymentPauseSeconds ? step + 1 : 0;
        lastSeconds = nowSeconds;
        return paymentScale[Math.min(step, paymentScale.length - 1)];
    };
}
export function playPayment(pitch: number | undefined) {
    if (pitch)
        playSoundIfReady(pay, {
            volume: 0.2,
            pitch,
            concurrency: paymentClicks,
        });
}
const refusal = defineSoundConcurrency({
    name: "market-refusal",
    maxCount: 1,
    cooldownSeconds: 0.48,
});
// A crew can unload together. Fold coincident hits into one, but
// leave room for both plucks of the first pair, 55 ms apart.
const pickups = defineSoundConcurrency({
    name: "market-pickups",
    maxCount: 3,
    cooldownSeconds: 0.03,
});
const landings = defineSoundConcurrency({
    name: "market-landings",
    maxCount: 3,
    cooldownSeconds: 0.03,
});
// Friends' hands share one quieter voice under the player's own.
const friends = defineSoundConcurrency({
    name: "market-friends",
    maxCount: 1,
    cooldownSeconds: 0.12,
});
const friendVolume = 0.4;
const caps = defineSoundConcurrency({
    name: "market-caps",
    maxCount: 2,
    cooldownSeconds: 0.055,
});

// The pour begins after the fruit rolls in. Ignore a bottle already
// filling when this page opens and never start a pour on a queued lime.
export function usePourSound(market: Market | undefined) {
    const finish = market?.bottleAtSeconds;
    const world = useWorld();
    const character = useCharacter();
    const previousRef = useRef(finish);
    const pendingRef = useRef(false);
    useFrame(() => {
        if (previousRef.current !== finish) {
            if (!finish || !previousRef.current || finish > previousRef.current)
                pendingRef.current =
                    previousRef.current !== undefined && !!finish;
            previousRef.current = finish;
        }
        if (!finish || !pendingRef.current || !market) return;
        const pressSeconds = pressDuration[market.pressLevel - 1];
        const elapsed = readUnixSeconds(world) - (finish - pressSeconds);
        if (elapsed < 0.85) return;
        pendingRef.current = false;
        const feet =
            character && readField(character, TransformTrait, "position");
        if (elapsed >= 1.2 || !feet) return;
        // The press turns over every few seconds. Hear it only from nearby.
        const [x, z] = marketSpots.pressBody;
        const volume =
            0.42 *
            (1 -
                MathUtils.smoothstep(
                    measureLength(feet.x - x, feet.z - z),
                    3,
                    9,
                ));
        if (volume > 0)
            playSoundIfReady(press, { volume, pitch: [0.97, 1.03] });
    });
}

export function playDeparture(
    { action, loadIndex, coins }: MarketMove,
    isOwn: boolean,
) {
    if (action === MarketAction.Sweep && readSaleTier(coins))
        playSoundIfReady(sweep, { volume: 0.38, pitch: 0.88 });
    if (action === MarketAction.Pick || action === MarketAction.Collect)
        playSoundIfReady(action === MarketAction.Pick ? pick : lift, {
            volume: 0.58 * (isOwn ? 1 : friendVolume),
            pitch: 1 + loadIndex * 0.09,
            concurrency: isOwn ? pickups : friends,
        });
}

export function playLanding(
    { action, site, stockIndex, product, coins }: MarketMove,
    isOwn = true,
) {
    switch (action) {
        case MarketAction.Pick:
        case MarketAction.Collect:
            // The pluck already sounded when the item left its source.
            return;
        case MarketAction.Pay:
            // playPayment rings these up a scale of their own.
            return;
        case MarketAction.Wrong:
        case MarketAction.Empty:
            playSoundIfReady(miss, {
                volume: 0.43,
                pitch: action === MarketAction.Wrong ? 1 : 0.78,
                concurrency: refusal,
            });
            break;
        case MarketAction.Build:
            if (isHire(site)) playSoundIfReady(hire, { volume: 0.72 });
            else playSoundIfReady(build, { volume: 0.94 });
            break;
        case MarketAction.Start:
            playSoundIfReady(sweep, { volume: 0.55, pitch: [0.96, 1.04] });
            break;
        case MarketAction.Sweep:
            playSoundIfReady(sweep, {
                volume: 0.58,
                pitch: 1 + 0.07 * readSaleTier(coins),
            });
            break;
        case MarketAction.Sell:
            // The bell rings G. Larger orders move up to B and C.
            playSoundIfReady(sale, {
                volume: 0.72,
                pitch: [1, 5 / 4, 4 / 3][readSaleTier(coins)],
            });
            break;
        case MarketAction.Stock:
        case MarketAction.Feed:
        case MarketAction.Discard:
            playSoundIfReady(product === MarketProduct.Bottle ? glass : drop, {
                volume:
                    (action === MarketAction.Discard ? 0.44 : 0.62) *
                    (isOwn ? 1 : friendVolume),
                pitch:
                    action === MarketAction.Discard
                        ? 0.66
                        : action === MarketAction.Feed
                          ? 0.82
                          : 1 + Math.min(stockIndex, 7) * 0.05,
                concurrency: isOwn ? landings : friends,
            });
            break;
        case MarketAction.Freeze:
        case MarketAction.Bottle:
            playSoundIfReady(cap, {
                pitch: action === MarketAction.Freeze ? 1.4 : 1,
                volume: 0.71,
                concurrency: caps,
            });
            break;
    }
}
