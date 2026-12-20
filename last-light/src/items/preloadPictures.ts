import { resolveServedPath } from "@spawnite/engine";
import { itemPictures, readItemIcon, thingPictures } from "./icons";

//  The item pictures load beside the first frame, not behind the loading
//  screen, so a first play waits on none of them. Each file is fetched
//  once and decoded from a local address, which every row of it then
//  draws, so a row never asks the server again. A row draws its glyph
//  until then.
//  ponytail: the engine has no image preload beside `preloadSound`, so the
//  game loads its own pictures. An engine `preloadImage` would lift it.

/** Each picture's load while it runs, by served address, so two requests
 *  share one. */
const loads = new Map<string, Promise<void>>();
/** Each loaded picture's local address, by served address: the page's
 *  copy of the file, about 520 KB for the 39 pictures. */
const readyPictures = new Map<string, string>();
/** What hears a picture turn ready, such as each row drawn. */
const listeners = new Set<() => void>();

/** Loads the picture at `url` and notes it ready: the promise rejects
 *  where the file fails or does not decode, or the page loads no image,
 *  and the next request tries it again, as after a server's brief fault. */
export function requestPicture(url: string): Promise<void> {
    if (readyPictures.has(url)) return Promise.resolve();
    let load = loads.get(url);
    if (!load) {
        load = loadPicture(url).then(
            (local) => {
                loads.delete(url);
                markPictureReady(url, local);
            },
            (error: unknown) => {
                loads.delete(url);
                throw error;
            },
        );
        loads.set(url, load);
    }
    return load;
}

/** Fetches the file at `url` and decodes it from a local address, which
 *  the promise gives. */
async function loadPicture(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    const local = URL.createObjectURL(await response.blob());
    const image = new Image();
    image.src = local;
    try {
        await image.decode();
    } catch (error) {
        URL.revokeObjectURL(local);
        throw error;
    }
    return local;
}

/** Notes the picture at `url` as loaded at `local`, which each row of it
 *  then draws, as a test does with `url` itself for a page that loads no
 *  image. */
export function markPictureReady(url: string, local = url) {
    readyPictures.set(url, local);
    for (const listener of listeners) listener();
}

/** Forgets each picture loaded or loading, as a page that has loaded none:
 *  for a test, whose file shares this cache with its worker's others. */
export function forgetPictures() {
    loads.clear();
    readyPictures.clear();
}

/** The local address of the picture at `url` once the page has loaded
 *  it. */
export function readPicture(url: string): string | undefined {
    return readyPictures.get(url);
}

/** Calls `listener` each time a picture turns ready, until the returned
 *  stop is called. */
export function subscribePictures(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Every item picture's served address, once each. */
export function listPictureAddresses(): string[] {
    const addresses = new Set<string>();
    for (const item of Object.keys({ ...itemPictures, ...thingPictures })) {
        const icon = readItemIcon(item, "");
        if (icon) addresses.add(resolveServedPath(icon));
    }
    return [...addresses];
}

/** Starts every item picture decoding, each once by its served address:
 *  about 520 KB of files for the 39 pictures. */
export function preloadItemPictures() {
    for (const url of listPictureAddresses())
        requestPicture(url).catch(() => undefined);
}
