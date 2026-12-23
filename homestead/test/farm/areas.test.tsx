// @vitest-environment node
import { act } from "react";
import { Box3, Vector3 } from "three";
import { expect, onTestFinished } from "vitest";
import { characters } from "@spawnite/engine/characters";
import { countItem } from "@spawnite/engine/inventory";
import {
    dealDamage,
    DownedTrait,
    HealthTrait,
    holdInput,
    readTrait,
    requireAuthority,
    spawnCharacterBody,
    setTrait,
    stepSeconds,
    stepUntil,
    walkTo,
    type Entity,
} from "@spawnite/engine/core";
import { readHeldEvents, type Scene } from "@spawnite/engine/testing";
import {
    EnemyGroupClearedEvent,
    EnemyTrait,
    isEnemyGroupCleared,
    markEnemyFallen,
    markEnemyGroupCleared,
} from "../../src/combat/enemyGroups";
import {
    HayknotAct,
    HayknotTrait,
    hayknotTuning,
    HayknotVariant,
    hayknotVariants,
} from "../../src/combat/hayknots";
import {
    findGuideTarget,
    GuideStep,
    readGuideStep,
} from "../../src/farm/guide";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { findSaleLock, SaleLock } from "../../src/farm/book";
import { FarmItem } from "../../src/farm/items";
import { workshopPlaces } from "../../src/farm/requests";
import { FarmArea, farmAreas } from "../../src/farm/areas";
import { FarmMap, requireRoad, RoadGateTrait } from "../../src/farm/maps";
import { wakeMargin } from "../../src/farm/fights";
import { farmhouseDoorStand } from "../../src/farm/sleep";
import { isFarmHeld, PlotPartTrait, StallTrait } from "../../src/farm/plot";
import type { SavedLand } from "../../src/farm/save";
import { mill } from "../../src/farm/workshops";
import { counterPosition, keeperPosition } from "../../src/maps/farmPlaces";
import homesteadMap from "../../src/maps/homestead.json";
import { counterSidePosition, plotSidePosition } from "../../src/scenes/Farm";
import { Glade } from "../../src/scenes/Glade";
import { click } from "../combat/click";
import {
    findLandOwner,
    findNearest,
    give,
    giveHoe,
    it,
    loadFarmWorld,
    openFarm,
    openSavedFarm,
    press,
    readCoins,
    readPlot,
    readPosition,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";

const readEnemies = ({ farm }: Pick<Farmyard, "farm">, area = FarmArea.Lane) =>
    [...farm.world.query(EnemyTrait)].filter(
        (enemy) => enemy.get(EnemyTrait)?.group === area,
    );

/** Fells each of `area`'s enemies still standing, as the sword's last
 *  cut does, then lets the page draw what the clear opened. */
async function fellArea(yard: Farmyard, area = FarmArea.Lane) {
    const authority = requireAuthority(yard.farm.world);
    for (const enemy of readEnemies(yard, area))
        dealDamage(authority, enemy, { amount: 999 });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    stepSeconds(yard.farm, 0.1);
}

it("holds the lane as a player arrives: three snap peas and nothing else, and the guide asking to clear it", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, { heldFrom: FarmArea.Lane });
    const enemies = readEnemies(yard);

    const peas = enemies.filter(
        (enemy) => enemy.get(HayknotTrait)?.variant === HayknotVariant.SnapPea,
    );
    expect(peas).toHaveLength(3);
    expect(enemies).toHaveLength(3);
    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Lane)).toBe(false);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearLane);
}, 120_000);

it("counts each snap pea toward the lane, the lane held until the third fall", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, { heldFrom: FarmArea.Lane });
    const { world } = yard.farm;
    const enemies = readEnemies(yard);
    for (const [index, enemy] of enemies.entries()) {
        expect(isEnemyGroupCleared(world, FarmArea.Lane)).toBe(false);
        dealDamage(requireAuthority(world), enemy, { amount: 999 });
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);
        expect(readEnemies(yard)).toHaveLength(enemies.length - index - 1);
    }
    expect(isEnemyGroupCleared(world, FarmArea.Lane)).toBe(true);
}, 120_000);

it("clears the lane as its last enemy falls and moves the guide on to the yard", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, { heldFrom: FarmArea.Lane });

    await fellArea(yard);

    expect(
        readHeldEvents(yard.farm.world, EnemyGroupClearedEvent).map(
            (record) => record.group,
        ),
    ).toContain(FarmArea.Lane);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearYard);
}, 120_000);

