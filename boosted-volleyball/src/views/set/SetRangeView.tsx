import { useFrame } from "@react-three/fiber";
import {
    readDrawnPose,
    readGameSeconds,
    useWorld,
    type DrawnPose,
} from "@spawnite/engine";
import { createQuery, readEach, type Entity } from "@spawnite/engine/core";
import { useEffect, useMemo } from "react";
import { Quaternion, Vector3 } from "three";
import { BallTrait, findBall } from "../../ball/ball";
import { placeSetBase } from "../../ball/setDome";
import { readSetterSide } from "../../ball/set";
import { CarTrait, readLocalCar } from "../../car/car";
import { readAppliedTuning } from "../../tuning/tuning";
import { courtBallClear, placeBallClear } from "../ball/ballClear";
import {
    createLanterns,
    lanternSeconds,
    readLanternStart,
    type LanternPress,
} from "./setLantern";
import { useSetPresses } from "./setPresses";

//  Every press of Set on this page, for every car, drawn as a lantern
//  round the car (`setLantern.ts`): one instanced mesh, one draw, aged by
//  the game's clock so a held world holds it. Nothing here is stored or
//  replicated.

/** A dev page's address may stage a cost proof, as `setRangeEvery=took`,
 *  so `spawnite play profile --dev --query` reaches it with no action; a
 *  page off the dev server never reads it. */
function readAddress(name: string) {
    if (!import.meta.env?.DEV || typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get(name);
}

/** A press's outcome, as development names it. */
export type SetRangeOutcome = "took" | "nothing";

/** Development's ask to start a press on every car on the page, as a
 *  cost proof of every car pressing at once. */
export const setRangeDev: { everyCar: SetRangeOutcome | null } = {
    everyCar: null,
};

/** A cost proof's press on every car over and over, from the address:
 *  each car presses again as its last range goes. */
const pressEvery = (["took", "nothing"] as const).find(
    (outcome) => outcome === readAddress("setRangeEvery"),
);
let lastEvery = -Infinity;

/** A press on the page, with its car. */
interface PagePress {
    press: LanternPress;
    car: Entity;
}

/** The presses the page draws, newest last. */
const pagePresses: PagePress[] = [];

/** Draws a press's lantern round `car`. */
function startPress(car: Entity, press: LanternPress) {
    for (let index = pagePresses.length - 1; index >= 0; index--)
        if (pagePresses[index]?.car === car) pagePresses.splice(index, 1);
    pagePresses.push({ press, car });
    if (pagePresses.length > 8) pagePresses.shift();
}

/** A hidden copy of the lanterns' mesh for the loading screen. */
export function createSetRangeCopy() {
    const { mesh } = createLanterns(courtBallClear);
    mesh.count = 1;
    mesh.visible = true;
    return mesh;
}

const cars = createQuery(CarTrait);

//  Scratch, written in place.
const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const setterPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const centre = new Vector3();

/** The lantern of every press on this page. */
export function SetRangeView() {
    const world = useWorld();
    const lanterns = useMemo(() => createLanterns(courtBallClear), []);
    useEffect(() => () => lanterns.mesh.geometry.dispose(), [lanterns]);
    useSetPresses((heard) => {
        if (heard.kind === "press")
            startPress(heard.car, {
                side: readSetterSide(heard.car),
                took: heard.isSet,
                isReached: heard.isReached,
                startSeconds: readLanternStart(
                    heard,
                    heard.car === readLocalCar(world),
                    readGameSeconds(world),
                ),
            });
        //  The room overrules the page's guess: the look it drew takes the
        //  room's outcome and never starts again.
        else
            for (const entry of pagePresses)
                if (entry.car === heard.car) entry.press.took = heard.isSet;
    });
    useFrame(() => {
        lanterns.begin();
        const now = readGameSeconds(world);
        const tuning = readAppliedTuning(world);
        if (pressEvery && now - lastEvery > lanternSeconds) {
            setRangeDev.everyCar = pressEvery;
            lastEvery = now;
        }
        const everyCar = setRangeDev.everyCar;
        setRangeDev.everyCar = null;
        if (everyCar)
            readEach(world, cars, (_, car) =>
                startPress(car, {
                    side: readSetterSide(car),
                    took: everyCar === "took",
                    startSeconds: now,
                }),
            );
        const ball = findBall(world);
        const isBallDrawn = !!ball && readDrawnPose(world, ball, ballPose);
        const radius = ball?.get(BallTrait)?.radius ?? tuning.ballRadius;
        placeBallClear(
            courtBallClear,
            isBallDrawn ? ballPose.position : null,
            radius,
        );
        const presses: { press: LanternPress; car: Entity; age: number }[] = [];
        for (let index = pagePresses.length - 1; index >= 0; index--) {
            const entry = pagePresses[index];
            if (!entry) continue;
            const age = now - entry.press.startSeconds;
            if (age > lanternSeconds || age < -1 || !entry.car.has(CarTrait)) {
                pagePresses.splice(index, 1);
                continue;
            }
            presses.push({ ...entry, age });
        }
        for (const { press, car, age } of presses) {
            if (!readDrawnPose(world, car, setterPose)) continue;
            placeSetBase(
                setterPose.position,
                car.get(CarTrait)?.rotation ?? setterPose.rotation,
                centre,
            );
            lanterns.draw(press, {
                age: Math.max(age, 0),
                centre,
                tuning,
                ball: isBallDrawn ? ballPose.position : null,
                ballRadius: radius,
            });
        }
        lanterns.finish();
    });
    return <primitive object={lanterns.mesh} />;
}
