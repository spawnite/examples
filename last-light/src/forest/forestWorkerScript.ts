import { gameMap, startMap } from "../lantern/valley";

/** Starts one worker on the forest's script, named for its job. */
export type StartForestWorker = (name: string) => Worker;

let pageScript: Promise<StartForestWorker> | undefined;

/** Loads the forest's one worker script, which plants and lists the
 *  gathering sites, once for both jobs. A page with no worker, or off the
 *  start map, whose address a worker cannot read, has none. */
export function loadForestWorker(): Promise<StartForestWorker> {
    if (typeof Worker === "undefined" || gameMap !== startMap)
        return Promise.reject(new Error("the page has no worker"));
    //  Inline, so a page starts the script from a `blob:` of its own, as
    //  the engine starts its ground worker, with no origin rule to meet.
    //  Its chunk is out of the first load, so the loading screen draws
    //  without it.
    pageScript ??= import("./forest.worker.ts?worker&inline").then(
        ({ default: ForestWorker }): StartForestWorker =>
            (name) =>
                new ForestWorker({ name }),
    );
    return pageScript;
}

//  Fetched from boot, beside the rest of the load. A chunk that fails
//  reaches each job, which falls back to the page's own thread.
loadForestWorker().catch(() => undefined);
