import { expect } from "vitest";
import {
    addOrSetTrait,
    readPlayers,
    requireAuthority,
    setTrait,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { TownDoorTrait } from "../../src/farm/townDoorTrait";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    canTravelTo,
    MapTravelRefusal,
    readMapTravelRefusal,
} from "../../src/farm/signposts";
import { it, openFarm, type Farmyard } from "./farmyard";

//  The world map's boot takes the player to a map they have opened and
//  stood on, from anywhere, as a signpost does from beside it.

function setMaps(
    { farm }: Pick<Farmyard, "farm">,
    maps: { opened: FarmMap[]; visited: FarmMap[] },
) {
    const { world } = farm;
    const at = world.get(FarmMapTrait);
    if (!at) throw new Error("no map");
    setTrait(requireAuthority(world), world, FarmMapTrait, { ...at, ...maps });
}

it("admits a map opened and stood on, away from it, and names why it refuses the rest", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setMaps(yard, { opened: [FarmMap.Village], visited: [FarmMap.Farm] });

    expect(readMapTravelRefusal(world, FarmMap.Harbour)).toBe(
        MapTravelRefusal.Closed,
    );
    expect(readMapTravelRefusal(world, FarmMap.Village)).toBe(
        MapTravelRefusal.Unvisited,
    );
    expect(readMapTravelRefusal(world, FarmMap.Farm)).toBe(
        MapTravelRefusal.Here,
    );

    setMaps(yard, {
        opened: [FarmMap.Village],
        visited: [FarmMap.Farm, FarmMap.Village],
    });
    expect(canTravelTo(world, FarmMap.Village)).toBe(true);
    await yard.farm.unmount();
}, 60_000);

it("takes the player to the map the boot names, and refuses a second press while that trip is pending", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setMaps(yard, {
        opened: [FarmMap.Village, FarmMap.Harbour],
        visited: [FarmMap.Farm, FarmMap.Village, FarmMap.Harbour],
    });

    const boot = (to: FarmMap) =>
        writeCommand(requireAuthority(world), yard.player, {
            command: farmPlugin.commands.travelByMap,
            payload: { to },
        });
    boot(FarmMap.Village);
    boot(FarmMap.Harbour);
    stepSeconds(yard.farm, 0.05);

    expect(world.get(FarmMapTrait)).toMatchObject({
        requested: FarmMap.Village,
        from: FarmMap.Farm,
    });
    expect(readMapTravelRefusal(world, FarmMap.Harbour)).toBe(
        MapTravelRefusal.Pending,
    );
    await yard.farm.unmount();
}, 60_000);

it("refuses the boot while a load to town waits on its answer, as the farm stands still from Go", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setMaps(yard, {
        opened: [FarmMap.Village],
        visited: [FarmMap.Farm, FarmMap.Village],
    });
    const [player] = readPlayers(world);
    if (!player) throw new Error("no player");
    addOrSetTrait(requireAuthority(world), player, TownDoorTrait, {
        id: "door-out",
        asks: 1,
        unanswered: 1,
        isSettling: false,
        isUnsent: false,
    });

    expect(readMapTravelRefusal(world, FarmMap.Village)).toBe(
        MapTravelRefusal.Sending,
    );
    await yard.farm.unmount();
}, 60_000);
