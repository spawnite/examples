// @vitest-environment node
import { expect } from "vitest";
import { sendCommand } from "@spawnite/engine";
import { building, PieceTrait, placePiece } from "@spawnite/engine/building";
import {
    addTrait,
    box,
    CommandStatus,
    createGroundSurface,
    definePrefab,
    destroy,
    GroundTrait,
    measureLength,
    readPlayerId,
    spawn,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import { countItem } from "@spawnite/engine/inventory";
import { terrainMap } from "@spawnite/schema";
import {
    createDevtoolsActionContext,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { playtestActions } from "../../src/devtools/playtestActions";
import { homePieces } from "../../src/home/kit";
import { readWallAnchor, storeyLevels } from "../../src/home/layout";
import { HomePiece, Material } from "../../src/home/pieces";
import { linkPieceLantern } from "../../src/home/settle";
import { HomeGoneTrait } from "../../src/home/traits";
import { pickTakeDownPiece } from "../../src/devtools/furnish";
import { PlaytestRefusal } from "../../src/devtools/playtest";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openDeepNight } from "../deep/nightScene";
import { makeSite } from "../home/site";

const blockerPrefab = definePrefab("takeDownTestBlocker", {
    collider: { shape: box({ size: [2, 3, 2] }) },
});

const steepSlopePrefab = definePrefab("takeDownTestSteepSlope", {
    collider: {
        shape: box({ size: [2.4, 0.12, 0.35] }),
        rotation: [(65 * Math.PI) / 180, 0, 0],
    },
});

const wideGroundPrefab = definePrefab("takeDownWideTestGround", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

function widenTestGround(made: ReturnType<typeof makeSite>) {
    //  Replace the default 100 m ground with a 640 m flat surface + collider
    //  at y = 0, and move the lantern and character to y = 0 so
    //  `readGroundHeight`, physics colliders and `teleport` agree everywhere
    //  around site (150, 150).
    const wideSurface = createGroundSurface({
        ...terrainMap,
        size: 640,
        cell: 16,
        hills: { ...terrainMap.hills, amplitude: 0 },
        regions: {},
        paths: {},
        props: {},
        rim: 0,
    });
    runAuthoritativeSystemForTest(made, (step) => {
        for (const ground of made.world.query(GroundTrait))
            destroy(step, ground);
        const floor = spawn(step, wideGroundPrefab, {
            position: [150, -0.5, 150],
        });
        addTrait(step, floor, GroundTrait, { surface: wideSurface });
        teleport(step, made.lantern, {
            position: { x: 150, y: 0, z: 150 },
        });
        teleport(step, made.character, {
            position: { x: 150, y: 0, z: 143 },
            keepVelocity: false,
        });
    });
    made.step();
}

const homeGround = { x: 150, z: 154 } as const;

function sendInScene(
    scene: Awaited<ReturnType<typeof openDeepNight>>,
): DevtoolsActionContext {
    return createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.6);
            return sent;
        },
    });
}

async function runAction(
    scene: Awaited<ReturnType<typeof openDeepNight>>,
    name: string,
) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    return await action.run(sendInScene(scene));
}

it(
    "takes down one removable piece of a furnished home through Play tools and refunds its materials",
    { timeout: 60_000 },
    async () => {
        const scene = await openDeepNight({
            second: cycleSeconds - nightSeconds - 30,
            map: "forest-edge",
        });
        const joined = scene.join("ada", homeGround.x, homeGround.z);
        setCreatorClaim(scene.world, joined.player, true);
        scene.step(0.5);

        await expect(
            runAction(scene, "Home: take down a piece"),
        ).rejects.toThrow(/plant a home lantern first/i);

        await runAction(scene, "Home: plant here, with a chest");
        await runAction(scene, "Home: a furnished cabin");

        const countBefore = scene.world.query(PieceTrait).length;
        const woodBefore = countItem(joined.character, Material.Wood);

        const line = await runAction(scene, "Home: take down a piece");
        expect(line).toMatch(/Took down .+ \(\+\d+ Wood\)\./);
        expect(scene.world.query(PieceTrait).length).toBe(countBefore - 1);
        expect(countItem(joined.character, Material.Wood)).toBeGreaterThan(
            woodBefore,
        );
    },
);