it("keeps the lane cleared through a save and a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    await fellArea(first);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const reloaded = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });

    expect(isEnemyGroupCleared(reloaded.farm.world, FarmArea.Lane)).toBe(true);
    expect(readEnemies(reloaded)).toEqual([]);
}, 120_000);

it("clears the lane on a reload of a save whose roster had more enemies, where every one it holds now has fallen", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = first.farm;
    //  As a save from a roster with a monster more: each of today's lane
    //  enemies fell, and the group waited on the one more.
    for (const { id } of farmAreas[FarmArea.Lane].enemies)
        markEnemyFallen(requireAuthority(world), world, {
            group: FarmArea.Lane,
            id,
        });
    const record = readRecord(first.session);
    await first.farm.unmount();

    const reloaded = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });

    expect(isEnemyGroupCleared(reloaded.farm.world, FarmArea.Lane)).toBe(true);
}, 120_000);

it("keeps the snap peas fallen on a reload of a lane cleared when its woods enemy held it alone", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = first.farm;
    const authority = requireAuthority(world);
    markEnemyFallen(authority, world, { group: FarmArea.Lane, id: "woods" });
    markEnemyGroupCleared(authority, world, FarmArea.Lane);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const reloaded = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });

    expect(readEnemies(reloaded)).toEqual([]);
    expect(isEnemyGroupCleared(reloaded.farm.world, FarmArea.Lane)).toBe(true);
}, 120_000);

it("clears a lane saved partly cleared once the enemies still standing fall", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = first.farm;
    //  As a save from the roster whose path slot a hayknot held.
    markEnemyFallen(requireAuthority(world), world, {
        group: FarmArea.Lane,
        id: "path",
    });
    const record = readRecord(first.session);
    await first.farm.unmount();

    const reloaded = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });
    expect(readEnemies(reloaded)).toHaveLength(2);
    expect(isEnemyGroupCleared(reloaded.farm.world, FarmArea.Lane)).toBe(false);

    await fellArea(reloaded);

    expect(isEnemyGroupCleared(reloaded.farm.world, FarmArea.Lane)).toBe(true);
}, 120_000);

it("leaves the glade with no enemy", async ({ scene }) => {
    const glade = await scene(Glade, undefined, { name: FarmMap.Glade });
    stepSeconds(glade, 0.2);

    expect([...glade.world.query(EnemyTrait)]).toHaveLength(0);
}, 120_000);

it("holds the yard behind the lane: two enemies, the guide asking for them once the lane is clear, and the home plot shut", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, {
        heldFrom: FarmArea.Yard,
    });
    const { world } = yard.farm;

    const enemies = readEnemies(yard, FarmArea.Yard);
    expect(
        enemies.map((enemy) => [
            enemy.get(EnemyTrait)?.id,
            enemy.get(HayknotTrait)?.variant,
        ]),
    ).toEqual([
        ["road", HayknotVariant.Scarecrow],
        ["meadow", HayknotVariant.PurpleSnapPea],
    ]);
    for (const enemy of enemies) expect(readPosition(enemy).x).toBeLessThan(0);
    expect(readGuideStep(world)).toBe(GuideStep.ClearYard);
    expect(findGuideTarget(world)?.get(EnemyTrait)?.group).toBe(FarmArea.Yard);

    await standAt(yard, plotSidePosition);
    press(yard, findNearest(yard, PlotPartTrait) ?? yard.plot);
    expect(readPlot(yard).state).toBe("fallow");
}, 120_000);

it("keeps the yard held after its first enemy falls, through a save and a reload, the guide pointing at the second", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Yard,
    });
    const [felled, survivor] = readEnemies(first, FarmArea.Yard);
    const survivorId = survivor?.get(EnemyTrait)?.id;
    dealDamage(
        requireAuthority(first.farm.world),
        felled ?? expect.unreachable("the yard is empty"),
        { amount: 999 },
    );
    stepSeconds(first.farm, 0.1);
    await act(async () => undefined);
    const expectHeld = (yard: Farmyard) => {
        const { world } = yard.farm;
        expect(readEnemies(yard, FarmArea.Yard)).toHaveLength(1);
        expect(isFarmHeld(world)).toBe(true);
        expect(readGuideStep(world)).toBe(GuideStep.ClearYard);
        expect(findGuideTarget(world)?.get(EnemyTrait)?.id).toBe(survivorId);
    };
    expectHeld(first);
    const record = readRecord(first.session);
    await first.farm.unmount();

    expectHeld(
        await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Yard,
        }),
    );
}, 120_000);

