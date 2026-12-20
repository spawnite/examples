// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    hoofGround1,
    hoofGround2,
    hoofGround3,
    hoofStone1,
    hoofStone2,
    hoofStone3,
} from "@spawnite/assets/sounds";
import { type Entity } from "@spawnite/engine";
import { beforeEach, expect, it, vi } from "vitest";
import { SurfaceMaterial } from "../../src/combat/worldDamage";
import { useHoofbeats } from "../../src/farm/hoofbeats";
import { hoofbeatMark } from "../../src/farm/horseSheets";
import { footstepMark } from "../../src/kits/diorama-village/strides";

//  The hook mounted with what it reads stood in: the marks its horse's
//  sprite raises, the ground under it, and the engine's one-shot.
const ride = vi.hoisted(() => ({
    ground: null as string | null,
    hear: null as ((raised: string) => void) | null,
    play: vi.fn(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => ride,
    useClipMark: (
        _entity: unknown,
        mark: string,
        heard: (reached: unknown) => void,
    ) => {
        ride.hear = (raised) => {
            if (raised === mark) heard({ mark });
        };
    },
    playSoundIfReady: ride.play,
}));
vi.mock("../../src/combat/views/groundMaterial", () => ({
    findGroundMaterial: () => ride.ground,
}));

const horse = {
    get: () => ({ position: { x: 3, y: 0, z: 4 } }),
} as unknown as Entity;

function Ridden() {
    useHoofbeats(horse);
    return null;
}

/** The files a hoof landing on `ground` draws from. */
async function land(ground: string | null) {
    ride.ground = ground;
    ride.play.mockClear();
    await act(async () => ride.hear?.(hoofbeatMark));
    expect(ride.play).toHaveBeenCalledTimes(1);
    //  Sorted, since the engine picks among the takes in any order.
    return [...(ride.play.mock.calls[0][0] as string[])].sort();
}

beforeEach(async () => {
    const renderer = await create(<Ridden />);
    return () => act(async () => renderer.unmount());
});

it("lands a hoof on stone with the stone's takes and anywhere else with the ground's", async () => {
    expect(await land(SurfaceMaterial.Stone)).toEqual(
        [hoofStone1, hoofStone2, hoofStone3].sort(),
    );
    for (const ground of [SurfaceMaterial.Dirt, SurfaceMaterial.Grass, null])
        expect(await land(ground), String(ground)).toEqual(
            [hoofGround1, hoofGround2, hoofGround3].sort(),
        );
});

it("plays nothing until a hoof lands, the farmer's own footstep included", async () => {
    ride.play.mockClear();
    await act(async () => ride.hear?.(footstepMark));
    expect(ride.play).not.toHaveBeenCalled();
});
