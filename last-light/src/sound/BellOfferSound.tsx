import { useFrame } from "@react-three/fiber";
import {
    defineSoundConcurrency,
    playSound,
    preloadSound,
    useWorld,
} from "@spawnite/engine";
import {
    createQuery,
    readEach,
    readUnixSeconds,
    ReadOnly,
    TransformTrait,
} from "@spawnite/engine/core";
import { nightWarning } from "@spawnite/assets/sounds";
import { useRef } from "react";
import { BellWaitTrait } from "../night/admission";

//  A place offered to a waiting ring, heard at its lantern: the bell's own
//  toll struck twice, so the home hears its turn has come. The bell cue's
//  file, pitch and level, measured with the night's cues
//  (`src/sound/wardCues.ts`).

/** Whether an offer held until `until` owes its cue at `nowSeconds` on a
 *  page that last sounded `lastCued`'s: one held now and not yet sounded.
 *  The room holds one offer at a time, so one number a page is enough. */
export const isOfferCued = (
    lastCued: number,
    until: number,
    nowSeconds: number,
) => until >= nowSeconds && until !== lastCued;

const recipe = { url: nightWarning, pitch: 1.5, volume: 0.6 } as const;
const reach = { minDistance: 6, maxDistance: 70 } as const;
/** Seconds between the two strikes. */
const againSeconds = 0.35;
preloadSound(recipe.url, { placed: true });

const voices = defineSoundConcurrency({ name: "bell offer", maxCount: 2 });
const waits = createQuery(ReadOnly(BellWaitTrait));

/** Strikes the offer's cue at `at`, twice. */
function strike(at: { x: number; y: number; z: number }) {
    const options = {
        pitch: recipe.pitch,
        volume: recipe.volume,
        position: [at.x, at.y + 1.6, at.z] as [number, number, number],
        ...reach,
        concurrency: voices,
    };
    playSound(recipe.url, options);
    playSound(recipe.url, { ...options, delaySeconds: againSeconds });
}

/** The offers heard on this page. Mount it once among the night's views. */
export function BellOfferSound() {
    const world = useWorld();
    const lastCuedRef = useRef(-1);
    useFrame(() => {
        const nowSeconds = readUnixSeconds(world);
        readEach(world, waits, ([wait]) => {
            const until = wait.offeredUntilSeconds;
            if (!isOfferCued(lastCuedRef.current, until, nowSeconds)) return;
            //  Sounded once the lantern stands on the page.
            const at = wait.lantern?.get(TransformTrait)?.position;
            if (!at) return;
            lastCuedRef.current = until;
            strike(at);
        });
    });
    return null;
}