it("moves the guide on to the stall as the yard's last enemy falls, the home plot shut while the stall and the meadow are held", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, {
        heldFrom: FarmArea.Yard,
    });

    await fellArea(yard, FarmArea.Yard);

    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Yard)).toBe(true);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearStall);
    expect(isFarmHeld(yard.farm.world)).toBe(true);
}, 120_000);

/** The glade's road before the farmhouse, two cells of dirt running east:
 *  its middle's z, the metres to either edge and the ends of a walk along
 *  it, the scarecrow between them. */
const gladeRoad = { z: -4, halfWidth: 1, west: -10.6, east: -4.6 };

it("lets a villager walk the glade's road past the yard's scarecrow, both ways", async ({
    scene,
}) => {
    const { farm } = await openFarm(scene, undefined, {
        heldFrom: FarmArea.Yard,
    });
    const authority = requireAuthority(farm.world);
    const { z, halfWidth, west, east } = gladeRoad;
    const villager = spawnCharacterBody(authority, {
        position: { x: west, y: 1.5, z },
        facing: 0,
    });
    stepSeconds(farm, 0.2);

    for (const x of [east, west]) {
        const label = `the walk to x ${x}`;
        const walk = walkTo(authority, new Vector3(x, 1, z), villager);
        expect(walk.partial, label).toBe(false);
        let strayed = 0;
        const isThere = () => {
            const at = readPosition(villager);
            strayed = Math.max(strayed, Math.abs(at.z - z));
            return Math.hypot(at.x - x, at.z - z) < 0.6;
        };
        stepUntil(farm, isThere, { maxSeconds: 10 });
        expect(strayed, label).toBeLessThan(halfWidth);
    }
}, 120_000);

/** A record of a farm whose areas from `heldFrom` on were never fought,
 *  its guide at `guide`, as one saved before enemies held them. */
async function writeFarmAt(
    scene: Scene,
    guide: GuideStep,
    heldFrom = FarmArea.Yard,
) {
    const first = await openSavedFarm(scene, null, undefined, { heldFrom });
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    owner.state = { ...(owner.state as SavedLand), guide };
    return record;
}

it.for([GuideStep.Sow, GuideStep.Harvest, GuideStep.Hire])(
    "loads a farm saved at %s with the yard cleared",
    { timeout: 120_000 },
    async (guide, { scene }) => {
        const record = await writeFarmAt(scene, guide);
        const { world } = loadFarmWorld(record);
        onTestFinished(() => world.destroy());
        //  Before the scene stands, so no enemy falls as the page opens.
        expect(isEnemyGroupCleared(world, FarmArea.Yard)).toBe(true);

        const yard = await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Lane,
        });

        expect(readEnemies(yard, FarmArea.Yard)).toEqual([]);
        expect(readGuideStep(yard.farm.world)).not.toBe(GuideStep.ClearYard);
    },
);

it("loads a farm saved at the lane with the yard held, which the guide asks for once the lane is clear", async ({
    scene,
}) => {
    const record = await writeFarmAt(scene, GuideStep.ClearLane);

    const yard = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });

    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Yard)).toBe(false);
    expect(readEnemies(yard, FarmArea.Yard)).toHaveLength(2);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearYard);
}, 120_000);

/** Stands before the stall's counter and presses it. */
async function pressStall(yard: Farmyard) {
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait) ?? yard.plot);
}

const openHeldStall = (scene: Scene) =>
    openFarm(scene, undefined, { heldFrom: FarmArea.Stall });

it("holds the stall behind the yard: two enemies, the guide asking for them once the yard is clear", async ({
    scene,
}) => {
    const yard = await openHeldStall(scene);
    const { world } = yard.farm;

    const enemies = readEnemies(yard, FarmArea.Stall);
    expect(
        enemies.map((enemy) => [
            enemy.get(EnemyTrait)?.id,
            enemy.get(HayknotTrait)?.variant,
        ]),
    ).toEqual([
        ["oaks", HayknotVariant.LongRail],
        ["pines", HayknotVariant.PurpleSnapPea],
    ]);
    expect(readGuideStep(world)).toBe(GuideStep.ClearStall);
    expect(findGuideTarget(world)?.get(EnemyTrait)?.group).toBe(FarmArea.Stall);
}, 120_000);

