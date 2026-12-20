import type { Entity, World } from "@spawnite/engine/core";
import { useSyncExternalStore } from "react";
import { readCarBodyKey, type CarBodyKey } from "../../car/carLook";
import { readKeyBody, type CarBody } from "./carBodies";
import { readShownBody } from "./shownBody";

//  A skin every car wears for a proof, before a player can buy one: the
//  playtest's "Car skin" actions set it, and a still of a skin needs every
//  car in it to wear the skin. It holds on the dev server alone, so a
//  creator's built page, which also grants the devtools, always draws each
//  driver's own. Nothing in a match or a save sets it.

/** A dev page's address may stage a cost proof, as `carSkin=nightTide`
 *  and `boostEvery=1`, so `spawnite play profile --dev --query` reaches
 *  it with no action. */
function readAddress(name: string) {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get(name);
}

const bodyDev = {
    key: readAddressBody(),
    listeners: new Set<() => void>(),
};

function readAddressBody(): CarBodyKey | null {
    const key = readAddress("carSkin");
    return key === "nightTide" || key === "predator" ? key : null;
}

/** Puts the body `key` sells on every car, or each driver's own back with
 *  null. */
export function setCarBodyDev(key: CarBodyKey | null) {
    bodyDev.key = key;
    for (const listener of bodyDev.listeners) listener();
}

/** The body key every car wears for a proof, or null for each driver's
 *  own, which a page off the dev server always reads. */
export function readCarBodyDev(): CarBodyKey | null {
    return import.meta.env?.DEV ? bodyDev.key : null;
}

function subscribeBodyDev(listener: () => void) {
    bodyDev.listeners.add(listener);
    return () => {
        bodyDev.listeners.delete(listener);
    };
}

/** `readCarBodyDev`, kept current in a component. */
export function useCarBodyDev(): CarBodyKey | null {
    return useSyncExternalStore(subscribeBodyDev, readCarBodyDev);
}

/** The body `car` is drawn as: the proof's while one is set, otherwise the
 *  one its driver wears, or the stock car's while that file is not here. */
export function readDrawnBody(world: World, car: Entity): CarBody {
    return readShownBody(
        readKeyBody(readCarBodyDev() ?? readCarBodyKey(world, car)),
    );
}

//  Every car's boost drawn lit for a cost proof, such as four boosting
//  cars at Low: the playtest's "Boost every car" sets it, on the dev server
//  alone, and it moves no car.
let isBoostDev = readAddress("boostEvery") === "1";

/** Draws every car's boost lit, or each car's own with false. */
export function setBoostDev(isLit: boolean) {
    isBoostDev = isLit;
}

/** Whether every car's boost is drawn lit for a proof, which a page off
 *  the dev server never reads. */
export function readBoostDev() {
    return import.meta.env?.DEV ? isBoostDev : false;
}
