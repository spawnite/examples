// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect } from "vitest";
import { Views, WorldProvider } from "@spawnite/engine";
import { readWaypoint, setWaypoint } from "@spawnite/engine/core";
import { openViewWriter, type WritableWorld } from "@spawnite/engine/testing";
import { FarmMap } from "../../src/farm/maps";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import { WalkedWaypoint } from "../../src/farm/WalkedWaypoint";
import { readRoomPoint } from "../../src/maps/mineInsidePlaces";
import { it, openSavedFarm, openSavedHarbour } from "./farmyard";
import { openMine, openMouth, walkIn } from "./mineYard";

/** Where the pin stands once a player on `map` presses `area`'s card, that
 *  map's own where left out, at `x`, `z`. */
async function pressMap(
    world: WritableWorld,
    {
        map,
        area = map,
        x,
        z,
    }: { map: FarmMap; area?: FarmMap; x: number; z: number },
) {
    const view = render(
        <WorldProvider world={world}>
            <Views>
                <WalkedWaypoint map={map} />
            </Views>
        </WorldProvider>,
    );
    await act(async () =>
        setWaypoint(openViewWriter(world).writer, { area, x, z }),
    );
    const pin = readWaypoint(world);
    view.unmount();
    return pin ?? expect.unreachable("no pin");
}

it("leaves a pin on ground the player walks to, and brings one in the woods past the farm's ring or in its farmhouse to the nearest ground they reach", async ({
    scene,
}) => {
    const { farm } = await openSavedFarm(scene, null);
    const { world } = farm;
    const map = FarmMap.Farm;
    expect(await pressMap(world, { map, x: 4, z: 9 })).toMatchObject({
        x: 4,
        z: 9,
    });

    //  The ring's north side is the row of cells from z -18 to -17.
    const north = await pressMap(world, { map, x: 12, z: -25 });
    expect(north.z).toBeGreaterThan(-17);
    expect(north.z).toBeLessThan(-15.5);
    expect(north.x).toBeCloseTo(12, 0);

    //  The farmhouse's middle, 2.25 m from its nearest wall.
    const house = await pressMap(world, { map, x: -4, z: -9.5 });
    expect(Math.abs(house.z + 9.5)).toBeGreaterThan(2.25);

    //  Another map's pin waits for the player to stand there.
    expect(
        await pressMap(world, { map, area: FarmMap.Harbour, x: 0, z: 25 }),
    ).toMatchObject({ area: FarmMap.Harbour, x: 0, z: 25 });
    await farm.unmount();
}, 60_000);

it("brings a pin on the harbour's sea to the promenade", async ({ scene }) => {
    const { farm } = await openSavedHarbour(scene, null);
    //  The promenade ends at the seawall, the row of cells from z 12 to 13.
    const pin = await pressMap(farm.world, {
        map: FarmMap.Harbour,
        x: 6,
        z: 25,
    });
    expect(pin.z).toBeLessThan(12);
    expect(pin.z).toBeGreaterThan(10);
    expect(Math.abs(pin.x - 6)).toBeLessThan(2);
    await farm.unmount();
}, 60_000);

it("brings a pin just past the village's shut gate to the gate's near side, though its radius reaches over the line", async ({
    scene,
}) => {
    const { farm } = await openSavedFarm(scene, null);
    //  The gate's line crosses the road at z 15.
    const pin = await pressMap(farm.world, {
        map: FarmMap.Farm,
        x: 6,
        z: 15.5,
    });
    expect(pin.z).toBeLessThan(14.5);
    expect(pin.z).toBeGreaterThan(13);
    await farm.unmount();
}, 60_000);

it("brings a pin on the mine's rock to the floor of the room beside it, and leaves one on another room's floor", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.Main);
    const { farm } = await walkIn(scene, yard, MineDoor.Main);
    const { world } = farm;
    const map = FarmMap.MineInside;
    //  The rock north of the workings, whose floor starts on its row 1.
    const [, , floorZ] = readRoomPoint(MineRoom.Workings, [7, 1]);
    const rock = await pressMap(world, { map, x: 0, z: -8.2 });
    expect(Math.abs(rock.z - floorZ)).toBeLessThan(1);
    expect(Math.abs(rock.x)).toBeLessThan(1);

    const [x, , z] = readRoomPoint(MineRoom.Gallery, [6, 9]);
    expect(await pressMap(world, { map, x, z })).toMatchObject({ x, z });
    await farm.unmount();
}, 60_000);
