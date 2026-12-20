import { type DeepReadonly, type HeightfieldSurface } from "@spawnite/engine";
import type { ForestJob } from "./forest.worker";
import { findForestCanopy } from "./forestCanopy";
import { plantForest } from "./forestPlanting";
import { loadForestWorker } from "./forestWorkerScript";
import {
    type DressingPlanting,
    type PlantingResult,
    type PlantingWork,
    unpackPlanting,
} from "./forestTransfer";
import { gameMap, startMap } from "../lantern/valley";

//  The page plants the forest in a worker, off the main thread, so the
//  load's other work runs beside it: about 4.5 s of planting and 1.9 s of
//  canopy on this server's cold load (the load-time investigation of
//  2026-11-20). ponytail: the game's own worker until the engine offers
//  games a worker helper.

/** The handle of the forest's worker that the page uses. */
export type PlantingWorkerHandle = Pick<
    Worker,
    "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;

/** Starts the forest's worker. */
export type StartPlantingWorker = () => PlantingWorkerHandle;

/** Loads what starts the forest's worker: the page's, which fetches the
 *  worker's chunk, or a test's stand-in. */
export type LoadPlantingWorker = () =>
    StartPlantingWorker | PromiseLike<StartPlantingWorker>;

const loadPageWorker: LoadPlantingWorker = () =>
    loadForestWorker().then(
        (start): StartPlantingWorker =>
            () =>
                start("forest"),
    );

/** What the worker answers. */
type PlantingReply = { result: PlantingResult } | { error: string };

/** Names on the page's performance timeline, which a profile reads. */
export const plantingMarks = {
    posted: "forest planting posted",
    answered: "forest planting answered",
    unpacked: "forest planting unpacked",
} as const;

const mark = (name: string) => globalThis.performance?.mark?.(name);

/** The planting on the page's own thread, as a room plants it and as a
 *  page falls back to. */
export function plantDirectly(
    surface: DeepReadonly<HeightfieldSurface>,
): DressingPlanting {
    const planted = plantForest(surface);
    return { ...planted, canopy: { source: planted.canopy.source } };
}

/** Seconds the page waits for the worker's answer before it plants on its
 *  own thread: past four times the slowest planting measured, 23 s on this
 *  server at a load of 22. */
export const plantingAnswerSeconds = 120;

/** Plants the forest for a page in the worker, and on the page's own
 *  thread where no worker can: a page with no `Worker`, a map whose rules
 *  a worker cannot read, or a worker that failed or never answered, which
 *  warns once. Rejects only where the page's own planting throws. */
export function plantInWorker(
    surface: DeepReadonly<HeightfieldSurface>,
    load: LoadPlantingWorker = loadPageWorker,
): Promise<DressingPlanting> {
    //  A task after the mount, so the mount's own task stays short, as a
    //  page planted before the worker.
    const plantLater = () =>
        new Promise<DressingPlanting>((resolve, reject) =>
            setTimeout(() => {
                try {
                    resolve(plantDirectly(surface));
                } catch (error) {
                    reject(
                        error instanceof Error
                            ? error
                            : new Error(String(error)),
                    );
                }
            }),
        );
    //  A worker reads no page address, so its rules read the game's start
    //  map; a page on another map, the forest edge's old scenes, plants on
    //  its own thread until the worker supports multiple maps.
    if (typeof Worker === "undefined" || gameMap !== startMap)
        return plantLater();
    const work: PlantingWork = {
        map: surface.map,
        terrain: surface.terrain,
        withCanopy: findForestCanopy() !== undefined,
    };
    return new Promise((resolve, reject) => {
        let worker: PlantingWorkerHandle | undefined;
        let isSettled = false;
        //  The one way the job ends, whatever ends it first.
        const settle = (
            answer: () => DressingPlanting | Promise<DressingPlanting>,
        ) => {
            if (isSettled) return;
            isSettled = true;
            clearTimeout(timer);
            worker?.terminate();
            void Promise.resolve().then(answer).then(resolve, reject);
        };
        const fallBack = (reason: string) =>
            settle(() => {
                console.warn(
                    `Last Light's forest worker failed, so the page plants the forest on its own thread: ${reason}`,
                );
                return plantLater();
            });
        const postWork = (start: StartPlantingWorker) => {
            //  A chunk that loaded after the wait ended starts no worker.
            if (isSettled) return;
            worker = start();
            worker.onmessage = ({ data }: MessageEvent<PlantingReply>) => {
                //  A late answer after the job ended reads nothing.
                if (isSettled) return;
                let planting: DressingPlanting;
                try {
                    if ("error" in data) return fallBack(data.error);
                    mark(plantingMarks.answered);
                    planting = unpackPlanting(data.result);
                } catch (error) {
                    return fallBack(
                        `its answer did not unpack: ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
                mark(plantingMarks.unpacked);
                settle(() => planting);
            };
            worker.onmessageerror = () =>
                fallBack("its answer could not be read");
            worker.onerror = (event: ErrorEvent) => {
                event.preventDefault();
                fallBack(event.message || "its script did not start");
            };
            mark(plantingMarks.posted);
            worker.postMessage({ plant: work } satisfies ForestJob);
        };
        const timer = setTimeout(
            () => fallBack(`it gave no answer in ${plantingAnswerSeconds} s`),
            plantingAnswerSeconds * 1000,
        );
        Promise.resolve()
            .then(load)
            .then(postWork)
            .catch((error: unknown) =>
                fallBack(
                    error instanceof Error ? error.message : String(error),
                ),
            );
    });
}
