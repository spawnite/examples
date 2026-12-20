// @vitest-environment node
import { expect } from "vitest";
import type { Position } from "@spawnite/engine";
import {
    characterInputs,
    OneShotClipTrait,
    PathTrait,
    readGameSeconds,
    requireAuthority,
    holdInput,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    stepUntil,
    teleport,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { countItem, countItemSpace } from "@spawnite/engine/inventory";
import { pressInteract, readHeldEvents } from "@spawnite/engine/testing";
import { Object3D, Vector3 } from "three";
import {
    GatherableDepletedEvent,
    GatherableHitEvent,
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
    measureNotch,
    measureStumpTop,
    poseFallingTrunk,
    swingBeats,
} from "../../src/kits/diorama-village";
import {
    farmGatherables,
    gatherableSpots,
    treeSeedDrop,
} from "../../src/farm/gathering";
import { farmerSpeeds } from "../../src/farm/farmer";
import { FarmMap } from "../../src/farm/maps";
import { farmCameraPitch } from "../../src/farm/prompt";
import harbourMap from "../../src/maps/harbour.json";
import { harbourMeadowTrees } from "../../src/maps/harbourPlaces";
import homesteadMap from "../../src/maps/homestead.json";
import { farmBagSlots } from "../../src/farm/FarmScene";
import { FarmItem } from "../../src/farm/items";
import {
    expectWaitBegun,
    closeSaveFor,
    findSavedLand,
    give,
    it,
    openFarm,
    openSavedFarm,
    openSavedHarbour,
    press,
    readPosition,
    readRecord,
    readSwingStand,
    requireGatherable,
    standAt,
    type Farmyard,
} from "./farmyard";

const tree = farmGatherables[GatherableKind.Tree];
const boulder = farmGatherables[GatherableKind.Boulder];

/** Seconds between two swings: a player's pace, a press as the last
 *  swing ends, since a press during one is dropped. */
const swingSeconds = swingBeats.swingSeconds + 0.05;

/** Stands where the farmer swings at `gatherable` with no walk first,
 *  and swings at it `times`. */
async function swing(
    yard: Pick<Farmyard, "farm" | "character">,
    gatherable: Entity,
    times = 1,
) {
    await standAt(yard, readSwingStand(gatherable));
    for (let index = 0; index < times; index += 1) {
        if (index > 0) stepSeconds(yard.farm, swingSeconds);
        press(yard, gatherable);
    }
}

const readState = (gatherable: Entity) => GatherableMachine.read(gatherable);

it("takes a swing short of the last off the tree's swings, the bag unchanged", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);

    await swing(yard, oak);

    expect(readState(oak)).toMatchObject({
        value: "whole",
        context: { hits: 1 },
    });
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    expect(readHeldEvents(yard.farm.world, GatherableHitEvent)).toContainEqual({
        by: yard.character,
        hits: 1,
        hitsLeft: tree.hits - 1,
    });
}, 30_000);

it("swings the farmer's own chop at a tree and mine at a boulder, the trunk's notch growing each swing until the last goes through", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const rock = requireGatherable(yard, GatherableKind.Boulder);
    const notches = [];
    for (let swung = 1; swung <= tree.hits; swung += 1) {
        await swing(yard, oak);
        expect(yard.character.get(OneShotClipTrait)?.name).toBe("chop");
        notches.push(measureNotch(swung / tree.hits));
        stepSeconds(yard.farm, swingSeconds);
    }
    for (let index = 1; index < notches.length; index += 1) {
        expect(notches[index].arc).toBeGreaterThan(notches[index - 1].arc);
        expect(notches[index].height).toBeGreaterThan(
            notches[index - 1].height,
        );
    }
    expect(notches.map(({ isThrough }) => isThrough)).toEqual([
        ...Array.from({ length: tree.hits - 1 }, () => false),
        true,
    ]);
    expect(readState(oak).value).toBe("depleted");

    await swing(yard, rock);
    expect(yard.character.get(OneShotClipTrait)?.name).toBe("mine");
}, 30_000);

/** Metres the farmer may move in one tick at the run speed, with room
 *  to spare: a move past it changed place in one frame. */
const tickMetres = 0.2;

/** Seconds the longest walk to a trunk's side may take. */
const longestLineUpSeconds = 1;

