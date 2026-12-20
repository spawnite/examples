import {
    listForestSitesForWork,
    type ForestSitesReply,
    type ForestSitesWork,
} from "../gathering/forestSites";
import {
    listResultTransfers,
    plantForTransfer,
    type PlantingWork,
} from "./forestTransfer";

//  The forest's worker: plants the forest or lists its gathering sites, as
//  the page asks. One script serves both jobs, because each inline worker
//  carries its whole bundle in the first load and the two jobs share most
//  of their code, about 1 MB each before gzip. The page starts one worker
//  per job, so the two still run beside each other. ponytail: the game's
//  own plumbing until the engine offers games a worker helper.

/** A job the page posts: the planting or the site listing. */
export type ForestJob = { plant: PlantingWork } | { sites: ForestSitesWork };

/** The part of the worker's global scope the jobs read and write. */
const scope = globalThis as unknown as {
    onmessage: ((event: MessageEvent<ForestJob>) => void) | null;
    postMessage(message: unknown, options?: StructuredSerializeOptions): void;
};

const describeError = (error: unknown, withStack: boolean) =>
    error instanceof Error
        ? withStack
            ? `${error.message}\n${error.stack ?? ""}`
            : error.message
        : String(error);

scope.onmessage = ({ data }) => {
    if ("sites" in data) {
        let reply: ForestSitesReply;
        try {
            reply = { sites: listForestSitesForWork(data.sites) };
        } catch (error) {
            reply = { error: describeError(error, false) };
        }
        scope.postMessage(reply);
        return;
    }
    try {
        const result = plantForTransfer(data.plant);
        scope.postMessage(
            { result },
            { transfer: listResultTransfers(result) },
        );
    } catch (error) {
        scope.postMessage({ error: describeError(error, true) });
    }
};
