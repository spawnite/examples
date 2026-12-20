// @vitest-environment node
import { afterEach, describe, expect, vi } from "vitest";
import {
    addTrait,
    createHeadlessGame,
    createQuery,
    defineGame,
    destroy,
    findEntity,
    measureLength,
    Not,
    requireAuthority,
    spawn,
    stepSeconds,
    TransformTrait,
    type Entity,
    type HeadlessGame,
    type World,
} from "@spawnite/engine/core";
import {
    BuildRefusal,
    buildingSaves,
    demolishPiece,
    movePiece,
    PieceTrait,
    storePiece,
} from "@spawnite/engine/building";
import {
    captureWorldForTest,
    it,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { returnPiece, takePiece } from "../../src/home/fade";
import { homePieces } from "../../src/home/kit";
import {
    PieceKind,
    pieceShapes,
    readPieceCentre,
    type PlacedPiece,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { homeSaves } from "../../src/home/save";
import { HomeGoneTrait } from "../../src/home/traits";
import { addFuel, LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait, lanternSave } from "../../src/lantern/save";
import { HomeWallTrait } from "../../src/night/shades";
import { isAtBuilding, type SiegeAnchor } from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { baseLevel, makeSite } from "../home/site";

//  A wall a night's sweep took keeps its mark and stops no route.
const homeWalls = createQuery(
    HomeWallTrait,
    TransformTrait,
    Not(HomeGoneTrait),
);
const buildingReach = 3;
const wayWidth = 2;

/** The old full-world walk that `isAtBuilding` must match for every input. */
function walkIsAtBuilding(
    world: World,
    end: { x: number; z: number },
    lantern: SiegeAnchor,
): boolean {
    return (
        findEntity(world, homeWalls, (piece) => {
            const at = piece.get(TransformTrait)?.position;
            return (
                at !== undefined &&
                measureLength(at.x - lantern.x, at.z - lantern.z) <=
                    lantern.radius + wayWidth &&
                measureLength(at.x - end.x, at.z - end.z) <= buildingReach
            );
        }) !== undefined
    );
}

function spawnWallPiece(
    world: HeadlessGame["world"],
    placed: PlacedPiece,
): Entity {
    const [x, y, z] = placed.cell;
    return spawn(requireAuthority(world), homePieces[placed.piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece: placed.piece,
                x,
                y,
                z,
                quarterTurns: placed.quarterTurns,
                variant: "",
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
}

function makeAnchor(
    entity: Entity,
    x: number,
    z: number,
    radius: number,
): SiegeAnchor {
    return { entity, x, y: 0, z, radius, level: 1 };
}

const worldGame = defineGame({
    name: "at-building-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        ...buildingSaves,
        ...homeSaves,
    },
});

const headlessGames: HeadlessGame[] = [];
afterEach(() => {
    for (const room of headlessGames.splice(0)) room.world.destroy();
});

async function openSavedWorld(saved: unknown = null) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    headlessGames.push(room);
    setUnixSeconds(room.world, 1_800_000_000);
    const record = openWorldRecord(room.world, saved, { game: worldGame });
    return { ...room, readSave: () => record.read() };
}

describe("isAtBuilding via building piece index", () => {
    it("finds every wall piece at its exact centre and reach edge with no caller pad", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const anchor = makeAnchor(made.lantern, 0, 0, 20);
        for (const piece of Object.values(HomePiece)) {
            if (pieceShapes[piece].kind !== PieceKind.Wall) continue;
            for (const quarterTurns of [0, 1, 2, 3]) {
                const placed: PlacedPiece = {
                    piece,
                    cell: [0, baseLevel, 0],
                    quarterTurns,
                };
                const wall = spawnWallPiece(made.world, placed);
                const [centreX, , centreZ] = readPieceCentre(placed);
                expect(
                    isAtBuilding(
                        made.world,
                        { x: centreX + buildingReach, z: centreZ },
                        anchor,
                    ),
                    `${piece} turn ${quarterTurns} hit`,
                ).toBe(true);
                expect(
                    isAtBuilding(
                        made.world,
                        { x: centreX + buildingReach + 0.01, z: centreZ },
                        anchor,
                    ),
                    `${piece} turn ${quarterTurns} miss`,
                ).toBe(false);
                destroy(requireAuthority(made.world), wall);
            }
        }
    });

    it("visits only nearby walls across 4,000 walls and stays constant across a lantern feed", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        for (let cluster = 0; cluster < 40; cluster++) {
            const baseX = (cluster % 8) * 60 - 200;
            const baseZ = Math.floor(cluster / 8) * 60 - 120;
            for (let offset = 0; offset < 100; offset++) {
                const cellX = baseX + (offset % 10) * 2;
                const cellZ = baseZ + Math.floor(offset / 10) * 2;
                spawnWallPiece(made.world, {
                    piece: HomePiece.Wall,
                    cell: [cellX, baseLevel, cellZ],
                    quarterTurns: 0,
                });
            }
        }
        made.step();

        const farAnchor = makeAnchor(made.lantern, -500, -500, 20);
        const clusterAnchor = makeAnchor(made.lantern, -400, -240, 20);
        const expectedNear = walkIsAtBuilding(
            made.world,
            { x: -400, z: -238 },
            clusterAnchor,
        );
        expect(expectedNear).toBe(true);

        const aliveSpy = vi.spyOn(
            Number.prototype as unknown as { isAlive: () => boolean },
            "isAlive",
        );
        try {
            expect(
                isAtBuilding(made.world, { x: -500, z: -500 }, farAnchor),
            ).toBe(false);
            const farVisits = aliveSpy.mock.calls.length;
            aliveSpy.mockClear();

            const firstNear = isAtBuilding(
                made.world,
                { x: -400, z: -238 },
                clusterAnchor,
            );
            const firstNearVisits = aliveSpy.mock.calls.length;
            aliveSpy.mockClear();

            //  Feed the lantern between two lookups: writing LanternTrait
            //  must not invalidate the index or walk all walls.
            const lanternRecord = made.lantern.get(LanternTrait);
            if (!lanternRecord) throw new Error("Expected LanternTrait.");
            const fed = addFuel(
                requireAuthority(made.world),
                made.lantern,
                1,
                lanternRecord.emptyAtSeconds + 10,
            );
            expect(fed).toBe(1);
            aliveSpy.mockClear();

            const secondNear = isAtBuilding(
                made.world,
                { x: -400, z: -238 },
                clusterAnchor,
            );
            const secondNearVisits = aliveSpy.mock.calls.length;

            expect(firstNear).toBe(true);
            expect(secondNear).toBe(true);
            expect(farVisits).toBe(0);
            //  ~6 isAlive calls per visited candidate in local buckets (vs
            //  24,000+ for walking all 4,000 walls).
            expect(firstNearVisits).toBeLessThan(600);
            expect(secondNearVisits).toBeLessThanOrEqual(firstNearVisits);
        } finally {
            aliveSpy.mockRestore();
        }
    }, 30_000);

    it("matches the old walk across bucket borders, reach edges, lantern edges, swept, demolished, replaced, and restored walls", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const world = made.world;
        const writer = requireAuthority(world);

        //  Building walls across positive and negative bucket borders and turns.
        const wallA = spawnWallPiece(world, {
            piece: HomePiece.Wall,
            cell: [0, baseLevel, 0],
            quarterTurns: 0,
        });
        const wallB = spawnWallPiece(world, {
            piece: HomePiece.Wall,
            cell: [4, baseLevel, 4],
            quarterTurns: 3,
        });
        const wallC = spawnWallPiece(world, {
            piece: HomePiece.Wall,
            cell: [-4, baseLevel, -4],
            quarterTurns: 2,
        });
        const wallD = spawnWallPiece(world, {
            piece: HomePiece.Doorway,
            cell: [8, baseLevel, -4],
            quarterTurns: 1,
        });
        made.step();

        const anchorOrigin = makeAnchor(made.lantern, 0, 0, 12);
        const anchorEast = makeAnchor(made.lantern, 16, -8, 12);
        const anchorWest = makeAnchor(made.lantern, -8, -8, 12);

        const wallAPos = wallA.get(TransformTrait)?.position;
        if (!wallAPos) throw new Error("Expected TransformTrait on wallA.");
        const probes: readonly [
            end: { x: number; z: number },
            lantern: SiegeAnchor,
        ][] = [
            [{ x: wallAPos.x, z: wallAPos.z }, anchorOrigin],
            [{ x: wallAPos.x + 3, z: wallAPos.z }, anchorOrigin],
            [{ x: wallAPos.x + 3.001, z: wallAPos.z }, anchorOrigin],
            [{ x: wallAPos.x + 2.999, z: wallAPos.z }, anchorOrigin],
            //  Lantern radius + wayWidth boundary check (12 + 2 = 14 m).
            [
                { x: wallAPos.x, z: wallAPos.z },
                makeAnchor(made.lantern, wallAPos.x + 14, wallAPos.z, 12),
            ],
            [
                { x: wallAPos.x, z: wallAPos.z },
                makeAnchor(made.lantern, wallAPos.x + 14.001, wallAPos.z, 12),
            ],
            [{ x: 8, z: 8 }, anchorOrigin],
            [{ x: -8, z: -8 }, anchorWest],
            [{ x: 16, z: -8 }, anchorEast],
            [{ x: 16, z: -8 }, anchorOrigin],
            [{ x: 100, z: 100 }, anchorOrigin],
        ];

        const assertExact = (label: string) => {
            for (const [end, lantern] of probes) {
                expect(
                    isAtBuilding(world, end, lantern),
                    `${label} at (${end.x}, ${end.z})`,
                ).toBe(walkIsAtBuilding(world, end, lantern));
            }
        };

        assertExact("initial");

        //  Sweep wallA for a night (`takePiece` marks it gone), then return it.
        runAuthoritativeSystemForTest(made, (step) => {
            takePiece(step, wallA);
            assertExact("after takePiece (in-step)");
        });
        assertExact("after takePiece (next step)");

        runAuthoritativeSystemForTest(made, (step) => {
            returnPiece(step, wallA);
            assertExact("after returnPiece (in-step)");
        });
        assertExact("after returnPiece");

        //  Checkpoint before mutations.
        const checkpoint = captureWorldForTest(world);

        //  Last Light registers no piece storage and keeps placed pieces put:
        //  assert those refusals explicitly, and demolish wallB via the kit verb.
        runAuthoritativeSystemForTest(made, (step) => {
            expect(storePiece(step, wallC)).toMatchObject({
                refusal: BuildRefusal.Invalid,
            });
            expect(
                movePiece(step, wallD, { cell: [50, baseLevel, 50] }),
            ).toMatchObject({
                refusal: BuildRefusal.Invalid,
            });
            expect(demolishPiece(step, wallB)).toEqual({ entity: wallB });
            assertExact("after demolish (in-step)");
        });
        made.step();
        assertExact("after demolish");

        //  Destroy wallD and spawn a replacement wall at [50, baseLevel, 50].
        destroy(writer, wallD);
        spawnWallPiece(world, {
            piece: HomePiece.Wall,
            cell: [50, baseLevel, 50],
            quarterTurns: 0,
        });
        made.step();
        assertExact("after destroy and replace");

        //  Restore checkpoint: every kit wall returns to its original state.
        expect(restoreWorldForTest(world, checkpoint).problems).toEqual([]);
        assertExact("after checkpoint restore");
    });

    it("matches the old walk on a world opened from its save", async () => {
        const first = await openSavedWorld();
        const lantern = spawnTestLantern(first.world, {
            position: [150, 0, 150],
            level: 12,
            emptyAtSeconds: 1_800_086_400,
            planter: "ada",
            isPrefab: true,
        });
        const wall = spawnWallPiece(first.world, {
            piece: HomePiece.Wall,
            cell: [76, 0, 74],
            quarterTurns: 0,
        });
        addTrait(requireAuthority(first.world), wall, LanternPieceTrait, {
            lantern,
        });
        stepSeconds(first, 0.1);
        const saved = first.readSave();

        const reopened = await openSavedWorld(saved);
        stepSeconds(reopened, 0.1);
        const anchor = makeAnchor(lantern, 150, 150, 20);
        for (const end of [
            { x: 152, z: 150 },
            { x: 155, z: 150 },
            { x: 155.1, z: 150 },
            { x: 0, z: 0 },
        ]) {
            expect(isAtBuilding(reopened.world, end, anchor)).toBe(
                walkIsAtBuilding(reopened.world, end, anchor),
            );
        }
    });
});