/** The dirt of the glade's road past the farmhouse, a box for each cell
 *  homestead.json lays in its three rows. The thin trail to the oaks
 *  leaves it by the row north of them. */
const gladeRoadCells = [-6, -5, -4].flatMap((z) => {
    const { cells } = homesteadMap;
    const row = cells[z + cells.length / 2] ?? expect.unreachable("no row");
    return row.split("").flatMap((cell, column) => {
        const x = column - row.length / 2;
        return cell === "d"
            ? [new Box3(new Vector3(x, 1, z), new Vector3(x + 1, 1, z + 1))]
            : [];
    });
});

it("stands the stall's enemies where no blow reaches the counter, its keeper or the road", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, { heldFrom: FarmArea.Yard });

    for (const enemy of readEnemies(yard, FarmArea.Stall)) {
        const id = enemy.get(EnemyTrait)?.id;
        const at = readPosition(enemy).clone().setY(1);
        const { variant } =
            enemy.get(HayknotTrait) ?? expect.unreachable("no state");
        const { reach } = hayknotVariants[variant];
        for (const spot of [counterPosition, keeperPosition])
            expect(at.distanceTo(new Vector3(...spot)), id).toBeGreaterThan(
                reach,
            );
        expect(
            Math.min(...gladeRoadCells.map((cell) => cell.distanceToPoint(at))),
            id,
        ).toBeGreaterThan(reach);
    }
}, 120_000);

it("buys nothing at the stall while any area is held, its own or the meadow, or the hoe stands, and the same wheat once it is taken", async ({
    scene,
}) => {
    const yard = await openHeldStall(scene);
    //  One sheaf beyond the mill's first grind, which the stall leaves.
    const sheaves = mill.input.count + 1;
    const expectHeld = async () => {
        await pressStall(yard);
        expect(countItem(yard.character, FarmItem.Wheat)).toBe(sheaves);
        expect(readCoins(yard)).toBe(0);
        expect(findSaleLock(yard.farm.world, FarmItem.Wheat)).toBe(
            SaleLock.Stall,
        );
        expect(findSaleLock(yard.farm.world, FarmItem.Stone)).toBeNull();
    };

    give(yard, { [FarmItem.Wheat]: sheaves });
    await expectHeld();
    await fellArea(yard, FarmArea.Stall);
    await expectHeld();

    await fellArea(yard, FarmArea.Meadow);
    await pressStall(yard);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(sheaves);
    expect(findSaleLock(yard.farm.world, FarmItem.Wheat)).toBe(SaleLock.Hoe);

    giveHoe(yard);
    await pressStall(yard);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(mill.input.count);
    expect(readCoins(yard)).toBeGreaterThan(0);
    expect(findSaleLock(yard.farm.world, FarmItem.Wheat)).toBeNull();
}, 120_000);

it("moves the guide on to the meadow as the stall's last enemy falls", async ({
    scene,
}) => {
    const yard = await openHeldStall(scene);

    await fellArea(yard, FarmArea.Stall);

    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Stall)).toBe(true);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearMeadow);
}, 120_000);

it("keeps the guide on the stall's enemies for a player whose coins came another way", async ({
    scene,
}) => {
    const yard = await openHeldStall(scene);

    give(yard, {}, 5);
    stepSeconds(yard.farm, 0.2);

    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.ClearStall);
}, 120_000);

it.for([FarmArea.Stall, FarmArea.Meadow])(
    "lets the keeper walk home from the stall while enemies hold the %s",
    { timeout: 120_000 },
    async (heldFrom, { scene }) => {
        const { farm } = await openFarm(scene, undefined, { heldFrom });
        const authority = requireAuthority(farm.world);
        const [x, y, z] = keeperPosition;
        const villager = spawnCharacterBody(authority, {
            position: { x: x - 1, y: y + 0.5, z },
            facing: 0,
        });
        const [roadX, roadY, roadZ] = requireRoad(
            FarmMap.Farm,
            FarmMap.Village,
        ).position;
        const walk = walkTo(
            authority,
            new Vector3(roadX, roadY, roadZ - 3),
            villager,
        );

        expect(walk.partial).toBe(false);
        stepUntil(farm, () => readPosition(villager).z > roadZ - 4, {
            maxSeconds: 20,
        });
    },
);