it("stands on an upper floor deck to reach an elevated piece and holds through ticks before remove", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);

    //  Stack 4 walls vertically (0..12 m), cap them with a floor deck at
    //  storey 4 (12 m up), and place a single wall on top of that deck at
    //  storey 4 (12 m up). Every lower wall holds the deck and the deck holds
    //  the top wall, so ONLY the elevated storey-4 wall can be taken down,
    //  and the deck provides a real standing surface within hammer reach.
    runAuthoritativeSystemForTest(made, (step) => {
        for (let storey = 0; storey < 4; storey++) {
            const anchor = readWallAnchor(
                2,
                false,
                76,
                74,
                storey * storeyLevels,
            );
            const placed = placePiece(step, homePieces[HomePiece.Wall], {
                cell: anchor.cell,
                quarterTurns: anchor.quarterTurns,
                variant: "",
                placedBy: playerId,
            });
            if ("refusal" in placed) throw new Error(placed.refusal);
            linkPieceLantern(step, placed.entity);
        }
        const deck = placePiece(step, homePieces[HomePiece.Floor], {
            cell: [76, 4 * storeyLevels, 74],
            quarterTurns: 0,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in deck) throw new Error(deck.refusal);
        linkPieceLantern(step, deck.entity);

        const topAnchor = readWallAnchor(2, false, 76, 74, 4 * storeyLevels);
        const topWall = placePiece(step, homePieces[HomePiece.Wall], {
            cell: topAnchor.cell,
            quarterTurns: topAnchor.quarterTurns,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in topWall) throw new Error(topWall.refusal);
        linkPieceLantern(step, topWall.entity);
    });
    made.step();

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toMatchObject({ kind: HomePiece.Wall, wood: 12 });
    if (typeof picked === "string") return;

    const stoodY = made.character.get(TransformTrait)?.position.y ?? 0;
    expect(stoodY).toBeGreaterThan(10);

    //  Step 15 ticks between pickTakeDownPiece and building.commands.remove
    //  (simulating network latency): the character stays settled on the upper
    //  deck instead of falling out of reach.
    made.step(15);
    const afterDelayY = made.character.get(TransformTrait)?.position.y ?? 0;
    expect(Math.abs(afterDelayY - stoodY)).toBeLessThan(0.1);

    const removed = sendCommand(made.world, building.commands.remove, {
        piece: picked.piece,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({ status: CommandStatus.Accepted });
});

it("refuses an elevated piece when the only nearby upper floor deck is gone", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);

    runAuthoritativeSystemForTest(made, (step) => {
        for (let storey = 0; storey < 4; storey++) {
            const anchor = readWallAnchor(
                2,
                false,
                76,
                74,
                storey * storeyLevels,
            );
            const placed = placePiece(step, homePieces[HomePiece.Wall], {
                cell: anchor.cell,
                quarterTurns: anchor.quarterTurns,
                variant: "",
                placedBy: playerId,
            });
            if ("refusal" in placed) throw new Error(placed.refusal);
            linkPieceLantern(step, placed.entity);
        }
        const deck = placePiece(step, homePieces[HomePiece.Floor], {
            cell: [76, 4 * storeyLevels, 74],
            quarterTurns: 0,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in deck) throw new Error(deck.refusal);
        linkPieceLantern(step, deck.entity);
        addTrait(step, deck.entity, HomeGoneTrait);

        const topAnchor = readWallAnchor(2, false, 76, 74, 4 * storeyLevels);
        const topWall = placePiece(step, homePieces[HomePiece.Wall], {
            cell: topAnchor.cell,
            quarterTurns: topAnchor.quarterTurns,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in topWall) throw new Error(topWall.refusal);
        linkPieceLantern(step, topWall.entity);
    });
    made.step();
    const startPos = made.character.get(TransformTrait)?.position;
    const savedStart = startPos
        ? { x: startPos.x, y: startPos.y, z: startPos.z }
        : null;

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toBe(PlaytestRefusal.NoRemovablePiece);
    const endPos = made.character.get(TransformTrait)?.position;
    expect(endPos?.y).toBeCloseTo(savedStart?.y ?? 0, 1);
    expect(made.world.query(PieceTrait)).toHaveLength(6);
});

it("passes over a door, which comes out through the take-out instead", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);
    runAuthoritativeSystemForTest(made, (step) => {
        const anchor = readWallAnchor(2, true, 74, 76, 0);
        const door = placePiece(step, homePieces[HomePiece.Door], {
            cell: anchor.cell,
            quarterTurns: anchor.quarterTurns,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in door) throw new Error(door.refusal);
        linkPieceLantern(step, door.entity);
    });
    made.step();

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toBe(PlaytestRefusal.NoRemovablePiece);
    expect(made.world.query(PieceTrait)).toHaveLength(1);
});

it("refuses an elevated piece with no safe standing surface instead of teleporting into midair", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);

    //  Stack 5 walls vertically (15 m tall) with NO upper floor deck so the
    //  only removable piece (top wall, 12 m up) has no safe surface in reach.
    runAuthoritativeSystemForTest(made, (step) => {
        for (let storey = 0; storey < 5; storey++) {
            const anchor = readWallAnchor(
                2,
                false,
                76,
                74,
                storey * storeyLevels,
            );
            const placed = placePiece(step, homePieces[HomePiece.Wall], {
                cell: anchor.cell,
                quarterTurns: anchor.quarterTurns,
                variant: "",
                placedBy: playerId,
            });
            if ("refusal" in placed) throw new Error(placed.refusal);
            linkPieceLantern(step, placed.entity);
        }
    });
    made.step();
    const startPos = made.character.get(TransformTrait)?.position;
    const savedStart = startPos
        ? { x: startPos.x, y: startPos.y, z: startPos.z }
        : null;

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toBe(PlaytestRefusal.NoRemovablePiece);
    //  Character stays at their original safe position instead of falling.
    const endPos = made.character.get(TransformTrait)?.position;
    expect(endPos?.y).toBeCloseTo(savedStart?.y ?? 0, 1);
    expect(made.world.query(PieceTrait)).toHaveLength(5);
});

