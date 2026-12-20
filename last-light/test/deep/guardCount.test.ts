// @vitest-environment node
import { afterAll, expect, it, vi } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { readDeepEncounters } from "../../src/deep/encounters";
import {
    DeepShadeState,
    DeepShadeTrait,
    spawnDeepShade,
} from "../../src/deep/population";
import { guardCell } from "../../src/deep/traits";
import { Band } from "../../src/gathering/bands";
import { valleySpawn } from "../../src/lantern/valley";
import { readGroundHeight } from "../../src/night/ground";
import { ShadeKind } from "../../src/night/shades";
import { pastLine } from "../pastLine";
import { openDeepNight } from "./nightScene";

//  A burnt camp's guard is its site's, not a Deep camp: the bench's
//  encounters count none, on the valley, where the guards' shared cell id
//  reads as a band-4 cell's middle.

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

it("counts no site's guard as a camp that stood or a shade that chases, whatever its band", async () => {
    const scene = await openDeepNight({ second: 600, map: "valley" });
    //  At the spawn, far from every Deep camp, so no other count moves.
    const [spawnX, , spawnZ] = valleySpawn.position;
    scene.join("ada", spawnX, spawnZ);
    scene.step(1);
    const before = readDeepEncounters(scene.world);
    const stood = [...before.stood];
    const chasing = before.chasing;
    //  A band-1 guard, which names no cell of the Deep.
    const authority = requireAuthority(scene.world);
    const at = pastLine(225, 20);
    const guard = spawnDeepShade(authority, {
        kind: ShadeKind.Shade,
        band: Band.First,
        cell: guardCell,
        at: { x: at.x, y: readGroundHeight(scene.world, at.x, at.z), z: at.z },
    });
    //  The counts are read once a tick, so read them a tick on, the guard
    //  set chasing after the step that would end a chase with no quarry.
    scene.step(1 / 60);
    const record = guard.get(DeepShadeTrait);
    if (!record) throw new Error("The guard holds no Deep shade.");
    setTrait(authority, guard, DeepShadeTrait, {
        ...record,
        state: DeepShadeState.Chasing,
    });
    const after = readDeepEncounters(scene.world);
    expect([...after.stood]).toEqual(stood);
    expect(after.chasing).toBe(chasing);
}, 300_000);