/** Seconds a line-up waits on its walk before it stops the walk and
 *  swings only within reach, as the kit's gatherable sets it. */
const lineUpWaitSeconds = 1.5;

/** Metres the farmer is moved from the trunk mid-walk: twice what the run
 *  covers in a line-up's wait, so the walk back is still short of reach
 *  when the wait ends. */
const movedAwayMetres = 2 * farmerSpeeds.run * lineUpWaitSeconds;

/** Presses `gatherable` and steps until its swing lands: the seconds that
 *  took and the farthest the farmer moved in one tick on the way. */
function pressUntilSwing(
    yard: Pick<Farmyard, "farm" | "character">,
    gatherable: Entity,
) {
    const { hits } = readState(gatherable).context;
    const startSeconds = readGameSeconds(yard.farm.world);
    const last = readPosition(yard.character).clone();
    let farthest = 0;
    pressInteract(yard.farm.world, yard.character, gatherable);
    stepUntil(
        yard.farm,
        () => {
            const at = readPosition(yard.character);
            farthest = Math.max(farthest, at.distanceTo(last));
            last.copy(at);
            return readState(gatherable).context.hits !== hits;
        },
        { maxSeconds: 3 },
    );
    return {
        seconds: readGameSeconds(yard.farm.world) - startSeconds,
        farthest,
    };
}

it("walks a farmer who chops from before or behind a trunk to its side, and swings on arrival", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);
    const starts: Position[] = [
        [x + 0.3, y + 0.5, z + 1.5],
        [x, y + 0.5, z - 1.5],
    ];
    for (const start of starts) {
        await standAt(yard, start);
        const { seconds, farthest } = pressUntilSwing(yard, oak);
        const { x: atX, z: atZ } = readPosition(yard.character);
        expect(farthest).toBeLessThan(tickMetres);
        expect(seconds).toBeGreaterThan(0.1);
        expect(seconds).toBeLessThan(longestLineUpSeconds);
        expect(Math.abs(atX - x)).toBeCloseTo(1, 0);
        //  A walk ends within the farmer's body radius of its point.
        expect(Math.abs(atZ - z)).toBeLessThan(0.5);
        stepSeconds(yard.farm, swingSeconds);
    }
}, 30_000);

it("swings where a farmer stands at a trunk's side, with no walk", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x - 1.1, y + 0.5, z + 0.2]);
    const before = readPosition(yard.character).clone();
    press(yard, oak);

    expect(readState(oak).context.hits).toBe(1);
    expect(readPosition(yard.character).distanceTo(before)).toBeLessThan(
        tickMetres,
    );
}, 30_000);

it("drops the swing when the farmer moves during the walk to a trunk's side", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    holdInput(yard.farm, characterInputs.move, { x: 0, y: -1 });
    stepSeconds(yard.farm, 0.3);
    holdInput(yard.farm, characterInputs.move, { x: 0, y: 0 });
    stepSeconds(yard.farm, longestLineUpSeconds + 0.5);

    expect(readState(oak).context.hits).toBe(0);
    await standAt(yard, [x, y + 0.5, z + 1.5]);
    pressUntilSwing(yard, oak);
    expect(readState(oak).context.hits).toBe(1);
}, 30_000);

it("swings where a farmer stands who chops while steering, and lands one swing for two presses on the walk", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    holdInput(yard.farm, characterInputs.move, { x: 1, y: 0 });
    const steered = pressUntilSwing(yard, oak);
    holdInput(yard.farm, characterInputs.move, { x: 0, y: 0 });
    expect(steered.seconds).toBeLessThan(0.1);
    expect(steered.farthest).toBeLessThan(tickMetres);

    stepSeconds(yard.farm, swingSeconds);
    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    press(yard, oak);
    stepSeconds(yard.farm, longestLineUpSeconds + swingSeconds);
    expect(readState(oak).context.hits).toBe(2);
}, 30_000);

it("swings where a farmer stands before a trunk whose sides no short walk reaches, with no teleport", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    //  The stand's middle oak, with a boulder 0.9 m past each side.
    const [middleX, , middleZ] = gatherableSpots[2].position;
    const oak = [...yard.farm.world.query(GatherableTrait)].find((entity) => {
        const at = readPosition(entity);
        return at.x === middleX && at.z === middleZ;
    });
    if (!oak) return expect.unreachable("the stand has no middle oak");
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    const { seconds, farthest } = pressUntilSwing(yard, oak);

    expect(seconds).toBeLessThan(0.1);
    expect(farthest).toBeLessThan(tickMetres);
}, 30_000);