it.for([GuideStep.Sell, GuideStep.Hire])(
    "loads a farm saved at %s with the stall cleared",
    { timeout: 120_000 },
    async (guide, { scene }) => {
        const record = await writeFarmAt(scene, guide, FarmArea.Stall);
        const { world } = loadFarmWorld(record);
        onTestFinished(() => world.destroy());
        expect(isEnemyGroupCleared(world, FarmArea.Stall)).toBe(true);

        const yard = await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Lane,
        });

        expect(readEnemies(yard, FarmArea.Stall)).toEqual([]);
        expect(readGuideStep(yard.farm.world)).not.toBe(GuideStep.ClearStall);
    },
);

it.for([GuideStep.ClearLane, GuideStep.ClearYard])(
    "loads a farm saved at %s with the stall held",
    { timeout: 120_000 },
    async (guide, { scene }) => {
        const record = await writeFarmAt(scene, guide, FarmArea.Stall);

        const yard = await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Lane,
        });

        expect(readEnemies(yard, FarmArea.Stall)).toHaveLength(2);
    },
);

const openHeldMeadow = (scene: Scene) =>
    openFarm(scene, undefined, { heldFrom: FarmArea.Meadow });

/** The id of the enemy the guide points at. */
const readPointedAt = ({ farm }: Pick<Farmyard, "farm">) =>
    findGuideTarget(farm.world)?.get(EnemyTrait)?.id;

it("holds the meadow behind the stall: three enemies clear of the village's gate, the guide asking for them once the stall is clear", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);
    const { world } = yard.farm;

    const enemies = readEnemies(yard, FarmArea.Meadow);
    expect(
        Object.fromEntries(
            enemies.map((enemy) => [
                enemy.get(EnemyTrait)?.id,
                enemy.get(HayknotTrait)?.variant,
            ]),
        ),
    ).toEqual({
        path: HayknotVariant.SnapPea,
        lane: HayknotVariant.Scarecrow,
        mill: HayknotVariant.ScarecrowBoss,
    });
    //  The gate's wall is 0.3 m thick.
    const gate = world.queryFirst(RoadGateTrait);
    const { z: gateZ } = readPosition(gate ?? expect.unreachable("no gate"));
    for (const enemy of enemies)
        expect(
            gateZ - readPosition(enemy).z,
            `${enemy.get(EnemyTrait)?.id} stands outside the village's gate`,
        ).toBeGreaterThan(0.14 + hayknotTuning.radius);

    expect(readGuideStep(world)).toBe(GuideStep.ClearMeadow);
    expect(findGuideTarget(world)?.get(EnemyTrait)?.group).toBe(
        FarmArea.Meadow,
    );
}, 120_000);

//  Every other map's road onto the farm, and its signpost, open past the
//  village road, which stays shut until the farm's job runs, after every
//  area falls. So while an enemy stands, a player appears where the
//  glade's road comes in, as they arrive and at a fall while the lane or
//  the yard holds, and at the farmhouse's door, at a fall once both are
//  clear and at a wake. A load inside an enemy's wake, the farm's start
//  included, stands the player where a fall would bring them back, as
//  loadClear.test.tsx shows.
/** Where a player appears on the farm while an enemy stands, and the
 *  areas that can hold it then. */
const farmArrivals = [
    {
        name: "the glade road's end",
        at: requireRoad(FarmMap.Farm, FarmMap.Glade).end.position,
        areas: Object.values(FarmArea),
    },
    {
        name: "the farmhouse door",
        at: farmhouseDoorStand,
        areas: Object.values(FarmArea),
    },
];

//  A spot picked by hand that wakes at a player appearing near it: a wake
//  at the farmhouse door, where the sleeper slept, while the yard holds.
//  It stays listed until its spot or the door moves.
/** The enemies the rule below reports rather than moves, by where the
 *  player appears, area and id. */
const pickedInReach = ["the farmhouse door: yard road"];

it("stands no enemy where it wakes at a player appearing on the farm, but the picked spots it reports", () => {
    const tooNear = farmArrivals.flatMap(({ name, at, areas }) =>
        areas.flatMap((area) =>
            farmAreas[area].enemies.flatMap(({ id, kind, position }) => {
                const { noticeReach, reach } = hayknotVariants[kind];
                const wake = Math.max(noticeReach, reach) + wakeMargin;
                const distance = Math.hypot(
                    position[0] - at[0],
                    position[2] - at[2],
                );
                return distance < wake ? [`${name}: ${area} ${id}`] : [];
            }),
        ),
    );

    expect(tooNear).toEqual(pickedInReach);
});

