import {
    InCanvas,
    QualityLevel,
    runAfterLoadingScreen,
    useActiveQualityLevel,
    useLoading,
    WarmCopies,
} from "@spawnite/engine";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { CarBodyKey } from "../../car/carLook";
import { bodySlot } from "../../products";
import { keyBodies, readCarSeat } from "../../views/car/carBodies";
import { CarModel } from "../../views/car/CarModel";
import { useCarShopSource } from "../carShop/source";
import { BodyFile, usePreviewFile } from "./bodyFiles";
import { isCarBodyKey, readBodySetup, readShowroomLook } from "./showroomLook";
import { useShowroom } from "./showroomState";
import { Studio, StudioCar } from "./Studio";
import { dropStudioMaps, floorMap, sunMap, wallMap } from "./studioMaps";
import { isStudioOpening } from "./studioOpening";

//  Readies each car's studio while the player stands on Home, so the first
//  Garage and the first poster open as fast as the second. The pictures are
//  drawn and the programs built one part at a time, in the page's idle time,
//  once Home answers. A player who presses sooner waits only for what is
//  left.

/** The longest a part waits for idle time, which a busy game never has. */
const idleTimeoutMs = 600;
/** The rest after each part, in which Home draws its own frames. */
const partRestMs = 200;
/** How soon a part looks again while a studio is open. */
const busyRetryMs = 400;
/** The quiet after a studio closes. A player back on Home may open one
 *  again at once, and that opening waits for any program still building.
 *  Without it, a second Garage 800 ms after Home took 346 to 360 ms,
 *  against 210 to 228 with no warm-up (measured 2026-12-15, 1080p High). */
const afterStudioMs = 2000;
/** The quiet after the player's last press. A part builds its programs on
 *  the main thread, about 120 ms a car in bursts of a few frames, so the
 *  bursts fall while the player is not pressing (measured 2026-12-15). */
const afterPressMs = 1000;
/** The presses that keep a part waiting. */
const pressEvents = ["keydown", "pointerdown", "wheel"] as const;

/** Runs `run` in idle time after `restMs`, once no studio shows and the
 *  page has been quiet until `quietUntil`, on `Date.now()`'s clock.
 *  Returns its cancel. */
function whenIdle(
    run: () => void,
    restMs: number,
    quietUntil: { readonly current: number },
) {
    let cancel = () => undefined as void;
    const wait = () => {
        // Safari has no idle callback.
        if (typeof requestIdleCallback !== "function") {
            const timer = setTimeout(tryRun, idleTimeoutMs);
            cancel = () => clearTimeout(timer);
            return;
        }
        const handle = requestIdleCallback(tryRun, { timeout: idleTimeoutMs });
        cancel = () => cancelIdleCallback(handle);
    };
    const tryRun = () => {
        const isOpen = isStudioOpening() || useShowroom.getState().isShown;
        const quiet = quietUntil.current - Date.now();
        if (!isOpen && quiet <= 0) {
            run();
            return;
        }
        const timer = setTimeout(wait, isOpen ? busyRetryMs : quiet);
        cancel = () => clearTimeout(timer);
    };
    if (restMs === 0) wait();
    else {
        const rest = setTimeout(wait, restMs);
        cancel = () => clearTimeout(rest);
    }
    return () => cancel();
}

/** The parts of a car's studio, in the order they are readied. */
enum StudioPart {
    Wall,
    Floor,
    Set,
    Car,
}
const partCount = 4;

/** Draws the pictures the next parts wear, before anything mounts. */
function drawPart(key: CarBodyKey, part: StudioPart, isLow: boolean) {
    const { studio } = readBodySetup(key);
    if (part === StudioPart.Wall) {
        wallMap(studio);
        sunMap(studio);
    } else if (part === StudioPart.Floor) floorMap(studio, isLow, false);
}

