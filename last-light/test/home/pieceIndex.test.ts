// @vitest-environment node
import { afterEach, describe, expect, vi } from "vitest";
import {
    addTrait,
    CommandStatus,
    createHeadlessGame,
    createQuery,
    defineGame,
    destroy,
    measureLength,
    readEach,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    stepSeconds,
    type Entity,
    type HeadlessGame,
    type World,
} from "@spawnite/engine/core";
import {
    building,
    buildingSaves,
    demolishPiece,
    PieceTrait,
} from "@spawnite/engine/building";
import {
    captureWorldForTest,
    it,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { setChestStacks } from "../../src/home/chest";
import { homePieces } from "../../src/home/kit";
import {
    listCornerMetres,
    readPieceCentre,
    readWallAnchor,
    type PlacedPiece,
} from "../../src/home/layout";
import { Facing, HomePiece, isHomePiece } from "../../src/home/pieces";
import { listHomePieces, type HomePieceEntry } from "../../src/home/rules";
import { homeSaves } from "../../src/home/save";
import { LanternTrait } from "../../src/lantern/lantern";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { PackedLanternTrait } from "../../src/lantern/packed";
import { LanternPieceTrait, lanternSave } from "../../src/lantern/save";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { at, baseLevel, blockCell, makeSite, mustPlace, site } from "./site";

const placedPieces = createQuery(PieceTrait);

/** The old full-world walk that `listHomePieces` must match for every input. */
function walkHomePieces(
    world: World,
    x: number,
    z: number,
    metres = 12,
): HomePieceEntry[] {
    const entries: HomePieceEntry[] = [];
    readEach(world, placedPieces, ([record], entity) => {
        if (record.isStored || !isHomePiece(record.piece)) return;
        const placed: PlacedPiece = {
            piece: record.piece,
            cell: [record.x, record.y, record.z],
            quarterTurns: record.quarterTurns,
        };
        const [cornerX, cornerZ] = listCornerMetres(placed)[0];
        if (measureLength(cornerX - x, cornerZ - z) <= metres)
            entries.push({ entity, placed });
    });
    return entries;
}

/** Sorts entries by entity id and generation so set equivalence is exact. */
function sortEntries(entries: readonly HomePieceEntry[]): HomePieceEntry[] {
    return [...entries].sort(
        (first, second) =>
            first.entity.id() - second.entity.id() ||
            first.entity.generation() - second.entity.generation(),
    );
}

/** Spawns a home piece with its `PieceTrait` and centre transform. */
function spawnHomePiece(
    world: HeadlessGame["world"],
    placed: PlacedPiece,
    options: { isStored?: boolean; pieceName?: string } = {},
): Entity {
    const [x, y, z] = placed.cell;
    const handle = homePieces[placed.piece];
    return spawn(requireAuthority(world), handle, {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece: options.pieceName ?? placed.piece,
                x,
                y,
                z,
                quarterTurns: placed.quarterTurns,
                variant: "",
                placedBy: "ada",
                isStored: options.isStored ?? false,
                storedBy: "",
            }),
        ],
    });
}