it("stands the yard's purple pea and the meadow's first two enemies on their picked spots", () => {
    const readSpot = (area: FarmArea, id: string) =>
        farmAreas[area].enemies.find((enemy) => enemy.id === id)?.position;
    expect(readSpot(FarmArea.Yard, "meadow")).toEqual([-5.7, 1, 13]);
    expect(readSpot(FarmArea.Meadow, "path")).toEqual([3.9, 1, 10.4]);
    expect(readSpot(FarmArea.Meadow, "lane")).toEqual([5.8, 1, 14.4]);
});

it("winds each of the meadow's enemies up at a player beside it, the pea down an open line", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);
    const { world } = yard.farm;
    //  An enemy strikes only at a player who holds the sword.
    setTrait(requireAuthority(world), world, SwordCraftedTrait, { crafts: 1 });
    for (const enemy of readEnemies(yard, FarmArea.Meadow)) {
        const { x, z } = readPosition(enemy);
        await standAt(yard, [x, 1.5, z - 1.8]);
        const readKnot = () =>
            enemy.get(HayknotTrait) ?? expect.unreachable("no state");
        const { tells, variant } = readKnot();
        stepUntil(yard.farm, () => readKnot().tells > tells, { maxSeconds: 5 });
        if (variant === HayknotVariant.SnapPea)
            expect(readKnot().reach).toBeGreaterThan(3);
    }
}, 120_000);

/** Fights `enemy` as a player does, by walking and clicking alone: out of
 *  a circle while it winds up, back in to cut, and straight in at a pea.
 *  Gives up after `maxSeconds`; the lowest the player's health went, and
 *  the slams it made. */
function fight(yard: Farmyard, enemy: Entity, maxSeconds: number) {
    const { farm, character } = yard;
    const { variant } =
        enemy.get(HayknotTrait) ?? expect.unreachable("no state");
    const { reach, shot } = hayknotVariants[variant];
    const { x, z } = readPosition(enemy);
    let lowest = Infinity;
    let slams = 0;
    let wasWindingUp = false;
    for (let seconds = 0; seconds < maxSeconds; seconds += 0.1) {
        const knot = enemy.get(HayknotTrait);
        if (!knot || enemy.has(DownedTrait)) break;
        const at = readPosition(character);
        const far = Math.hypot(x - at.x, z - at.z);
        const way = { x: (x - at.x) / far, z: (z - at.z) / far };
        const isWindingUp =
            !shot &&
            (knot.act === HayknotAct.Tell || knot.act === HayknotAct.Lash);
        if (wasWindingUp && !isWindingUp) slams += 1;
        wasWindingUp = isWindingUp;
        const pace = isWindingUp ? (far < reach + 0.6 ? -1 : 0) : 1;
        if (!isWindingUp && far < 1.3) {
            holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
            click(farm, way);
        } else
            //  The stick's y runs up the screen, against z.
            holdInput(farm, characters.inputs.move, {
                x: way.x * pace,
                y: -way.z * pace,
            });
        stepSeconds(farm, 0.1);
        lowest = Math.min(
            lowest,
            readTrait(character, HealthTrait)?.current ?? 0,
        );
    }
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
    return { lowest, slams };
}

it("lets a player with the wooden sword beat the boss on the farm, and clears the meadow only then", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    const findEnemy = (id: string) =>
        readEnemies(yard, FarmArea.Meadow).find(
            (enemy) => enemy.get(EnemyTrait)?.id === id,
        ) ?? expect.unreachable(`no enemy ${id}`);
    for (const id of ["path", "lane"])
        dealDamage(authority, findEnemy(id), { amount: 999 });
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    expect(isEnemyGroupCleared(world, FarmArea.Meadow)).toBe(false);

    const { x, z } = readPosition(findEnemy("mill"));
    await standAt(yard, [x - 5, 1.5, z]);
    const { lowest, slams } = fight(yard, findEnemy("mill"), 60);
    await act(async () => undefined);
    stepSeconds(yard.farm, 0.5);

    expect(slams).toBeGreaterThan(0);
    expect(lowest).toBeGreaterThan(0);
    expect(isEnemyGroupCleared(world, FarmArea.Meadow)).toBe(true);
    expect(readGuideStep(world)).toBe(GuideStep.TakeHoe);
}, 120_000);