it("drops the swing when a stop ends the walk to a trunk's side short, and walks again on the next press", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    stepSeconds(yard.farm, 0.1);
    //  A second click on the oak in its reach stops the walk, then presses.
    setTrait(requireAuthority(yard.farm.world), yard.character, PathTrait, {
        corners: [],
    });
    stepSeconds(yard.farm, 0.1);
    expect(readState(oak).context.hits).toBe(0);

    pressUntilSwing(yard, oak);
    const { x: atX } = readPosition(yard.character);
    expect(readState(oak).context.hits).toBe(1);
    expect(Math.abs(atX - x)).toBeCloseTo(1, 0);
}, 30_000);

it("lands no swing from out of reach when the farmer is moved away during the walk", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    stepSeconds(yard.farm, 0.1);
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x, y: y + 0.5, z: z + movedAwayMetres },
    });
    stepSeconds(yard.farm, lineUpWaitSeconds + 0.5);

    expect(readState(oak).context.hits).toBe(0);
    expect(yard.character.get(PathTrait)?.corners).toHaveLength(0);
}, 30_000);

/** Sends the stop a click in an Interact's reach sends ahead of its
 *  press, as the player's page does. */
function sendStop(yard: Pick<Farmyard, "farm" | "character" | "player">) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: characters.commands.stop,
        payload: {},
        entity: yard.character,
    });
}

/** Where the farmer stands off `gatherable`, and how far from the side
 *  point 1 m west of its trunk. */
function readOffset(yard: Pick<Farmyard, "character">, gatherable: Entity) {
    const at = readPosition(yard.character);
    const trunk = readPosition(gatherable);
    const [x, z] = [at.x - trunk.x, at.z - trunk.z];
    return {
        share: Math.abs(z) / Math.hypot(x, z),
        toSide: Math.hypot(x + 1, z),
    };
}

it.for([
    { repeat: "early, before the trunk", isLate: false },
    { repeat: "late, beside the trunk and short of the side", isLate: true },
])(
    "walks on to the side and lands one swing there for a click repeated $repeat",
    { timeout: 30_000 },
    async ({ isLate }, { scene }) => {
        const yard = await openFarm(scene);
        const oak = requireGatherable(yard, GatherableKind.Tree);
        const { x, y, z } = readPosition(oak);
        const { world } = yard.farm;

        await standAt(yard, [x, y + 0.5, z + 1.5]);
        pressInteract(world, yard.character, oak, { clicked: true });
        stepUntil(
            yard.farm,
            () => {
                const { share, toSide } = readOffset(yard, oak);
                return isLate
                    ? share < 0.58 && toSide > 0.5
                    : toSide < 1.7 && share > 0.8;
            },
            { maxSeconds: 2 },
        );
        sendStop(yard);
        pressInteract(world, yard.character, oak, { clicked: true });
        stepSeconds(yard.farm, 0.05);
        expect(readState(oak).context.hits).toBe(0);

        stepUntil(yard.farm, () => readState(oak).context.hits > 0, {
            maxSeconds: 2,
        });
        expect(readOffset(yard, oak).toSide).toBeLessThan(0.5);
        stepSeconds(yard.farm, swingSeconds + longestLineUpSeconds);
        expect(readState(oak).context.hits).toBe(1);
    },
);

it("drops the swing for the engine's stop command with no press beside it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    stepSeconds(yard.farm, 0.1);
    sendStop(yard);
    stepSeconds(yard.farm, longestLineUpSeconds + 1);

    expect(readState(oak).context.hits).toBe(0);
}, 30_000);

it("lands no swing from above the trunk's side when the farmer is lifted out of reach during the walk", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    press(yard, oak);
    stepSeconds(yard.farm, 0.1);
    //  Over the side, too high for the oak's reach until its wait is out.
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x: x - 1, y: y + 30, z },
    });
    stepSeconds(yard.farm, longestLineUpSeconds + 1);

    expect(readState(oak).context.hits).toBe(0);
    expect(yard.character.get(PathTrait)?.corners).toHaveLength(0);
}, 30_000);

