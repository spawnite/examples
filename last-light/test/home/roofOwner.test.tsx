// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    WorldProvider,
    type ModelMaterial,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    CommandStatus,
    createHeadlessGame,
    defineGame,
    destroy,
    readPlayerId,
    removeTrait,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    stepSeconds,
    type Entity,
    type HeadlessGame,
} from "@spawnite/engine/core";
import {
    it,
    readEachSaveRecords,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import { readRoofProp } from "../../src/forest/propMaterials";
import { game } from "../../src/game";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import { readRoofColor } from "../../src/home/look";
import { pieceModels } from "../../src/home/PieceViews";
import { HomePiece } from "../../src/home/pieces";
import { readRoofOwner } from "../../src/home/roofOwner";
import { RoofOwnerTrait } from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait, listLanternPieces } from "../../src/lantern/save";
import { playtest } from "../../src/devtools/playtest.plugin";
import { RoofHome } from "../../src/devtools/roofHomes";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { at, makeSite, post, start } from "./site";

const captured = vi.hoisted(() => ({
    materials: [] as (ModelMaterial | undefined)[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ModelView: (props: ModelViewProps) => {
        captured.materials.push(props.material);
        return null;
    },
}));
vi.mock("../../src/forest/SunFill", () => ({ SunFill: () => null }));
vi.mock("../../src/lantern/PaintedFlame", () => ({
    PaintedFlame: () => null,
    torchFlame: {},
}));

const openHeadless: HeadlessGame[] = [];
afterEach(() => {
    for (const entry of openHeadless.splice(0)) entry.world.destroy();
});

function makePieceRecord(
    piece: HomePiece,
    cell: PlacedPiece["cell"],
    placedBy: string,
) {
    return PieceTrait({
        piece,
        x: cell[0],
        y: cell[1],
        z: cell[2],
        quarterTurns: 0,
        variant: "",
        placedBy,
        isStored: false,
        storedBy: "",
    });
}

it("writes RoofOwnerTrait on placement, relink, planter change, empty planter fallback and removal", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const writer = requireAuthority(made.world);
    const lanternA = made.lantern;
    setTrait(writer, lanternA, LanternTrait, { planter: "ada" });
    const lanternB = spawnTestLantern(made.world, {
        position: [post.x + 60, 0, post.z],
        level: 3,
        emptyAtSeconds: start + 86_400,
        planter: "cara",
    });
    const emptyPlanterLantern = spawnTestLantern(made.world, {
        position: [post.x + 120, 0, post.z],
        level: 3,
        emptyAtSeconds: start + 86_400,
        planter: "",
    });

    //  1. Placement on lantern A by another player ("ben") resolves to "ada".
    const cellA = at(76, 6, 75);
    const roofLinked = spawn(writer, homePieces[HomePiece.GableRoof], {
        position: readPieceCentre({
            piece: HomePiece.GableRoof,
            cell: cellA,
            quarterTurns: 0,
        }),
        traits: [
            makePieceRecord(HomePiece.GableRoof, cellA, "ben"),
            LanternPieceTrait({ lantern: lanternA }),
        ],
    });
    //  Unlinked roof falls back to placedBy; fixture with empty placedBy is "".
    const cellUnlinked = at(10, 6, 10);
    const roofUnlinked = spawn(writer, homePieces[HomePiece.GableRoof], {
        position: readPieceCentre({
            piece: HomePiece.GableRoof,
            cell: cellUnlinked,
            quarterTurns: 0,
        }),
        traits: [makePieceRecord(HomePiece.GableRoof, cellUnlinked, "ben")],
    });
    const cellFixture = at(14, 6, 10);
    const roofFixture = spawn(writer, homePieces[HomePiece.GableRoof], {
        position: readPieceCentre({
            piece: HomePiece.GableRoof,
            cell: cellFixture,
            quarterTurns: 0,
        }),
        traits: [makePieceRecord(HomePiece.GableRoof, cellFixture, "")],
    });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ada");
    expect(roofUnlinked.get(RoofOwnerTrait)?.owner).toBe("ben");
    expect(roofFixture.get(RoofOwnerTrait)?.owner).toBe("");

    //  2. Relink from lantern A ("ada") to lantern B ("cara").
    setTrait(writer, roofLinked, LanternPieceTrait, { lantern: lanternB });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("cara");

    //  Planter change on linked lantern B ("cara" -> "dana").
    setTrait(writer, lanternB, LanternTrait, { planter: "dana" });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("dana");

    //  3. Empty planter falls back to PieceTrait.placedBy ("ben"), both on
    //  relink to an empty-planter lantern and when planter is cleared.
    setTrait(writer, roofLinked, LanternPieceTrait, {
        lantern: emptyPlanterLantern,
    });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ben");

    setTrait(writer, roofLinked, LanternPieceTrait, { lantern: lanternB });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("dana");
    setTrait(writer, lanternB, LanternTrait, { planter: "" });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ben");

    //  4. Lantern removal and unlinking fall back to placedBy; roof removal
    //  stays clean on subsequent steps.
    setTrait(writer, lanternB, LanternTrait, { planter: "erin" });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("erin");

    destroy(writer, lanternB);
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ben");
    expect(readRoofOwner(roofLinked)).toBe("ben");

    setTrait(writer, roofLinked, LanternPieceTrait, { lantern: lanternA });
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ada");
    removeTrait(writer, roofLinked, LanternPieceTrait);
    made.step();
    expect(roofLinked.get(RoofOwnerTrait)?.owner).toBe("ben");

    destroy(writer, roofLinked);
    made.step();
    expect(roofUnlinked.get(RoofOwnerTrait)?.owner).toBe("ben");
});