function WarmCar({ bodyKey }: { bodyKey: CarBodyKey }) {
    const isHere = usePreviewFile(bodyKey) === BodyFile.Ready;
    if (!isHere) return null;
    // Any look builds the same programs.
    const shown = readShowroomLook({
        ...useShowroom.getInitialState().look,
        bodyKey,
    });
    return (
        <Suspense fallback={null}>
            <WarmCopies characterFade={false}>
                <StudioCar tint={readBodySetup(bodyKey).studio}>
                    <group position={readCarSeat(shown.body)}>
                        <CarModel
                            isShowroom
                            body={shown.body}
                            bodyColor={shown.bodyColor}
                            paintColor={shown.paintColor}
                            decalColor={shown.decalColor}
                            glowColor={shown.glowColor}
                        />
                    </group>
                </StudioCar>
            </WarmCopies>
        </Suspense>
    );
}

/** Readies the studio of the car the player wears, then the others on
 *  High. Below High it only draws the worn car's studio pictures: building
 *  the programs doubled Home's slow frames there and opened the first
 *  Garage no sooner, 388 to 471 ms against 444 to 470 with no warm-up
 *  (measured 2026-12-15, 1056x660 Low). */
export function StudioWarmth({ isPaused = false }: { isPaused?: boolean }) {
    const worn = useCarShopSource().equipped(bodySlot) ?? "stock";
    // The order is settled as the first part runs, once the player's items
    // have had the loading screen to arrive.
    const [settled, setSettled] = useState<CarBodyKey | null>(null);
    const first = settled ?? (isCarBodyKey(worn) ? worn : "stock");
    const isLow = useActiveQualityLevel() !== QualityLevel.High;
    const keys = useMemo<CarBodyKey[]>(
        () =>
            isLow
                ? [first]
                : [
                      first,
                      ...(Object.keys(keyBodies) as CarBodyKey[]).filter(
                          (key) => key !== first,
                      ),
                  ],
        [first, isLow],
    );
    const partTotal = isLow ? StudioPart.Set : keys.length * partCount;
    // A menu with no scene behind it, as in a proof, has no studio.
    const hasScene = useLoading((state) => state.mountedScene !== null);
    const [isHomeShown, setHomeShown] = useState(false);
    const [readied, setReadied] = useState(0);
    const quietUntil = useRef(Number.NEGATIVE_INFINITY);
    useEffect(() => runAfterLoadingScreen(() => setHomeShown(true)), []);
    useEffect(() => {
        const key = keys[Math.floor(readied / partCount)];
        if (
            isPaused ||
            !isHomeShown ||
            !hasScene ||
            !key ||
            readied >= partTotal
        )
            return;
        return whenIdle(
            () => {
                setSettled(first);
                drawPart(key, readied % partCount, isLow);
                setReadied(readied + 1);
            },
            readied === 0 ? 0 : partRestMs,
            quietUntil,
        );
    }, [
        first,
        hasScene,
        isHomeShown,
        isLow,
        isPaused,
        keys,
        partTotal,
        readied,
    ]);
    useEffect(() => dropStudioMaps, []);
    useEffect(() => {
        const wait = (ms: number) => {
            quietUntil.current = Math.max(quietUntil.current, Date.now() + ms);
        };
        const press = () => wait(afterPressMs);
        for (const name of pressEvents)
            window.addEventListener(name, press, {
                capture: true,
                passive: true,
            });
        const stop = useShowroom.subscribe((state, before) => {
            if (before.isShown && !state.isShown) wait(afterStudioMs);
        });
        return () => {
            stop();
            for (const name of pressEvents)
                window.removeEventListener(name, press, { capture: true });
        };
    }, []);
    if (readied === 0) return null;
    return (
        <InCanvas>
            {keys.map((key, index) => {
                const parts = Math.min(readied, partTotal) - index * partCount;
                const { place, studio } = readBodySetup(key);
                return (
                    <group key={key} position={[place.x, place.y, place.z]}>
                        {parts > StudioPart.Set && (
                            <WarmCopies characterFade={false}>
                                <Studio tint={studio} />
                            </WarmCopies>
                        )}
                        {parts > StudioPart.Car && <WarmCar bodyKey={key} />}
                    </group>
                );
            })}
        </InCanvas>
    );
}