it("walks nowhere for a press whose swing the bag has no room for", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);
    give(yard, { [FarmItem.Stone]: 999 * farmBagSlots });
    setTrait(requireAuthority(yard.farm.world), oak, GatherableTrait, {
        hits: tree.hits - 1,
    });

    await standAt(yard, [x, y + 0.5, z + 1.5]);
    const before = readPosition(yard.character).clone();
    press(yard, oak);
    stepSeconds(yard.farm, longestLineUpSeconds);

    expect(readState(oak).context.hits).toBe(tree.hits - 1);
    expect(readPosition(yard.character).distanceTo(before)).toBeLessThan(
        tickMetres,
    );
}, 30_000);

it("drops a press while the farmer's swing plays, so each swing that lands shows its strike", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const rock = requireGatherable(yard, GatherableKind.Boulder);

    await swing(yard, oak);
    stepSeconds(yard.farm, 0.1);
    press(yard, oak);
    press(yard, rock);
    expect(readState(oak).context.hits).toBe(1);
    expect(readState(rock).context.hits).toBe(0);

    stepSeconds(yard.farm, swingBeats.swingSeconds);
    press(yard, oak);
    expect(readState(oak).context.hits).toBe(2);
}, 30_000);

it("fells the tree on its last swing into the yield's wood in the bag", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);

    await swing(yard, oak, tree.hits);

    const wood = countItem(yard.character, FarmItem.Wood);
    expect(wood).toBeGreaterThanOrEqual(tree.gives.min);
    expect(wood).toBeLessThanOrEqual(tree.gives.max);
    expect(readState(oak)).toMatchObject({
        value: "depleted",
        context: { hits: 0 },
    });
    expect(
        readHeldEvents(yard.farm.world, GatherableDepletedEvent),
    ).toContainEqual({
        by: yard.character,
        item: FarmItem.Wood,
        count: wood,
        dropped: expect.any(String),
        reward: null,
    });
    //  A swing at its stump lands nothing.
    stepSeconds(yard.farm, swingSeconds);
    press(yard, oak);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(wood);
}, 30_000);

it("leaves the tree standing on its last swing while the bag has no room for its wood", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    //  Every slot of the bag full of stone, so no wood fits.
    give(yard, { [FarmItem.Stone]: 999 * farmBagSlots });
    expect(countItemSpace(yard.character, FarmItem.Wood)).toBe(0);

    await swing(yard, oak, tree.hits);

    expect(readState(oak)).toMatchObject({
        value: "whole",
        context: { hits: tree.hits - 1 },
    });
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    expect(readHeldEvents(yard.farm.world, GatherableDepletedEvent)).toEqual(
        [],
    );
}, 30_000);

it("splits the boulder on its last swing, then regrows it whole after its waits", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const rock = requireGatherable(yard, GatherableKind.Boulder);

    await swing(yard, rock, boulder.hits);
    const stone = countItem(yard.character, FarmItem.Stone);
    expect(stone).toBeGreaterThanOrEqual(boulder.gives.min);
    expect(stone).toBeLessThanOrEqual(boulder.gives.max);

    const { world } = yard.farm;
    for (const [stage, seconds, next] of [
        ["depleted", boulder.depletedSeconds, "regrowing"],
        ["regrowing", boulder.regrowSeconds, "whole"],
    ] as const) {
        expect(readState(rock).value).toBe(stage);
        //  Each wait starts at its entry, then runs on to a fifth of a
        //  second short of its seconds, and the steps cross its end.
        expectWaitBegun(
            yard,
            rock.get(GatherableTrait)?.waitStartAtSeconds ?? null,
        );
        setTrait(requireAuthority(world), rock, GatherableTrait, {
            waitStartAtSeconds: readGameSeconds(world) - seconds + 0.2,
        });
        stepSeconds(yard.farm, 0.1);
        expect(readState(rock).value).toBe(stage);
        stepSeconds(yard.farm, 0.15);
        expect(readState(rock).value).toBe(next);
    }
    expect(readState(rock)).toMatchObject({
        value: "whole",
        context: { hits: 0 },
    });
}, 20_000);

