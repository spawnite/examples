// @vitest-environment node
import { expect } from "vitest";
import {
    holdInput,
    NpcTrait,
    OneShotClipTrait,
    requireAuthority,
    stepSeconds,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    debrisHoldSeconds,
    DebrisKind,
    DebrisTrait,
    FieldAct,
    GatherableKind,
    GatherableTrait,
    measureFieldAct,
    playAct,
    swingBeats,
} from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { mill } from "../../src/farm/workshops";
import { woodlotPosition } from "../../src/farm/woodlot";
import { PlotPartTrait } from "../../src/farm/plot";
import {
    boardSidePosition,
    millSidePosition,
    plotSidePosition,
} from "../../src/scenes/Farm";
import {
    clear,
    findBoard,
    findLoosePieces,
    findNearest,
    findWorkshop,
    give,
    it,
    openFarm,
    openVillage,
    openPatchAt,
    passFirstSale,
    press,
    readPosition,
    readSwingStand,
    readRequest,
    requireGatherable,
    standAt,
    type Farmyard,
} from "./farmyard";

//  The kit's own acts root the farmer as the farm's field acts do: a move
//  held through the act moves nothing until its last frame, then walks.

/** The one-shot clip the character's body last played. */
const readAct = ({ character }: Farmyard) =>
    character.get(OneShotClipTrait)?.name;

/** Where the farmer stood as the act began, near its end with a move
 *  held away from `target` since, and a beat after it with the move still
 *  held. The press that started the act stepped 0.05 s already. */
function holdThrough(yard: Farmyard, target: Entity, seconds: number) {
    const start = readPosition(yard.character).clone();
    const way = Math.sign(start.x - readPosition(target).x) || 1;
    holdInput(yard.farm, characters.inputs.move, { x: way, y: 0 });
    stepSeconds(yard.farm, seconds - 0.1);
    const during = readPosition(yard.character).clone();
    stepSeconds(yard.farm, 0.4);
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    return { start, during, after: readPosition(yard.character).clone() };
}

/** The farmer stood still through the act and walked once it ended. */
function expectStoodThrough({
    start,
    during,
    after,
}: ReturnType<typeof holdThrough>) {
    expect(during.x).toBeCloseTo(start.x, 3);
    expect(during.z).toBeCloseTo(start.z, 3);
    expect(Math.abs(after.x - start.x)).toBeGreaterThan(0.1);
}

it("swings a mine at a rock and a chop at a stump, and stands the farmer through each with a move held", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    for (const [kind, act] of [
        [DebrisKind.Rock, "mine"],
        [DebrisKind.Stump, "chop"],
    ] as const) {
        const piece = findLoosePieces(yard).find(
            (entity) => entity.get(DebrisTrait)?.kind === kind,
        );
        if (!piece) throw new Error(`no ${kind} in the meadow`);

        await clear(yard, piece);
        expect(readAct(yard)).toBe(act);
        expect(debrisHoldSeconds[kind]).toBe(swingBeats.landSeconds);

        expectStoodThrough(holdThrough(yard, piece, swingBeats.swingSeconds));
    }
}, 30_000);

it("drops a press on debris while the farmer's swing plays", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const [rock, next] = findLoosePieces(yard).filter(
        (entity) => entity.get(DebrisTrait)?.kind !== DebrisKind.Weed,
    );
    if (!rock || !next) throw new Error("no rock and stump in the meadow");

    await clear(yard, rock);
    //  Onto the next piece mid-swing, as a player beside two would stand.
    const { x, y, z } = readPosition(next);
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x, y: y + 0.5, z },
        keepVelocity: false,
    });
    press(yard, next);
    expect(next.get(DebrisTrait)?.cleared).toBe(false);

    stepSeconds(yard.farm, swingBeats.swingSeconds);
    press(yard, next);
    expect(next.get(DebrisTrait)?.cleared).toBe(true);
}, 30_000);

