// @vitest-environment node
import { vi } from "vitest";
import { testScenesInRoom } from "@spawnite/engine/testing";

//  Every scene, mounted and stepped as a development room runs it: a drawn
//  element outside a view fails, naming its component, and the saves
//  follow a room's rules.

//  The forest edge and the gathering each mount and step in about 16 s on
//  a desktop, and past 20 s on a loaded runner.
vi.setConfig({ testTimeout: 60_000 });

//  The scenes on the valley run in `valleyRoom.test.tsx`, whose room names
//  its map, since the rules read one map's valley a load.
testScenesInRoom(
    import.meta.glob<Record<string, unknown>>(
        [
            "../../src/scenes/*.tsx",
            "!../../src/scenes/Valley.tsx",
            "!../../src/scenes/RockPreview.tsx",
        ],
        { eager: true },
    ),
);
