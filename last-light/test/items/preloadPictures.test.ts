// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { itemPictures, thingPictures } from "../../src/items/icons";
import * as preload from "../../src/items/preloadPictures";
import { stubPictures } from "./pictureStubs";

//  The page fetches each item picture once, beside its first frame, and
//  decodes it from a local address that a row then draws, so a row never
//  asks the server again. A fetch or a decode that fails is tried again on
//  the next request.

it("loads each item picture once, by its served address, and notes it ready", async () => {
    const { fetched } = stubPictures();
    preload.preloadItemPictures();
    await vi.waitFor(() => {
        const files = new Set(
            Object.values({ ...itemPictures, ...thingPictures }),
        );
        expect(fetched).toHaveLength(files.size);
    });
    expect(new Set(fetched).size).toBe(fetched.length);
    expect(fetched).toContain("assets/ui/items/hot-rounds.webp");
    await vi.waitFor(() => {
        for (const url of fetched)
            expect(preload.readPicture(url)).toBe(`blob:${url}`);
    });
});

it("asks once for a picture whose load is still running", async () => {
    const { fetched } = stubPictures();
    const url = "assets/test/once.webp";
    await Promise.all([
        preload.requestPicture(url),
        preload.requestPicture(url),
    ]);
    await preload.requestPicture(url);
    expect(fetched).toEqual([url]);
});

it("tries a picture again after its fetch failed, as after a server's brief fault", async () => {
    let fails = 1;
    const { fetched, revoked } = stubPictures(() =>
        fails-- > 0 ? "missing" : "ok",
    );
    const url = "assets/test/brief-fault.webp";
    await expect(preload.requestPicture(url)).rejects.toThrow("503");
    expect(preload.readPicture(url)).toBeUndefined();
    await preload.requestPicture(url);
    expect(preload.readPicture(url)).toBe(`blob:${url}`);
    expect(fetched).toEqual([url, url]);
    //  A loaded picture's local address stays for each row it draws.
    expect(revoked).toEqual([]);
});

it("leaves a file that does not decode unready, and lets its local address go", async () => {
    const { revoked } = stubPictures(() => "corrupt");
    const url = "assets/test/corrupt.webp";
    await expect(preload.requestPicture(url)).rejects.toThrow("decode");
    await expect(preload.requestPicture(url)).rejects.toThrow("decode");
    expect(preload.readPicture(url)).toBeUndefined();
    expect(revoked).toEqual([`blob:${url}`, `blob:${url}`]);
});

it("tells each listener when a picture is ready", async () => {
    stubPictures();
    const heard = vi.fn();
    const stop = preload.subscribePictures(heard);
    await preload.requestPicture("assets/test/heard.webp");
    stop();
    await preload.requestPicture("assets/test/unheard.webp");
    expect(heard).toHaveBeenCalledTimes(1);
});