it("keeps a regrow's seconds through a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await swing(
        first,
        requireGatherable(first, GatherableKind.Boulder),
        boulder.hits,
    );
    stepSeconds(first.farm, 20);
    const kept = readState(requireGatherable(first, GatherableKind.Boulder));
    expect(kept.value).toBe("depleted");

    const next = await openSavedFarm(scene, readRecord(first.session));

    const rock = readState(requireGatherable(next, GatherableKind.Boulder));
    expect(rock.value).toBe("depleted");
    //  The seconds the test took between the read and the load, and the
    //  next farm's own first steps, under a few seconds, wait on top.
    expect(rock.waitedSeconds).toBeGreaterThanOrEqual(
        kept.waitedSeconds ?? Infinity,
    );
    expect(rock.waitedSeconds).toBeLessThan((kept.waitedSeconds ?? 0) + 5);
}, 60_000);

it("brings a source back whole when the game stood closed past its waits", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await swing(
        first,
        requireGatherable(first, GatherableKind.Tree),
        tree.hits,
    );
    const record = readRecord(first.session);
    //  The game closed a stump's and a sapling's seconds ago, and a
    //  minute more.
    closeSaveFor(record, tree.depletedSeconds + tree.regrowSeconds + 60);

    const next = await openSavedFarm(scene, record);

    expect(
        readState(requireGatherable(next, GatherableKind.Tree)),
    ).toMatchObject({
        value: "whole",
        context: { hits: 0 },
    });
}, 60_000);

it("carries a stump closed past its wait into a sapling's regrow", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await swing(
        first,
        requireGatherable(first, GatherableKind.Tree),
        tree.hits,
    );
    //  By day, so the load's moved clock lands before bedtime and runs no
    //  night on to the wake.
    setTimeOfDay(requireAuthority(first.farm.world), 9);
    stepSeconds(first.farm, 0.1);
    const record = readRecord(first.session);
    closeSaveFor(record, tree.depletedSeconds + 30);

    const next = await openSavedFarm(scene, record);

    const oak = readState(requireGatherable(next, GatherableKind.Tree));
    expect(oak.value).toBe("regrowing");
    expect(oak.waitedSeconds).toBeGreaterThanOrEqual(30);
    expect(oak.waitedSeconds).toBeLessThan(35);
}, 60_000);

it("keeps a tree's swings taken through a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await swing(first, requireGatherable(first, GatherableKind.Tree), 2);

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(
        readState(requireGatherable(next, GatherableKind.Tree)),
    ).toMatchObject({
        value: "whole",
        context: { hits: 2 },
    });
}, 60_000);

it("stands the harbour meadow's oaks with the farm's tree rules, and keeps one felled through a save and a load", async ({
    scene,
}) => {
    const harbour = await openSavedHarbour(scene, null);
    const oaks = [...harbour.farm.world.query(GatherableTrait)];
    const readSpot = (oak: Entity) => {
        const { x, z } = readPosition(oak);
        return [Number(x.toFixed(2)), Number(z.toFixed(2))];
    };
    expect(new Set(oaks.map((oak) => readSpot(oak).join()))).toEqual(
        new Set(
            harbourMeadowTrees.map(({ position: [x, , z] }) => `${x},${z}`),
        ),
    );
    //  The meadow's three oaks, the farm stand's count.
    expect(oaks).toHaveLength(3);
    for (const oak of oaks)
        expect(oak.get(GatherableTrait)).toMatchObject({
            kind: GatherableKind.Tree,
            hitsToDeplete: tree.hits,
            item: tree.gives.item,
            min: tree.gives.min,
            max: tree.gives.max,
            depletedSeconds: tree.depletedSeconds,
            regrowSeconds: tree.regrowSeconds,
            dropItem: treeSeedDrop.item,
        });

    const [oak] = oaks;
    if (!oak) throw new Error("no oak on the harbour's meadow");
    await swing(harbour, oak, tree.hits);
    expect(countItem(harbour.character, FarmItem.Wood)).toBeGreaterThanOrEqual(
        tree.gives.min,
    );
    const felledAt = readSpot(oak);
    const record = readRecord(harbour.session);
    await harbour.farm.unmount();

    const loaded = await openSavedHarbour(scene, record);
    const findOak = (yard: Pick<Farmyard, "farm">) =>
        [...yard.farm.world.query(GatherableTrait)].find(
            (entity) => readSpot(entity).join() === felledAt.join(),
        ) ?? expect.unreachable("the felled oak's spot is gone");
    expect(readState(findOak(loaded)).value).toBe("depleted");
    await loaded.farm.unmount();

    //  A save from before the meadow's oaks keeps no harbour gatherable,
    //  and loads with each of them standing whole.
    const land = findSavedLand(record);
    const maps = land?.maps as Record<string, { gatherables: unknown[] }>;
    const harbourPart = maps[FarmMap.Harbour];
    if (!harbourPart) throw new Error("the record keeps no harbour part");
    harbourPart.gatherables = [];
    const older = await openSavedHarbour(scene, record);
    const olderOaks = [...older.farm.world.query(GatherableTrait)];
    expect(olderOaks).toHaveLength(3);
    for (const spot of olderOaks)
        expect(readState(spot)).toMatchObject({
            value: "whole",
            context: { hits: 0 },
        });
}, 90_000);