it("settles RoofOwnerTrait in the same step for late Rules placements and late relinks", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const writer = requireAuthority(made.world);
    const memberId = readPlayerId(made.player);
    //  The lantern's planter differs from the group member running standRoofHome.
    setTrait(writer, made.lantern, LanternTrait, { planter: "cara" });
    expect(memberId).not.toBe("cara");

    setCreatorClaim(made.world, made.player, true);
    const stood = sendCommand(made.world, playtest.commands.standRoofHome, {
        home: RoofHome.Gables,
    });
    made.step();
    expect(await stood).toMatchObject({ status: CommandStatus.Accepted });

    const roofs = made.world
        .query(PieceTrait)
        .filter(
            (piece) => piece.get(PieceTrait)?.piece === HomePiece.GableRoof,
        );
    expect(roofs.length).toBeGreaterThan(0);
    for (const roof of roofs) {
        expect(roof.get(PieceTrait)?.placedBy).toBe(memberId);
        expect(roof.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
        expect(roof.get(RoofOwnerTrait)?.owner).toBe("cara");
    }

    //  A late relink after Phase.Rules settles RoofOwnerTrait in the same step.
    const secondLantern = spawnTestLantern(made.world, {
        position: [post.x + 60, 0, post.z],
        level: 3,
        emptyAtSeconds: start + 86_400,
        planter: "dina",
    });
    runAuthoritativeSystemForTest(made, (step) => {
        setTrait(step, roofs[0], LanternPieceTrait, { lantern: secondLantern });
    });
    expect(roofs[0].get(RoofOwnerTrait)?.owner).toBe("dina");
});

