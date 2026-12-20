import { afterAll, beforeAll, onTestFinished, vi } from "vitest";
import {
    forgetPictures,
    listPictureAddresses,
    markPictureReady,
} from "../../src/items/preloadPictures";

//  jsdom fetches no served file, makes no object address and decodes no
//  image, so a test that loads item pictures stands all three in for its
//  own run, as a browser does them. The test files of a worker share one
//  picture cache, so each helper here leaves it empty.

/** How the stand-in answers one picture's address: `"ok"` decodes it,
 *  `"missing"` answers 503, and `"corrupt"` fetches a file that does not
 *  decode. */
type Answer = "ok" | "missing" | "corrupt";

/** Marks every item picture loaded at its own address while this file's
 *  tests run. */
export function markEveryPictureReady() {
    beforeAll(() => {
        for (const url of listPictureAddresses()) markPictureReady(url);
    });
    afterAll(forgetPictures);
}

/** Lets this test's pictures load, each answered by `answer`, on a page
 *  that has loaded none, and lists each address fetched, the local
 *  addresses made and those revoked. */
export function stubPictures(answer: (url: string) => Answer = () => "ok") {
    forgetPictures();
    const fetched: string[] = [];
    const revoked: string[] = [];
    const sources = new WeakMap<Blob, string>();
    const corrupt = new Set<string>();
    vi.stubGlobal("fetch", (url: string) => {
        fetched.push(url);
        const kind = answer(url);
        const blob = new Blob([url]);
        sources.set(blob, url);
        if (kind === "corrupt") corrupt.add(`blob:${url}`);
        return Promise.resolve({
            ok: kind !== "missing",
            status: kind === "missing" ? 503 : 200,
            blob: () => Promise.resolve(blob),
        });
    });
    const urls = URL as unknown as {
        createObjectURL?: (blob: Blob) => string;
        revokeObjectURL?: (url: string) => void;
    };
    const { createObjectURL, revokeObjectURL } = urls;
    urls.createObjectURL = (blob) => `blob:${sources.get(blob)}`;
    urls.revokeObjectURL = (url) => {
        revoked.push(url);
    };
    const prototype = HTMLImageElement.prototype as {
        decode?: () => Promise<void>;
    };
    const decode = prototype.decode;
    prototype.decode = function (this: HTMLImageElement) {
        const src = this.getAttribute("src") ?? "";
        return corrupt.has(src)
            ? Promise.reject(new Error("does not decode"))
            : Promise.resolve();
    };
    onTestFinished(() => {
        forgetPictures();
        vi.unstubAllGlobals();
        urls.createObjectURL = createObjectURL;
        urls.revokeObjectURL = revokeObjectURL;
        prototype.decode = decode;
    });
    return { fetched, revoked };
}