it("points the guide at the enemy before the mill last, though it stands nearest", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);
    const boss = readEnemies(yard, FarmArea.Meadow).find(
        (enemy) => enemy.get(EnemyTrait)?.id === "mill",
    );
    const { x, z } = readPosition(boss ?? expect.unreachable("no boss"));
    await standAt(yard, [x, 1.5, z - 3]);

    const pointedAt: (string | undefined)[] = [];
    for (let fallen = 0; fallen < 3; fallen += 1) {
        const id = readPointedAt(yard);
        pointedAt.push(id);
        const enemy = readEnemies(yard, FarmArea.Meadow).find(
            (one) => one.get(EnemyTrait)?.id === id,
        );
        dealDamage(
            requireAuthority(yard.farm.world),
            enemy ?? expect.unreachable("the guide points at no enemy"),
            { amount: 999 },
        );
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);
    }

    expect(new Set(pointedAt).size).toBe(3);
    expect(pointedAt.at(-1)).toBe("mill");
}, 120_000);

it("keeps the meadow held while any of its enemies stands, the one before the mill felled first", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);

    for (const id of ["mill", "path", "lane"]) {
        expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Meadow), id).toBe(
            false,
        );
        const enemy = readEnemies(yard, FarmArea.Meadow).find(
            (one) => one.get(EnemyTrait)?.id === id,
        );
        dealDamage(
            requireAuthority(yard.farm.world),
            enemy ?? expect.unreachable(`no enemy ${id}`),
            { amount: 999 },
        );
        stepSeconds(yard.farm, 0.5);
        await act(async () => undefined);
    }

    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Meadow)).toBe(true);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TakeHoe);
}, 120_000);

it("moves the guide on to the hoe as the meadow's last enemy falls on a farm whose farming has not begun", async ({
    scene,
}) => {
    const yard = await openHeldMeadow(scene);

    await fellArea(yard, FarmArea.Meadow);

    expect(isEnemyGroupCleared(yard.farm.world, FarmArea.Meadow)).toBe(true);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TakeHoe);
}, 120_000);

it.for([GuideStep.BuildMill, GuideStep.Hire])(
    "loads a farm saved at %s with the meadow cleared",
    { timeout: 120_000 },
    async (guide, { scene }) => {
        const record = await writeFarmAt(scene, guide, FarmArea.Meadow);
        const { world } = loadFarmWorld(record);
        onTestFinished(() => world.destroy());
        expect(isEnemyGroupCleared(world, FarmArea.Meadow)).toBe(true);

        const yard = await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Lane,
        });

        expect(readEnemies(yard, FarmArea.Meadow)).toEqual([]);
        expect(readGuideStep(yard.farm.world)).not.toBe(GuideStep.ClearMeadow);
    },
);

it.for([GuideStep.ClearYard, GuideStep.ClearStall])(
    "loads a farm saved at %s with the meadow held",
    { timeout: 120_000 },
    async (guide, { scene }) => {
        const record = await writeFarmAt(scene, guide, FarmArea.Meadow);

        const yard = await openSavedFarm(scene, record, undefined, {
            heldFrom: FarmArea.Lane,
        });

        expect(readEnemies(yard, FarmArea.Meadow)).toHaveLength(3);
    },
);

it.for([1, mill.buildStages])(
    "loads a farm whose mill stands at stage %i with the meadow cleared, whatever its step",
    { timeout: 120_000 },
    async (stage, { scene }) => {
        const record = await writeFarmAt(
            scene,
            GuideStep.ClearStall,
            FarmArea.Meadow,
        );
        const owner = findLandOwner(record) ?? expect.unreachable("no land");
        const land = owner.state as SavedLand;
        const farm = land.maps[FarmMap.Farm] ?? expect.unreachable("no farm");
        const place = workshopPlaces[mill.name]?.at;
        owner.state = {
            ...land,
            maps: {
                ...land.maps,
                [FarmMap.Farm]: {
                    ...farm,
                    workshops: farm.workshops.map((workshop) =>
                        workshop.at === place
                            ? {
                                  ...workshop,
                                  stage,
                                  state:
                                      stage === mill.buildStages
                                          ? ("idle" as const)
                                          : ("unbuilt" as const),
                              }
                            : workshop,
                    ),
                },
            },
        };

        const { world } = loadFarmWorld(record);
        onTestFinished(() => world.destroy());

        expect(isEnemyGroupCleared(world, FarmArea.Meadow)).toBe(true);
    },
);
