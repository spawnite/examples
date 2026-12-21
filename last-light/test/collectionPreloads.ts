import { beforeAll, vi } from "vitest";

//  Importing a keeper starts page preloads that Node cannot fetch. They
//  would block the next file's draw. Skip only collection, so a test's
//  own loads still hold its first frame. Isolated files mock fiber before
//  the page entry loads and must never import it here. The frame tests
//  run in Node, so leave jsdom and its separate workers alone.
if (typeof window === "undefined") {
    const { useModel } =
        await vi.importActual<typeof import("@spawnite/engine")>(
            "@spawnite/engine",
        );
    const preload = vi
        .spyOn(useModel, "preload")
        .mockImplementation(() => undefined);
    beforeAll(() => {
        preload.mockRestore();
    });
}