it("does not save RoofOwnerTrait and derives it on restore for planted and empty-planter lanterns", async () => {
    const worldGame = defineGame({
        name: "roof-owner-save-test",
        start: "valley",
        plugins: game.plugins,
        worlds: true,
        worldSaves: game.worldSaves,
    });
    const openWorld = async (savedRecord: unknown = null) => {
        const room = await createHeadlessGame({
            scene: () => undefined,
            game: worldGame,
        });
        openHeadless.push(room);
        setUnixSeconds(room.world, start);
        const record = openWorldRecord(room.world, savedRecord, {
            game: worldGame,
        });
        return { ...room, leave: () => record.read() };
    };

    const first = await openWorld();
    const writer = requireAuthority(first.world);
    const plantedLantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 4,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const emptyLantern = spawnTestLantern(first.world, {
        position: [220, 0, 150],
        level: 4,
        emptyAtSeconds: start + 86_400,
        planter: "",
        isPrefab: true,
    });
    const spawnSavedRoof = (
        lantern: Entity,
        cell: PlacedPiece["cell"],
        placedBy: string,
    ) => {
        const entity = spawn(writer, homePieces[HomePiece.GableRoof], {
            position: readPieceCentre({
                piece: HomePiece.GableRoof,
                cell,
                quarterTurns: 0,
            }),
            traits: [makePieceRecord(HomePiece.GableRoof, cell, placedBy)],
        });
        addTrait(writer, entity, LanternPieceTrait, { lantern });
        return entity;
    };
    spawnSavedRoof(plantedLantern, [76, 6, 75], "ben");
    spawnSavedRoof(emptyLantern, [111, 6, 75], "ben");
    stepSeconds(first, 0.1);
    const saved = first.leave() as { each?: unknown };

    //  Prove the saved records contain no RoofOwnerTrait part.
    const roofRecords = Object.values(readEachSaveRecords(saved.each)).filter(
        (record): record is NonNullable<typeof record> =>
            record?.prefab === homePieces[HomePiece.GableRoof].name,
    );
    expect(roofRecords).toHaveLength(2);
    for (const record of roofRecords) {
        const partKeys = Object.keys(record.parts).sort();
        expect(partKeys).toEqual(["game.lanternPieces", "game.pieces"]);
    }

    const restored = await openWorld(saved);
    const restoredLanterns = restored.world.query(LanternTrait);
    const restoredPlanted = restoredLanterns.find(
        (lantern) => lantern.get(LanternTrait)?.planter === "ada",
    );
    const restoredEmpty = restoredLanterns.find(
        (lantern) => lantern.get(LanternTrait)?.planter === "",
    );
    if (!restoredPlanted || !restoredEmpty) {
        throw new Error("Expected both restored lanterns");
    }
    const [plantedRoof] = listLanternPieces(restored.world, restoredPlanted);
    const [emptyRoof] = listLanternPieces(restored.world, restoredEmpty);
    //  Freshly restored roofs start with the prefab's empty default before step.
    expect(plantedRoof?.get(RoofOwnerTrait)?.owner).toBe("");
    expect(emptyRoof?.get(RoofOwnerTrait)?.owner).toBe("");

    stepSeconds(restored, 0.1);
    expect(plantedRoof?.get(RoofOwnerTrait)?.owner).toBe("ada");
    expect(emptyRoof?.get(RoofOwnerTrait)?.owner).toBe("ben");
});

it("draws a gable roof's models solely from RoofOwnerTrait with placedBy fallback", async ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const writer = requireAuthority(made.world);
    //  Pick two player ids with distinct roof stains.
    const ownerA = "ada";
    let ownerB = "ben";
    for (let index = 0; index < 30; index++) {
        const candidate = `player-${index}`;
        if (readRoofColor(candidate) !== readRoofColor(ownerA)) {
            ownerB = candidate;
            break;
        }
    }
    expect(readRoofColor(ownerB)).not.toBe(readRoofColor(ownerA));

    const lantern = spawn(writer, {
        traits: [LanternTrait({ planter: ownerA })],
    });
    //  RoofOwnerTrait carries ownerB while LanternPieceTrait points to ownerA:
    //  The roof's models must read RoofOwnerTrait alone and ignore the lantern.
    const roofWithTrait = spawn(writer, {
        traits: [
            makePieceRecord(HomePiece.GableRoof, [0, 0, 0], ownerA),
            LanternPieceTrait({ lantern }),
            RoofOwnerTrait({ owner: ownerB }),
        ],
    });
    //  Absent RoofOwnerTrait falls back to PieceTrait.placedBy.
    const roofFallback = spawn(writer, {
        traits: [makePieceRecord(HomePiece.GableRoof, [2, 0, 0], ownerB)],
    });

    await readyRendererForTest();
    const GableRoofModels = pieceModels[HomePiece.GableRoof];
    captured.materials.length = 0;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <GableRoofModels entity={roofWithTrait} />
            <GableRoofModels entity={roofFallback} />
        </WorldProvider>,
    );
    const expectedMaterial = readRoofProp(readRoofColor(ownerB));
    expect(captured.materials.length).toBe(2);
    expect(Object.is(captured.materials[0], expectedMaterial)).toBe(true);
    expect(Object.is(captured.materials[1], expectedMaterial)).toBe(true);
    await act(() => renderer.unmount());
});