it("skips a blocked first stand offset and uses a clear offset to take down a distant piece", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);

    //  Place a distant single wall outside initial hammer reach (> 12 m away)
    //  and put a solid blocker directly at the first stand offset [0, -2.5].
    let targetPos = { x: 0, y: 0, z: 0 };
    runAuthoritativeSystemForTest(made, (step) => {
        const anchor = readWallAnchor(2, false, 76, 82, 0);
        const placed = placePiece(step, homePieces[HomePiece.Wall], {
            cell: anchor.cell,
            quarterTurns: anchor.quarterTurns,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in placed) throw new Error(placed.refusal);
        linkPieceLantern(step, placed.entity);
        const pos = placed.entity.get(TransformTrait)?.position;
        if (pos) targetPos = { x: pos.x, y: pos.y, z: pos.z };
        spawn(step, blockerPrefab, {
            position: [targetPos.x, 1.5, targetPos.z - 2.5],
        });
    });
    made.step();

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toMatchObject({ kind: HomePiece.Wall, wood: 12 });
    if (typeof picked === "string") return;

    //  Character was NOT placed inside the blocker at (targetPos.x, targetPos.z - 2.5).
    const stood = made.character.get(TransformTrait)?.position;
    expect(
        measureLength(
            (stood?.x ?? 0) - targetPos.x,
            (stood?.z ?? 0) - (targetPos.z - 2.5),
        ),
    ).toBeGreaterThan(1.5);

    const removed = sendCommand(made.world, building.commands.remove, {
        piece: picked.piece,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({ status: CommandStatus.Accepted });
    expect(made.world.query(PieceTrait)).toHaveLength(0);
});

it("skips a steep unwalkable bank at the first stand offset and uses a flat clear offset", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    widenTestGround(made);
    const playerId = readPlayerId(made.player);

    //  Place a distant single wall outside initial hammer reach and put a low
    //  65° tilted solid slab directly at the first stand offset [0, -2.5],
    //  steeper than the character controller's 50° walkable slope limit while
    //  still clear for teleport.
    let targetPos = { x: 0, y: 0, z: 0 };
    runAuthoritativeSystemForTest(made, (step) => {
        const anchor = readWallAnchor(2, false, 76, 82, 0);
        const placed = placePiece(step, homePieces[HomePiece.Wall], {
            cell: anchor.cell,
            quarterTurns: anchor.quarterTurns,
            variant: "",
            placedBy: playerId,
        });
        if ("refusal" in placed) throw new Error(placed.refusal);
        linkPieceLantern(step, placed.entity);
        const pos = placed.entity.get(TransformTrait)?.position;
        if (pos) targetPos = { x: pos.x, y: pos.y, z: pos.z };
        spawn(step, steepSlopePrefab, {
            position: [targetPos.x, -0.08, targetPos.z - 2.5],
        });
    });
    made.step();

    //  Prove the first stand offset is clear for teleport so only the walkable
    //  slope check in `hasSolidUnderFeet` rejects it.
    const probeClear = runAuthoritativeSystemForTest(made, (step) => {
        const origin = made.character.get(TransformTrait)?.position;
        const saved = origin
            ? { x: origin.x, y: origin.y, z: origin.z }
            : { x: 150, y: 0, z: 143 };
        const placed = teleport(step, made.character, {
            position: { x: targetPos.x, y: 0, z: targetPos.z - 2.5 },
            keepVelocity: false,
        });
        teleport(step, made.character, {
            position: saved,
            keepVelocity: false,
        });
        return placed.isClear;
    });
    expect(probeClear).toBe(true);

    const picked = runAuthoritativeSystemForTest(made, (step) =>
        pickTakeDownPiece(step, made.player),
    );
    expect(picked).toMatchObject({ kind: HomePiece.Wall, wood: 12 });
    if (typeof picked === "string") return;

    //  Character skipped the steep bank at [0, -2.5] and stood on flat ground.
    const stood = made.character.get(TransformTrait)?.position;
    expect(
        measureLength(
            (stood?.x ?? 0) - targetPos.x,
            (stood?.z ?? 0) - (targetPos.z - 2.5),
        ),
    ).toBeGreaterThan(1.5);

    const removed = sendCommand(made.world, building.commands.remove, {
        piece: picked.piece,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({ status: CommandStatus.Accepted });
    expect(made.world.query(PieceTrait)).toHaveLength(0);
});

it(
    "picks and takes down a piece on a 300-piece big home",
    { timeout: 60_000 },
    async () => {
        const scene = await openDeepNight({
            second: cycleSeconds - nightSeconds - 30,
            map: "forest-edge",
        });
        const joined = scene.join("ada", homeGround.x, homeGround.z);
        setCreatorClaim(scene.world, joined.player, true);
        scene.step(0.5);

        await runAction(scene, "Home: plant here, with a chest");
        await runAction(scene, "Home: a big home, 300 pieces");

        const countBefore = scene.world.query(PieceTrait).length;
        expect(countBefore).toBeGreaterThanOrEqual(300);
        const line = await runAction(scene, "Home: take down a piece");

        expect(line).toMatch(/Took down .+ \(\+\d+ Wood\)\./);
        expect(scene.world.query(PieceTrait).length).toBe(countBefore - 1);
    },
);
