import {
    useHeadless,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine";
import { useEffect, useMemo, useState } from "react";
import { gameMap, startMap } from "../lantern/valley";
import {
    listForestSitesOn,
    type ForestSitesWork,
    type PlacedSite,
} from "./forestSites";
//  The forest's one worker script, which also plants, loaded once for
//  both jobs.
import type { ForestJob } from "../forest/forest.worker";
import {
    loadForestWorker,
    type StartForestWorker,
} from "../forest/forestWorkerScript";
import { NodeKind } from "./kinds";

type Surface = DeepReadonly<HeightfieldSurface>;
type SitesResult = { sites: PlacedSite[] } | { error: unknown };

interface InitialSites {
    surface: Surface;
    result?: SitesResult;
}

//  Let the site listing share a slow cold load with the planting worker.
const answerSeconds = 120;
const siteKinds = new Set<string>(Object.values(NodeKind));

function isSite(site: unknown): boolean {
    return (
        typeof site === "object" &&
        site !== null &&
        "id" in site &&
        typeof site.id === "string" &&
        "kind" in site &&
        typeof site.kind === "string" &&
        siteKinds.has(site.kind) &&
        "x" in site &&
        Number.isFinite(site.x) &&
        "y" in site &&
        Number.isFinite(site.y) &&
        "z" in site &&
        Number.isFinite(site.z) &&
        "reach" in site &&
        Number.isFinite(site.reach)
    );
}

function isSitesReply(data: unknown): data is { sites: PlacedSite[] } {
    return (
        typeof data === "object" &&
        data !== null &&
        "sites" in data &&
        Array.isArray(data.sites) &&
        data.sites.every(isSite)
    );
}

function startForestSites(
    surface: Surface,
    accept: (result: SitesResult) => void,
): () => void {
    let worker: Worker | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let isWaiting = true;
    const stopWaiting = () => {
        isWaiting = false;
        clearTimeout(answerTimer);
        worker?.terminate();
        worker = undefined;
    };
    const fallBack = (reason: string) => {
        if (!isWaiting) return;
        stopWaiting();
        console.warn(
            `Last Light's sites worker failed. The page will list sites on its own thread. ${reason}`,
        );
        fallbackTimer = setTimeout(() => {
            if (fallbackTimer === undefined) return;
            fallbackTimer = undefined;
            let sites: PlacedSite[];
            try {
                sites = listForestSitesOn(surface);
            } catch (error) {
                accept({ error });
                return;
            }
            accept({ sites });
        });
    };
    const postWork = (start: StartForestWorker) => {
        //  A script that loaded after the wait ended starts no worker.
        if (!isWaiting) return;
        worker = start("forest sites");
        worker.onmessage = ({ data }: MessageEvent<unknown>) => {
            if (!isWaiting) return;
            if (!isSitesReply(data)) {
                fallBack(
                    data &&
                        typeof data === "object" &&
                        "error" in data &&
                        typeof data.error === "string"
                        ? data.error
                        : "Its answer could not be read.",
                );
                return;
            }
            globalThis.performance?.mark?.("forest sites answered");
            stopWaiting();
            accept({ sites: data.sites });
        };
        worker.onmessageerror = () => fallBack("Its answer could not be read.");
        worker.onerror = (event) => {
            if (!isWaiting) return;
            event.preventDefault();
            fallBack(event.message || "Its script did not start.");
        };
        const work: ForestSitesWork = {
            map: surface.map,
            terrain: surface.terrain,
        };
        globalThis.performance?.mark?.("forest sites posted");
        worker.postMessage({ sites: work } satisfies ForestJob);
    };
    const answerTimer = setTimeout(
        () => fallBack(`It gave no answer in ${answerSeconds} s.`),
        answerSeconds * 1000,
    );
    loadForestWorker()
        .then(postWork)
        .catch((error: unknown) =>
            fallBack(error instanceof Error ? error.message : String(error)),
        );
    return () => {
        if (isWaiting) stopWaiting();
        clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
    };
}

/** The sites on this surface, or undefined while the first surface waits. */
export function useForestSites(surface: Surface | undefined) {
    const isHeadless = useHeadless();
    //  A worker has no page address, so its rules use the start map.
    const canUseWorker =
        !isHeadless && typeof Worker !== "undefined" && gameMap === startMap;
    const [initial, setInitial] = useState<InitialSites | null | undefined>(
        () => surface && { surface },
    );
    if (surface && initial === undefined) setInitial({ surface });
    //  Retire the worker as soon as the ground changes so edits stay playable.
    if (initial && initial.surface !== surface) setInitial(null);
    const workerSurface =
        canUseWorker && (initial === undefined || initial?.surface === surface)
            ? surface
            : undefined;
    const direct = useMemo(
        () =>
            surface && !workerSurface ? listForestSitesOn(surface) : undefined,
        [surface, workerSurface],
    );
    useEffect(
        () =>
            workerSurface
                ? startForestSites(workerSurface, (result) =>
                      setInitial((held) =>
                          held?.surface === workerSurface
                              ? { surface: workerSurface, result }
                              : held,
                      ),
                  )
                : undefined,
        [workerSurface],
    );
    if (!workerSurface) return direct;
    const result = initial?.result;
    if (!result) return undefined;
    if ("error" in result) throw result.error;
    return result.sites;
}