it("stands no map tree on the camera's line to a stand piece's swing", () => {
    //  The player swings from the path's side, south of each piece, and a
    //  tree h metres tall hides the ground up to h / tan(pitch) behind it
    //  across its crown, so no tree stands that near south of the swing.
    const crownHalfWidth = 1.5;
    const reach = 1.3;
    const slope = Math.tan((farmCameraPitch * Math.PI) / 180);
    const hiding: string[] = [];
    const stands = [
        { props: homesteadMap.props, spots: gatherableSpots },
        { props: harbourMap.props, spots: harbourMeadowTrees },
    ];
    for (const { props, spots } of stands)
        for (const [name, prop] of Object.entries(props)) {
            if (prop.kind !== "tree") continue;
            const fields = "fields" in prop ? prop.fields : {};
            const height =
                fields && "height" in fields ? Number(fields.height) : 6;
            const [treeX = 0, treeZ = 0] = prop.position;
            for (const { position } of spots) {
                const [x, , z] = position;
                const behind = treeZ - (z + reach);
                if (
                    Math.abs(treeX - x) < crownHalfWidth &&
                    behind > 0 &&
                    behind < height / slope
                )
                    hiding.push(`${name} before [${x}, ${z}]`);
            }
        }
    expect(hiding).toEqual([]);
});

it("hinges a felled tree's top at its cut on the stump's top, the cut still from the fall's first frame", () => {
    const seed = 41;
    const hingeHeight = measureStumpTop(seed);
    const height = 6.4;
    const trunk = new Object3D();
    const hinge = new Vector3(0, hingeHeight, 0);
    const readPoint = (up: number) => trunk.localToWorld(new Vector3(0, up, 0));

    poseFallingTrunk(trunk, { tip: 0, yawRadians: 0, hingeHeight, height });
    trunk.updateMatrixWorld();
    expect(readPoint(0).length()).toBeCloseTo(0);
    expect(trunk.quaternion.angleTo(new Object3D().quaternion)).toBeCloseTo(0);

    for (const tip of [0.25, 0.5, 0.75, 1]) {
        poseFallingTrunk(trunk, { tip, yawRadians: 0.7, hingeHeight, height });
        trunk.updateMatrixWorld();
        //  The cut stays on the stump's top, so the stump never moves.
        expect(readPoint(hingeHeight).distanceTo(hinge)).toBeLessThan(1e-6);
    }
    //  Down, its crown lies on the ground beside the stump.
    const top = readPoint(height);
    expect(top.y).toBeGreaterThan(0);
    expect(top.y).toBeLessThan(hingeHeight);
    expect(Math.hypot(top.x, top.z)).toBeGreaterThan(
        (height - hingeHeight) * 0.9,
    );
});

it("sinks a felled trunk into the ground where it lies beside its stump, never onto the stump's top", () => {
    const seed = 41;
    const hingeHeight = measureStumpTop(seed);
    const height = 6.4;
    const trunk = new Object3D();

    poseFallingTrunk(trunk, {
        tip: 1,
        yawRadians: 0.7,
        hingeHeight,
        height,
        sink: 1,
    });
    trunk.updateMatrixWorld();

    const middle = trunk.localToWorld(new Vector3(0, height / 2, 0));
    expect(Math.hypot(middle.x, middle.z)).toBeGreaterThan(height * 0.4);
    expect(middle.y).toBeLessThan(0);
});