const worldGame = defineGame({
    name: "home-index-world",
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

describe("listHomePieces spatial index", () => {
    it("finds every home piece at its exact corner 0 with no caller pad", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        for (const piece of Object.values(HomePiece)) {
            for (const quarterTurns of [0, 1, 2, 3]) {
                const placed: PlacedPiece = {
                    piece,
                    cell: [0, baseLevel, 0],
                    quarterTurns,
                };
                const entity = spawnHomePiece(made.world, placed);
                const [cornerX, cornerZ] = listCornerMetres(placed)[0];
                expect(
                    listHomePieces(made.world, cornerX, cornerZ, 0).map(
                        (entry) => entry.entity,
                    ),
                    `${piece} turn ${quarterTurns}`,
                ).toEqual([entity]);
                destroy(requireAuthority(made.world), entity);
            }
        }
    });

    it("visits only nearby pieces instead of walking 4,000 pieces in the world", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const writer = requireAuthority(made.world);
        //  40 distant clusters of 100 pieces each = 4,000 placed pieces.
        for (let cluster = 0; cluster < 40; cluster++) {
            const baseX = (cluster % 8) * 60 - 200;
            const baseZ = Math.floor(cluster / 8) * 60 - 120;
            for (let offset = 0; offset < 100; offset++) {
                const cellX = baseX + (offset % 10) * 2;
                const cellZ = baseZ + Math.floor(offset / 10) * 2;
                spawn(writer, homePieces[HomePiece.Torch], {
                    position: readPieceCentre({
                        piece: HomePiece.Torch,
                        cell: [cellX, baseLevel, cellZ],
                        quarterTurns: 0,
                    }),
                    traits: [
                        PieceTrait({
                            piece: HomePiece.Torch,
                            x: cellX,
                            y: baseLevel,
                            z: cellZ,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: "ada",
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                });
            }
        }
        made.step();

        const aliveSpy = vi.spyOn(
            Number.prototype as unknown as { isAlive: () => boolean },
            "isAlive",
        );
        try {
            const found = listHomePieces(made.world, -500, -500, 12);
            expect(found).toEqual([]);
            const emptyVisits = aliveSpy.mock.calls.length;
            aliveSpy.mockClear();

            //  Cluster 0 holds cellX in [-200, -182] (world x in [-400, -362])
            //  and cellZ in [-120, -102] (world z in [-240, -202]).
            const nearCluster = listHomePieces(made.world, -390, -230, 12);
            const localVisits = aliveSpy.mock.calls.length;

            expect(nearCluster.length).toBeGreaterThan(0);
            expect(emptyVisits).toBe(0);
            //  ~6 isAlive calls per visited candidate in the local cluster
            //  (vs 24,000+ for walking all 4,000 pieces).
            expect(localVisits).toBeLessThan(900);
            expect(nearCluster).toEqual(
                sortEntries(walkHomePieces(made.world, -390, -230, 12)),
            );
        } finally {
            aliveSpy.mockRestore();
        }
    }, 30_000);

    it("matches the old walk across cell borders, radius edges, all turns, stored, non-home, remove+replace, and restore", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const world = made.world;

        //  Pieces across negative and positive bucket borders, every quarter turn
        //  (including 2x2 floor at quarterTurns = 2 whose corner lies 4.243 m
        //  from its anchor cell centre), walls, inside pieces, stored and non-home.
        const samples: PlacedPiece[] = [
            {
                piece: HomePiece.Floor,
                cell: [-12, baseLevel, -12],
                quarterTurns: 0,
            },
            {
                piece: HomePiece.Floor,
                cell: [-6, baseLevel, 0],
                quarterTurns: 1,
            },
            {
                piece: HomePiece.Floor,
                cell: [0, baseLevel, 0],
                quarterTurns: 2,
            },
            {
                piece: HomePiece.Floor,
                cell: [6, baseLevel, 6],
                quarterTurns: 3,
            },
            {
                piece: HomePiece.Wall,
                cell: [-1, baseLevel, 0],
                quarterTurns: 0,
            },
            {
                piece: HomePiece.Wall,
                cell: [0, baseLevel, -1],
                quarterTurns: 1,
            },
            { piece: HomePiece.Wall, cell: [5, baseLevel, 5], quarterTurns: 2 },
            { piece: HomePiece.Wall, cell: [6, baseLevel, 5], quarterTurns: 3 },
            {
                piece: HomePiece.Roof,
                cell: [12, baseLevel + 6, 0],
                quarterTurns: 2,
            },
            {
                piece: HomePiece.GableRoof,
                cell: [18, baseLevel + 6, 12],
                quarterTurns: 2,
            },
            {
                piece: HomePiece.LargeKiln,
                cell: [0, baseLevel, 12],
                quarterTurns: 2,
            },
            {
                piece: HomePiece.Torch,
                cell: [12, baseLevel, 12],
                quarterTurns: 0,
            },
            {
                piece: HomePiece.Chest,
                cell: [-7, baseLevel, 11],
                quarterTurns: 1,
            },
            {
                piece: HomePiece.Ramp,
                cell: [24, baseLevel, -6],
                quarterTurns: 2,
            },
        ];
        const entities = samples.map((placed) => spawnHomePiece(world, placed));
        //  Stored piece and non-home piece must both be excluded.
        spawnHomePiece(
            world,
            {
                piece: HomePiece.Floor,
                cell: [0, baseLevel, 0],
                quarterTurns: 0,
            },
            { isStored: true },
        );
        spawnHomePiece(
            world,
            {
                piece: HomePiece.Torch,
                cell: [1, baseLevel, 1],
                quarterTurns: 0,
            },
            { pieceName: "not-a-home-piece" },
        );
        made.step();

        //  Probes: exact corners, exact radius edges (12 m and 45 m), just inside
        //  and just outside 2x2 quarterTurns=2 corner [-2, -2] at cell [0, 0].
        const probes: readonly [x: number, z: number, metres: number][] = [
            [0, 0, 12],
            [-2, -2, 0],
            [-2 + 12, -2, 12],
            [-2 + 12.001, -2, 12],
            [-2 + 11.999, -2, 12],
            [12, 12, 12],
            [-12, -12, 12],
            [6, 6, 45],
            [0, 0, 45],
            [200, 200, 12],
        ];

        const assertExact = (label: string) => {
            for (const [x, z, metres] of probes) {
                const expected = walkHomePieces(world, x, z, metres);
                const actual = listHomePieces(world, x, z, metres);
                //  `listHomePieces` returns exact entity-id order directly.
                expect(actual, `${label} at (${x}, ${z}, ${metres})`).toEqual(
                    sortEntries(expected),
                );
            }
        };

        assertExact("initial");

        //  Capture a checkpoint before mutating.
        const checkpoint = captureWorldForTest(world);

        //  Remove a piece, store a piece, move a piece via setTrait, and place again.
        const writer = requireAuthority(world);
        destroy(writer, entities[2]);
        const record0 = entities[0].get(PieceTrait);
        const record4 = entities[4].get(PieceTrait);
        if (!record0 || !record4)
            throw new Error("Expected PieceTrait on test pieces.");
        setTrait(writer, entities[0], PieceTrait, {
            ...record0,
            isStored: true,
        });
        setTrait(writer, entities[4], PieceTrait, {
            ...record4,
            x: 11,
            z: 11,
        });
        spawnHomePiece(world, {
            piece: HomePiece.Floor,
            cell: [0, baseLevel, 0],
            quarterTurns: 2,
        });
        made.step();
        assertExact("after remove, store, move, and replace");

        //  Restore the checkpoint into the same world.
        expect(restoreWorldForTest(world, checkpoint).problems).toEqual([]);
        assertExact("after checkpoint restore");
    });

    it("returns entity-id order after a removal and pins packed stack order for unlinked pieces", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const writer = requireAuthority(made.world);
        //  Spawn three unlinked pieces A, B, C inside the lantern's land.
        const pieceA = spawnHomePiece(made.world, {
            piece: HomePiece.Torch,
            cell: at(76, 0, 74),
            quarterTurns: 0,
        });
        const chestB = spawnHomePiece(made.world, {
            piece: HomePiece.Chest,
            cell: at(77, 0, 74),
            quarterTurns: 0,
        });
        const chestC = spawnHomePiece(made.world, {
            piece: HomePiece.Chest,
            cell: at(78, 0, 74),
            quarterTurns: 0,
        });
        runAuthoritativeSystemForTest(made, (step) => {
            setChestStacks(step, chestB, [
                { item: "wood", count: 1, data: { note: "B" } },
            ]);
            setChestStacks(step, chestC, [
                { item: "wood", count: 1, data: { note: "C" } },
            ]);
        });
        made.step();

        //  Destroying A causes koota's SparseSet to swap C before B in raw
        //  query order, while listHomePieces keeps deterministic entity-id order.
        destroy(writer, pieceA);
        made.step();
        const remaining = listHomePieces(made.world, site.x, site.z, 12);
        expect(remaining.map((entry) => entry.entity)).toEqual([
            chestB,
            chestC,
        ]);

        //  Pack the dry home: unlinked chests' distinct data stacks follow
        //  entity-id order [B, C].
        const lanternRecord = made.lantern.get(LanternTrait);
        if (!lanternRecord) throw new Error("Expected LanternTrait.");
        setUnixSeconds(made.world, lanternRecord.emptyAtSeconds + 10);
        let packedEntity: Entity | null = null;
        runAuthoritativeSystemForTest(made, (step) => {
            const result = packHome(
                step,
                made.lantern,
                PackTrigger.ByHand,
                "ada",
            );
            if ("packed" in result) packedEntity = result.packed;
        });
        if (!packedEntity) throw new Error("Expected packHome to succeed.");
        const notedStacks = (
            (packedEntity as Entity).get(PackedLanternTrait)?.stacks ?? []
        ).filter((stack) => stack.data !== undefined);
        expect(notedStacks.map((stack) => stack.data)).toEqual([
            { note: "B" },
            { note: "C" },
        ]);
    });

    it("sees a piece placed earlier in the same tick and drops collapsed pieces across rounds", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld);
        const west = readWallAnchor(2, false, 76, 74, baseLevel);
        //  Place a ground wall and a roof resting on that wall in ONE tick.
        const wallSend = sendCommand(made.world, building.commands.place, {
            piece: homePieces[HomePiece.Wall].name,
            x: west.cell[0],
            y: west.cell[1],
            z: west.cell[2],
            quarterTurns: west.quarterTurns,
            variant: Facing.Wood,
        });
        const roofCell = blockCell(0, 0, 6);
        const roofSend = sendCommand(made.world, building.commands.place, {
            piece: homePieces[HomePiece.Floor].name,
            x: roofCell[0],
            y: roofCell[1],
            z: roofCell[2],
            quarterTurns: 0,
            variant: Facing.Wood,
        });
        made.step();
        const wallResult = await wallSend;
        const roofResult = await roofSend;
        expect(wallResult).toMatchObject({ status: CommandStatus.Accepted });
        expect(roofResult).toMatchObject({ status: CommandStatus.Accepted });

        const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
        expect(
            sortEntries(listHomePieces(made.world, site.x, site.z, 45)),
        ).toEqual(sortEntries(walkHomePieces(made.world, site.x, site.z, 45)));

        //  Demolish the supporting wall through the room path so roof and
        //  torch collapse across `settleHomes` rounds (a player remove command
        //  is vetoed while the wall holds pieces up).
        const wall =
            wallResult.status === CommandStatus.Accepted
                ? wallResult.value.piece
                : null;
        if (!wall) throw new Error("Expected wall placement to succeed.");
        runAuthoritativeSystemForTest(made, (step) => {
            demolishPiece(step, wall);
        });
        made.step();
        expect(torch.isAlive()).toBe(false);
        expect(listHomePieces(made.world, site.x, site.z, 45)).toEqual([]);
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
        const savedPieces: PlacedPiece[] = [
            { piece: HomePiece.Floor, cell: [76, 0, 74], quarterTurns: 2 },
            { piece: HomePiece.Wall, cell: [78, 0, 74], quarterTurns: 0 },
            { piece: HomePiece.Torch, cell: [77, 0, 75], quarterTurns: 0 },
        ];
        for (const placed of savedPieces) {
            const entity = spawnHomePiece(first.world, placed);
            addTrait(requireAuthority(first.world), entity, LanternPieceTrait, {
                lantern,
            });
        }
        stepSeconds(first, 0.1);
        const saved = first.readSave();

        const reopened = await openSavedWorld(saved);
        stepSeconds(reopened, 0.1);
        for (const [x, z, metres] of [
            [150, 150, 12],
            [152, 148, 12],
            [150, 150, 45],
            [0, 0, 12],
        ] as const) {
            expect(
                sortEntries(listHomePieces(reopened.world, x, z, metres)),
            ).toEqual(
                sortEntries(walkHomePieces(reopened.world, x, z, metres)),
            );
        }

        //  Destroying one restored piece updates the index too.
        const restored = listHomePieces(reopened.world, 150, 150, 45);
        expect(restored.length).toBe(3);
        destroy(requireAuthority(reopened.world), restored[0].entity);
        expect(
            sortEntries(listHomePieces(reopened.world, 150, 150, 45)),
        ).toEqual(sortEntries(walkHomePieces(reopened.world, 150, 150, 45)));
    });
});
