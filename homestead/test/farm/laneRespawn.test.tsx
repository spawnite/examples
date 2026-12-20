// @vitest-environment node
import { expect } from "vitest";
import {
    dealDamage,
    findCharacter,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { hayknotVariants } from "../../src/combat/hayknots";
import { clearArea, FarmArea, farmAreas } from "../../src/farm/areas";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { farmhouseDoorStand } from "../../src/farm/sleep";
import {
    counterSidePosition,
    Farm,
    spawnPosition,
} from "../../src/scenes/Farm";
import {
    it,
    loadFarmWorld,
    openFarm,
    openSavedFarm,
    readPosition,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";

/** The lane's east edge, past which the yard begins: a character west
 *  of it stands in the lane. */
const laneEdgeX = -11.8;

/** A spot in the lane, clear of its enemies. */
const inLane: [number, number, number] = [-19, 1.5, 1];

/** Takes the character's health to nothing, and returns where the
 *  player's character stands once the engine has brought it back. */
function dieAndReturn({ farm, character, player }: Farmyard) {
    dealDamage(requireAuthority(farm.world), character, { amount: 999 });
    stepSeconds(farm, 7);
    const back =
        findCharacter(farm.world, player) ??
        expect.unreachable("no character came back");
    return readPosition(back);
}

it("brings a player who arrived from the glade back in the lane while it is held", async ({
    scene,
}) => {
    const { world } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Farm,
        from: FarmMap.Glade,
    });
    const yard = await openFarm(scene, Farm, {
        world,
        heldFrom: FarmArea.Lane,
    });
    await standAt(yard, inLane);

    expect(dieAndReturn(yard).x).toBeLessThan(laneEdgeX);
}, 120_000);

it("brings a player back in the lane in a fight resumed from a save, while it is held", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Lane,
    });
    await standAt(first, inLane);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const resumed = await openSavedFarm(scene, record, Farm, {
        heldFrom: FarmArea.Lane,
    });
    expect(readPosition(resumed.character).x).toBeLessThan(laneEdgeX);

    expect(dieAndReturn(resumed).x).toBeLessThan(laneEdgeX);
}, 120_000);

it("brings a player who falls in the yard back in the lane, clear of the yard's enemies", async ({
    scene,
}) => {
    const yard = await openFarm(scene, Farm, { heldFrom: FarmArea.Yard });
    await standAt(yard, spawnPosition);

    expect(dieAndReturn(yard).x).toBeLessThan(laneEdgeX);
}, 120_000);

it("brings the player back at the farm's own start once the lane and the yard are clear", async ({
    scene,
}) => {
    const yard = await openFarm(scene, Farm, { heldFrom: FarmArea.Lane });
    await standAt(yard, inLane);
    for (const area of Object.values(FarmArea))
        clearArea(requireAuthority(yard.farm.world), yard.farm.world, area);
    stepSeconds(yard.farm, 0.2);

    const back = dieAndReturn(yard);

    //  The engine stands a respawn on the nearest free spot round it.
    expect(
        Math.hypot(back.x - spawnPosition[0], back.z - spawnPosition[2]),
    ).toBeLessThan(2);
}, 120_000);

/** Expects `at` before the farmhouse's door, where no enemy of the stall
 *  or the meadow notices a player. */
function expectAtDoor(at: { x: number; z: number }) {
    const [doorX, , doorZ] = farmhouseDoorStand;
    expect(Math.hypot(at.x - doorX, at.z - doorZ)).toBeLessThan(2);
    const noticeReach = Math.max(
        ...Object.values(hayknotVariants).map((kind) => kind.noticeReach),
    );
    for (const area of [FarmArea.Stall, FarmArea.Meadow])
        for (const { id, position } of farmAreas[area].enemies)
            expect(
                Math.hypot(at.x - position[0], at.z - position[2]),
                `${area} ${id}`,
            ).toBeGreaterThan(noticeReach);
}

it.for([FarmArea.Stall, FarmArea.Meadow])(
    "brings a player who falls while the %s is held back at the farmhouse's door",
    { timeout: 120_000 },
    async (heldFrom, { scene }) => {
        const yard = await openFarm(scene, Farm, { heldFrom });
        await standAt(yard, counterSidePosition);

        expectAtDoor(dieAndReturn(yard));
    },
);