it("drops a press on the plot while a debris swing plays, so the swing shows its strike", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const rock = findLoosePieces(yard).find(
        (entity) => entity.get(DebrisTrait)?.kind === DebrisKind.Rock,
    );
    if (!rock) throw new Error("no rock in the meadow");

    await clear(yard, rock);
    const [x, y, z] = plotSidePosition;
    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    press(yard, findNearest(yard, PlotPartTrait));

    expect(readAct(yard)).toBe("mine");
}, 30_000);

it("stands the farmer through a planting's stoop with a move held, and walks on once it ends", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openPatchAt(yard, woodlotPosition);
    give(yard, { [FarmItem.TreeSeed]: 1 });
    const spot = [...yard.farm.world.query(GatherableTrait)].find(
        (entity) => entity.get(GatherableTrait)?.isPlanted,
    );
    if (!spot) throw new Error("no woodlot spot on the village");
    const { x, y, z } = readPosition(spot);
    await standAt(yard, [x + 1.5, y + 0.5, z]);

    press(yard, spot);
    expect(readAct(yard)).toBe(FieldAct.Stoop);

    expectStoodThrough(
        holdThrough(yard, spot, measureFieldAct(FieldAct.Stoop).seconds),
    );
}, 60_000);

it("stands the farmer through a chop and a mine with a move held, and walks on once each ends", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    for (const [kind, act] of [
        [GatherableKind.Tree, "chop"],
        [GatherableKind.Boulder, "mine"],
    ] as const) {
        const gatherable = requireGatherable(yard, kind);
        await standAt(yard, readSwingStand(gatherable));

        press(yard, gatherable);
        expect(readAct(yard)).toBe(act);

        expectStoodThrough(
            holdThrough(yard, gatherable, swingBeats.swingSeconds),
        );
    }
}, 30_000);

it("stands the farmer through the board's hand-over with a move held, and walks on once it ends", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    give(yard, readRequest(yard, 0).items);
    await standAt(yard, boardSidePosition);
    const board = findBoard(yard);

    press(yard, board);
    expect(readAct(yard)).toBe(FieldAct.HandOver);

    expectStoodThrough(
        holdThrough(yard, board, measureFieldAct(FieldAct.HandOver).seconds),
    );
});

it("stands the farmer through a build swing with a move held, and walks on once it ends", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, mill.cost.items, mill.cost.coins);
    await standAt(yard, millSidePosition);
    const site = findWorkshop(yard, mill.name);

    press(yard, site);
    expect(readAct(yard)).toBe("build");

    expectStoodThrough(holdThrough(yard, site, swingBeats.swingSeconds));
});

it("holds a move pressed before the act and still held, and walks on with it after", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    const { x, y, z } = readPosition(oak);
    await standAt(yard, [x - 1, y + 0.5, z]);
    holdInput(yard.farm, characters.inputs.move, { x: -1, y: 0 });

    press(yard, oak);
    expect(readAct(yard)).toBe("chop");
    const start = readPosition(yard.character).clone();
    stepSeconds(yard.farm, swingBeats.swingSeconds - 0.1);
    expect(readPosition(yard.character).x).toBeCloseTo(start.x, 2);

    stepSeconds(yard.farm, 0.4);
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    expect(readPosition(yard.character).x).toBeLessThan(start.x - 0.1);
}, 30_000);

it("plays a villager's act with no hold, since what walks a villager holds it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const [villager] = yard.farm.world.query(NpcTrait);
    if (!villager) throw new Error("no villager on the farm");

    playAct(requireAuthority(yard.farm.world), villager, FieldAct.HandOver);

    expect(villager.get(OneShotClipTrait)).toMatchObject({
        name: FieldAct.HandOver,
        lockMovement: false,
    });
    playAct(
        requireAuthority(yard.farm.world),
        yard.character,
        FieldAct.HandOver,
    );
    expect(yard.character.get(OneShotClipTrait)).toMatchObject({
        lockMovement: true,
        end: measureFieldAct(FieldAct.HandOver).seconds,
    });
});
