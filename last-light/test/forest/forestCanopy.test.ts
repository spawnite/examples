// @vitest-environment node
import { DataTexture } from "three";
import { expect, it, vi } from "vitest";
import type { CanopySource, ForestCanopy } from "../../src/forest/forestCanopy";

/** A canopy whose writer records each planting it was handed. */
const createCanopy = (): ForestCanopy => ({
    options: { texture: new DataTexture(), size: [1, 1] },
    write: vi.fn<(source: CanopySource) => void>(),
    install: vi.fn(),
    setFelled: vi.fn(),
    bakeQueued: vi.fn(),
});

const source: CanopySource = {
    ground: { readHeight: () => 0 },
    isDry: () => true,
    trees: [{ x: 0, z: 0, height: 20 }],
    crowns: [{ x: 0, z: 0, radius: 3 }],
    youngFrom: 1,
    youngTo: 1,
    half: 1,
    readFloorCanopy: () => 1,
};

it("writes nothing and keeps no planting before a page fills the slot, then writes a hot update's canopy from the last planting", async () => {
    //  The module as a room loads it: another file's import of the page's
    //  canopy leaves the slot filled.
    vi.resetModules();
    const { fillForestCanopy, writeForestCanopy } =
        await import("../../src/forest/forestCanopy");

    //  A room's slot: the dressing's planting is dropped, so a later fill
    //  has nothing to write.
    writeForestCanopy(source);
    const first = createCanopy();
    fillForestCanopy(first);
    expect(first.write).not.toHaveBeenCalled();

    //  A page: the planting is written, and a hot update's canopy, which
    //  the dressing does not plant again, is written from it at once.
    writeForestCanopy(source);
    expect(first.write).toHaveBeenCalledExactlyOnceWith(source, [], []);
    const updated = createCanopy();
    fillForestCanopy(updated);
    expect(updated.write).toHaveBeenCalledExactlyOnceWith(source, [], []);
});
