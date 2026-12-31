// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    addTrait,
    box,
    CommandStatus,
    createGroundSurface,
    definePrefab,
    destroy,
    GroundTrait,
    isAuthoritative,
    readControlled,
    readLocalPlayer,
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    sendCommand,
    setTrait,
    spawn,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    building,
    BuildRefusal,
    PieceTrait,
    placePiece,
} from "@spawnite/engine/building";
import {
    addItem,
    InventoryTrait,
    StorageTrait,
} from "@spawnite/engine/inventory";
import { terrainMap } from "@spawnite/schema";
import {
    drainEvents,
    readHeldEvents,
    readWritableWorld,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { materialStack } from "../../src/gathering/resources";
import { setChestStacks } from "../../src/home/chest";
import { KilnInput, setKilnStacks } from "../../src/home/kiln";
import { homePieces } from "../../src/home/kit";
import { readCellAt, readNearestLevel } from "../../src/home/layout";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { linkPieceLantern } from "../../src/home/settle";
import { readTakeDown, RefundDroppedEvent } from "../../src/home/takedown";
import {
    ChestTrait,
    HomeLoadedTrait,
    KilnRecordTrait,
    KilnTrait,
} from "../../src/home/traits";
import { readTankSeconds } from "../../src/lantern/lantern";
import { spawnTestLantern } from "../group/fixtures";

//  Wire replication proofs for home take-down: a closed chest or kiln streams
//  `HomeLoadedTrait` without exposing authority-only storage traits, and
//  `RefundDroppedEvent` reaches only the player whose bag overflowed.

const roomGround = definePrefab("takeDownRoomGround", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

const roomSupportRock = definePrefab("takeDownRoomSupportRock", {
    collider: { shape: box({ size: [4, 1, 4] }) },
});

const flatSurface = createGroundSurface({
    ...terrainMap,
    size: 640,
    cell: 16,
    hills: { ...terrainMap.hills, amplitude: 0 },
    regions: {},
    paths: {},
    props: {},
    rim: 0,
});

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

function readCharacter(opened: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(opened.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

function findPagePiece(page: TestPage, kind: HomePiece): Entity | null {
    for (const entity of page.world.query(PieceTrait)) {
        if (entity.get(PieceTrait)?.piece === kind) return entity;
    }
    return null;
}

it(
    "streams HomeLoadedTrait on closed stations and delivers RefundDroppedEvent only to the overflowing player",
    { timeout: 180_000 },
    async () => {
        const opened = await startTestRoom({ game, scene: () => null });
        room = opened;
        //  Before the players, who fall where nothing is under them.
        await opened.runAuthoritativeSystem((step) => {
            const ground = spawn(step, roomGround, { position: [0, -0.5, 0] });
            addTrait(step, ground, GroundTrait, { surface: flatSurface });
        });
        const ada = await opened.joinPage({ name: "Ada" });
        const cy = await opened.joinPage({ name: "Cy" });
        const adaId = readPlayerId(ada.player);
        const adaCharacter = readCharacter(opened, ada);
        const feet = adaCharacter.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's character has no position.");

        const cellX = readCellAt(feet.x);
        const cellZ = readCellAt(feet.z);
        const level = readNearestLevel(feet.y);

        await opened.play(0.1);

        const { chest, kiln } = await opened.runAuthoritativeSystem((step) => {
            const now = readUnixSeconds(opened.world);
            spawnTestLantern(readWritableWorld(opened.world), {
                position: [feet.x, feet.y, feet.z],
                level: 12,
                emptyAtSeconds: now + readTankSeconds(12),
                planter: adaId,
                isPrefab: true,
            });
            const placedFloor = placePiece(step, homePieces[HomePiece.Floor], {
                cell: [cellX + 2, level, cellZ],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            const placedChest = placePiece(step, homePieces[HomePiece.Chest], {
                cell: [cellX + 2, level, cellZ + 2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            const placedKiln = placePiece(step, homePieces[HomePiece.Kiln], {
                cell: [cellX + 3, level, cellZ + 2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            if (
                "refusal" in placedFloor ||
                "refusal" in placedChest ||
                "refusal" in placedKiln ||
                !placedFloor.entity ||
                !placedChest.entity ||
                !placedKiln.entity
            )
                throw new Error(
                    `Expected test home pieces to place: floor=${"refusal" in placedFloor ? placedFloor.refusal : "ok"}, chest=${"refusal" in placedChest ? placedChest.refusal : "ok"}, kiln=${"refusal" in placedKiln ? placedKiln.refusal : "ok"}`,
                );
            linkPieceLantern(step, placedFloor.entity);
            linkPieceLantern(step, placedChest.entity);
            linkPieceLantern(step, placedKiln.entity);
            return {
                chest: placedChest.entity,
                kiln: placedKiln.entity,
            };
        });

        await opened.play(0.5);
        const pageAda = readLocalPlayer(ada.world);
        if (!pageAda) throw new Error("Ada's page has no local player.");
        const pageFloor = findPagePiece(ada, HomePiece.Floor);
        const pageChest = findPagePiece(ada, HomePiece.Chest);
        const pageKiln = findPagePiece(ada, HomePiece.Kiln);
        if (!pageFloor || !pageChest || !pageKiln)
            throw new Error("Expected home pieces to replicate to Ada's page.");

        //  Closed stations on Ada's page hold no authority-only storage traits
        //  (KilnTrait itself streams queue state for kiln visuals, while
        //  finished kiln stacks stay authority-only in StorageTrait/KilnRecordTrait).
        expect(pageChest.has(StorageTrait)).toBe(false);
        expect(pageChest.has(ChestTrait)).toBe(false);
        expect(pageKiln.has(StorageTrait)).toBe(false);
        expect(pageKiln.has(KilnRecordTrait)).toBe(false);
        expect(pageChest.has(HomeLoadedTrait)).toBe(false);
        expect(pageKiln.has(HomeLoadedTrait)).toBe(false);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageChest }),
        ).toMatchObject({ canTakeDown: true, refundLine: "+24 Wood" });
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageKiln }),
        ).toMatchObject({ canTakeDown: true });

        //  Filling the chest on the room streams HomeLoadedTrait to Ada's page.
        await opened.runAuthoritativeSystem((step) => {
            setChestStacks(step, chest, [{ item: Material.Wood, count: 2 }]);
        });
        await opened.play(0.5);
        expect(pageChest.has(StorageTrait)).toBe(false);
        expect(pageChest.has(HomeLoadedTrait)).toBe(true);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageChest }),
        ).toEqual({
            canTakeDown: false,
            refusal: BuildRefusal.Invalid,
            detail: "Empty it first",
        });

        //  Emptying the chest drops HomeLoadedTrait on Ada's page.
        await opened.runAuthoritativeSystem((step) => {
            setChestStacks(step, chest, []);
        });
        await opened.play(0.5);
        expect(pageChest.has(HomeLoadedTrait)).toBe(false);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageChest }),
        ).toMatchObject({ canTakeDown: true });

        //  Queuing a burn on the kiln streams HomeLoadedTrait to Ada's page.
        await opened.runAuthoritativeSystem((step) => {
            setTrait(step, kiln, KilnTrait, {
                queue: [KilnInput.Wood],
                startedAtSeconds: readUnixSeconds(opened.world),
            });
            setTrait(step, kiln, KilnRecordTrait, {
                stacks: [],
                queue: [KilnInput.Wood],
                startedAtSeconds: readUnixSeconds(opened.world),
                laneOffsetsSeconds: [],
                heldAtSeconds: 0,
            });
        });
        await opened.play(0.5);
        expect(pageKiln.has(StorageTrait)).toBe(false);
        expect(pageKiln.has(HomeLoadedTrait)).toBe(true);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageKiln }),
        ).toEqual({
            canTakeDown: false,
            refusal: BuildRefusal.Invalid,
            detail: "Empty it first",
        });

        //  Clearing the kiln queue while leaving finished charcoal in storage
        //  keeps HomeLoadedTrait streamed even though queue is empty and
        //  storage is not replicated to a closed kiln.
        await opened.runAuthoritativeSystem((step) => {
            setTrait(step, kiln, KilnTrait, {
                queue: [],
                startedAtSeconds: 0,
            });
            setTrait(step, kiln, KilnRecordTrait, {
                stacks: [],
                queue: [],
                startedAtSeconds: 0,
                laneOffsetsSeconds: [],
                heldAtSeconds: 0,
            });
            setKilnStacks(step, kiln, [{ item: "charcoal", count: 2 }]);
        });
        await opened.play(0.5);
        expect(pageKiln.has(StorageTrait)).toBe(false);
        expect(pageKiln.has(KilnRecordTrait)).toBe(false);
        expect(pageKiln.has(HomeLoadedTrait)).toBe(true);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageKiln }),
        ).toEqual({
            canTakeDown: false,
            refusal: BuildRefusal.Invalid,
            detail: "Empty it first",
        });

        //  Emptying the kiln's finished charcoal drops HomeLoadedTrait on the page.
        await opened.runAuthoritativeSystem((step) => {
            setKilnStacks(step, kiln, []);
        });
        await opened.play(0.5);
        expect(pageKiln.has(HomeLoadedTrait)).toBe(false);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageKiln }),
        ).toMatchObject({ canTakeDown: true });

        //  Fill Ada's bag so taking down the floor overflows and emits
        //  RefundDroppedEvent addressed only to Ada (not bystander Cy).
        await opened.runAuthoritativeSystem((step) => {
            const slots = adaCharacter.get(InventoryTrait)?.stacks.length ?? 0;
            for (let index = 0; index < slots; index++) {
                const current = adaCharacter.get(InventoryTrait)?.stacks[index];
                if (current === null)
                    addItem(step, adaCharacter, {
                        item: Material.Iron,
                        count: materialStack,
                    });
            }
        });
        await opened.play(0.2);
        drainEvents(ada.world);
        drainEvents(cy.world);

        const removePromise = sendCommand(ada.world, building.commands.remove, {
            piece: pageFloor,
            store: false,
        });
        const tickSeconds = 1 / readTickRate(opened.world);
        let adaDrops = 0;
        let cyDrops = 0;
        for (let step = 0; step < 15; step++) {
            await opened.play(tickSeconds);
            adaDrops += readHeldEvents(ada.world, RefundDroppedEvent).length;
            cyDrops += readHeldEvents(cy.world, RefundDroppedEvent).length;
            drainEvents(ada.world);
            drainEvents(cy.world);
        }
        expect(await removePromise).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(adaDrops).toBe(1);
        expect(cyDrops).toBe(0);

        //  Real non-authoritative page ground-probe freshness: spawn a wall,
        //  an upper floor on it, a reaching deck beside that upper floor, and
        //  a replicated fixed rock beneath the reaching deck. Adding or
        //  removing ONLY the rock (zero piece or terrain changes) must update
        //  Ada's non-authoritative page judgement immediately in both
        //  directions.
        expect(isAuthoritative(ada.world)).toBe(false);
        const { wall, rock } = await opened.runAuthoritativeSystem((step) => {
            const placedWall = placePiece(step, homePieces[HomePiece.Wall], {
                cell: [cellX + 2, level, cellZ + 4],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            const placedUpper = placePiece(step, homePieces[HomePiece.Floor], {
                cell: [cellX + 2, level + 6, cellZ + 4],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            const placedReach = placePiece(step, homePieces[HomePiece.Floor], {
                cell: [cellX + 4, level + 6, cellZ + 4],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: adaId,
            });
            if (
                "refusal" in placedWall ||
                "refusal" in placedUpper ||
                "refusal" in placedReach ||
                !placedWall.entity ||
                !placedUpper.entity ||
                !placedReach.entity
            )
                throw new Error("Expected room support fixture to place.");
            linkPieceLantern(step, placedWall.entity);
            linkPieceLantern(step, placedUpper.entity);
            linkPieceLantern(step, placedReach.entity);
            const reachPos = placedReach.entity.get(TransformTrait)?.position;
            if (!reachPos) throw new Error("Expected reach deck position.");
            const spawnedRock = spawn(step, roomSupportRock, {
                position: [reachPos.x, reachPos.y - 0.5, reachPos.z],
            });
            return {
                wall: placedWall.entity,
                rock: spawnedRock,
            };
        });
        await opened.play(0.5);

        const pageWall = ada.world
            .query(PieceTrait)
            .find((entity) => entity.get(PieceTrait)?.piece === HomePiece.Wall);
        if (!pageWall) throw new Error("Wall did not stream to Ada's page.");
        const rockPos = rock.get(TransformTrait)?.position;
        const savedRockPos: [number, number, number] = rockPos
            ? [rockPos.x, rockPos.y, rockPos.z]
            : [0, 0, 0];

        //  With the rock supporting the reaching deck, Ada's page allows taking
        //  down the wall (0 held pieces).
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageWall }),
        ).toMatchObject({ canTakeDown: true });

        //  Destroy ONLY the non-piece rock without changing any home piece or
        //  terrain: once replicated, Ada's page immediately sees the wall now
        //  holds both upper floors.
        await opened.runAuthoritativeSystem((step) => {
            destroy(step, rock);
        });
        await opened.play(0.5);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageWall }),
        ).toMatchObject({
            canTakeDown: false,
            refusal: BuildRefusal.Invalid,
            detail: "Take down what it holds first",
            heldCount: 2,
        });

        //  Re-spawn ONLY the rock: once replicated, Ada's page immediately
        //  clears the veto without any piece change and allows taking down the
        //  wall.
        await opened.runAuthoritativeSystem((step) => {
            spawn(step, roomSupportRock, { position: savedRockPos });
        });
        await opened.play(0.5);
        expect(
            readTakeDown(ada.world, { player: pageAda, entity: pageWall }),
        ).toMatchObject({ canTakeDown: true });
        expect(wall.isAlive()).toBe(true);
    },
);
